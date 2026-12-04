// The Ram Mandir page is server HTML hydrated by a Framer (React) bundle.
// Any customer text that differs between the two makes hydration fail and
// the preview renders broken, so these tests pin that both always agree.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { runInNewContext } = require("node:vm");
const { test } = require("node:test");
const BUILD = require("../tools/build");
const SYNC = require("../lib/legacy-sync");
const RENDER = require("../lib/render-couple");

const couple = {
  slug: "aarohi-vihaan",
  title: "Aarohi & Vihaan",
  template: "ram-mandir",
  bride: { firstName: "Aarohi", parents: "Rajesh & Sunita Sharma" },
  groom: { firstName: "Vihaan", parents: "Amit & Kavita Mehta" },
  events: [
    { name: "Mehendi", day: "Saturday", time: "4:00 PM onwards", dateLabel: "27 February 2027", city: "Bengaluru, Karnataka", note: "Bright colours encouraged" },
    { name: "Haldi", day: "Sunday", time: "11:00 AM onwards", dateLabel: "28 February 2027", city: "Bengaluru, Karnataka", note: "Lunch will follow" },
  ],
  invitation: { story: "We met through friends, and here we are." },
};

function render(c = couple) {
  const L = RENDER.legacySources();
  return { L, ...BUILD.buildLegacyCouplePage(c, L.html, L.pageBundle, L.mainBundle, { rootOnly: false, noWrite: true }) };
}

test("event card text in the page bundle matches the server HTML slot by slot", () => {
  const { html, bundles } = render();
  // every legacy card text left in the bundle belongs to an unused (hidden) slot
  for (const [key, text] of SYNC.CARD_FIELDS) {
    for (const ev of couple.events) {
      assert.ok(bundles.page.includes("children:`" + ev[key] + "`"), `bundle has ${key} ${ev[key]}`);
      assert.ok(html.includes(">" + SYNC.htmlText(ev[key]) + "<"), `html has ${key} ${ev[key]}`);
    }
    // slots 3-6 (unused, hidden) keep their 3 breakpoint copies each
    const left = bundles.page.split("children:`" + text + "`").length - 1;
    assert.equal(left, 12, `${text} remains only for slots 3-6`);
  }
});

test("bride and groom parents land in their own slots in HTML and bundle", () => {
  const { html, bundles } = render();
  assert.match(html, /data-framer-name="Bride Parents"[\s\S]{0,1500}?Rajesh &amp; Sunita Sharma/);
  assert.match(html, /data-framer-name="Groom Parents"[\s\S]{0,1500}?Amit &amp; Kavita Mehta/);
  assert.match(bundles.page, /children:`Rajesh & Sunita Sharma`\}\)\}\),className:`framer-[a-z0-9]+`,"data-framer-name":`Bride Parents`/);
  assert.match(bundles.page, /children:`Amit & Kavita Mehta`\}\)\}\),className:`framer-[a-z0-9]+`,"data-framer-name":`Groom Parents`/);
  assert.ok(!html.includes("Rajmani Pathak") && !bundles.page.includes("Rajmani Pathak"));
});

test("the Meet the Bride & Groom paragraph always keeps the original template text", () => {
  const { html, bundles } = render();
  assert.ok(!bundles.page.includes("We met through friends, and here we are."), "customer story is not used");
  assert.ok(!html.includes(">We</span><span"), "customer story is not server-rendered");
  assert.match(html, />Our<\/span><span style="[^"]*">hearts<\/span>/, "original paragraph words stay");
});

test("customer text with quotes, backticks and markup cannot break the page", () => {
  const nasty = "Ra`m ${x} \"<b>&</b>\" \\";
  const { html, bundles } = render({
    ...couple,
    groom: { firstName: nasty, parents: nasty },
    events: [{ ...couple.events[0], name: nasty, note: nasty }],
    invitation: { story: nasty, intro: nasty, closing: nasty },
  });
  assert.ok(!html.includes("<b>&</b>"), "markup is escaped in the HTML");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "srw-bundle-"));
  const file = path.join(dir, "page.mjs");
  fs.writeFileSync(file, bundles.page);
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("events script waits for React hydration before touching the page", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "public", "mirror", "framerusercontent.com", "js", "wedding-events-v11.js"), "utf8");
  const paragraph = { textContent: "Shaadi", style: {} };
  const card = {
    style: { display: "" },
    getAttribute: () => "1",
    querySelector: () => paragraph,
    querySelectorAll: () => [paragraph],
    getBoundingClientRect: () => ({ width: 0 }),
  };
  const timeline = { getAttribute: () => "2 — Wedding Timeline", querySelectorAll: () => [card] };
  const layers = [timeline, card];
  const document = {
    readyState: "complete",
    documentElement: {},
    querySelectorAll: (selector) => {
      if (selector === "#main [data-framer-name]") return layers;
      if (selector === "[data-framer-name]") return layers;
      if (selector === "div[data-framer-name]") return [card];
      return [];
    },
    getElementById: () => null,
    addEventListener: () => {},
  };
  const timers = [];
  runInNewContext(src, {
    self: { __WEDDING_EVENTS__: [{ name: "Haldi" }] },
    document,
    window: { addEventListener: () => {} },
    getComputedStyle: () => ({ fontSize: "13px" }),
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
    Date,
  });
  assert.equal(paragraph.textContent, "Shaadi", "untouched before hydration");

  for (const el of layers) el.__reactFiber$test = {};
  timers.splice(0).forEach((fn) => fn());
  assert.equal(paragraph.textContent, "Haldi", "applied once hydrated");
});

test("the Cloudflare Worker build renders the same page as tools/build.js", async () => {
  const W = await import("../worker/lib/legacy-build.mjs");
  const L = RENDER.legacySources();
  const fromNode = BUILD.buildLegacyCouplePage(couple, L.html, L.pageBundle, L.mainBundle, { rootOnly: false, noWrite: true });
  const fromWorker = W.buildLegacyCouplePage(couple, L.html, L.pageBundle, L.mainBundle, { rootOnly: false, siteUrl: "https://sita.ramweddings.workers.dev" }); // = tools/build.js SITE_URL
  assert.equal(fromWorker.html, fromNode.html);
  assert.equal(fromWorker.bundles.page, fromNode.bundles.page);
});
