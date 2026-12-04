/**
 * Live E2E test against the deployed site (default https://sita.ramweddings.workers.dev,
 * override with E2E_BASE). It writes REAL rows to Supabase, so it is deliberately
 * NOT named *_test.cjs: `npm test` must never pick it up. Run it by hand only.
 * Simulates a self-serve customer: browse → build → preview → pay → publish.
 * Payment is completed via a locally-signed Razorpay verify (same pattern as
 * _tools/rzp_verify_publish_test.py) because checkout UIs cannot be automated.
 * Secrets are read from Framer/.env and never printed.
 *
 * Run: node _tools/vercel_e2e.cjs             deletes its own Supabase data when done
 *      E2E_KEEP=1 node _tools/vercel_e2e.cjs  keeps the data to inspect; remove it later
 *                                             with node _tools/vercel_e2e_cleanup.cjs
 * Output: _tools/e2e_context.json + console summary.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}

const BASE = (process.env.E2E_BASE || "https://sita.ramweddings.workers.dev").replace(/\/+$/, "");
const KEEP = process.env.E2E_KEEP === "1";
let currentCtx = null; // the running test's context, for clean-up after a crash
const { cleanupRun, E2E_NAME_PREFIX } = require("./vercel_e2e_cleanup.cjs");
const KEY_ID = process.env.RZP_KEY_ID || "";
const KEY_SECRET = process.env.RZP_KEY_SECRET || "";
const AMOUNT = Number(process.env.WEBSITE_PRICE_PAISE || 99900);
const IMAGES = JSON.parse(fs.readFileSync(path.join(__dirname, "e2e_images.json"), "utf8"));

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + "  " + name + (detail ? " — " + detail : ""));
  return ok;
}

async function jfetch(url, opts = {}) {
  const r = await fetch(url, opts);
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* html */ }
  return { status: r.status, json, text };
}

(async () => {
  const stamp = Date.now().toString(36);
  const bride = "Meera", groom = "Arjun";
  const contact = "98" + String(Date.now()).slice(-8);
  const ctx = { base: BASE, bride, groom, contact, stamp };
  currentCtx = ctx;

  // 1 — public pages
  const land = await jfetch(BASE + "/");
  check("landing 200", land.status === 200 && land.text.includes("₹999"));
  const create = await jfetch(BASE + "/create");
  check("builder 200 + bulk upload", create.status === 200 && create.text.includes("bulkInput"));
  const tpl = await jfetch(BASE + "/templates");
  check("templates gallery 200", tpl.status === 200);

  // 2 — create a preview draft (same POST the builder makes)
  const cp = await jfetch(BASE + "/api/create-preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      template: "ram-mandir",
      couple: {
        bride: { firstName: bride, fullName: E2E_NAME_PREFIX + "Meera Sharma", parents: "Shri. Gupta & Smt. Devi" },
        groom: { firstName: groom, fullName: E2E_NAME_PREFIX + "Arjun Patel", parents: "Shri. Patel & Smt. Meena" },
        contact,
        invitation: {
          headline: "{bride} weds {groom}",
          intro: "E2E test invitation line",
          story: "An automated end-to-end test celebration.",
          hashtag: "meeraarjun" + stamp,
          closing: "Looking forward to see you",
        },
        events: [{ name: "Shaadi", day: "Saturday", time: "7 Pm Onwards", dateLabel: "20th Feb 2027", city: "Udaipur, Rajasthan", venueName: "E2E Palace", venueAddress: "Lake Road 1", note: "More details below" }],
        countdownTarget: "2027-02-20T14:00:00.000Z",
        whatsapp: { display: contact, intl: "91" + contact },
        images: { hero: IMAGES.hero, gallery1: IMAGES.gallery1, gallery2: IMAGES.gallery2 },
      },
    }),
  });
  const token = cp.json && cp.json.draft_token;
  check("create-preview 201", cp.status === 201 && /^[a-f0-9]{64}$/.test(token || ""), "status " + cp.status);
  ctx.token = token;
  if (!token) return finish();

  // 3 — draft site renders the sample data (names + uploaded images)
  const ds = await jfetch(BASE + "/api/draft-site?token=" + token);
  const dsOk = ds.status === 200
    && ds.text.includes(bride) && ds.text.includes(groom)
    // photos are served as /api/draft-image/<token>/<slot>-<hash>.jpg (older builds inlined data URLs)
    && (new Set(ds.text.match(/\/api\/draft-image\/[a-f0-9]{64}\/[A-Za-z0-9]+/g) || []).size >= 3
      || (ds.text.match(/data:image\/jpeg;base64/g) || []).length >= 3);
  check("draft-site renders names + 3 uploaded images", dsOk, "status " + ds.status);

  // 4 — Razorpay order for this draft
  const ord = await jfetch(BASE + "/api/razorpay/order", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount: AMOUNT, draft_token: token }),
  });
  const orderId = ord.json && ord.json.order_id;
  const keyMatch = ord.json && ord.json.key_id === KEY_ID;
  check("razorpay order created", ord.status === 200 && /^order_/.test(orderId || ""), "status " + ord.status);
  check("live key matches local test key", !!keyMatch, (ord.json && ord.json.key_id || "?") + " vs local");
  ctx.orderId = orderId;
  if (!orderId) return finish();

  // 5 — sign the payment locally (what Razorpay's callback would deliver)
  const paymentId = "pay_e2e_" + stamp;
  const signature = crypto.createHmac("sha256", KEY_SECRET).update(orderId + "|" + paymentId).digest("hex");
  const ver = await jfetch(BASE + "/api/razorpay/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ order_id: orderId, payment_id: paymentId, signature, draft_token: token }),
  });
  check("verify signature accepted", ver.status === 200 && ver.json && ver.json.payment_status === "paid", "status " + ver.status);

  // 6 — tampered signature must be rejected
  const bad = await jfetch(BASE + "/api/razorpay/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ order_id: orderId, payment_id: "pay_tampered", signature: "deadbeef", draft_token: token }),
  });
  check("tampered signature rejected", bad.status === 400, "status " + bad.status);

  // 7 — publish the paid preview
  const pub = await jfetch(BASE + "/api/publish-preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ draft_token: token }),
  });
  const slug = pub.json && pub.json.slug;
  check("publish-preview ok", pub.status === 200 && !!slug, "status " + pub.status + " " + (pub.json && pub.json.error || ""));
  ctx.slug = slug;
  if (!slug) return finish();

  // 8 — the customer's live website
  const page = await jfetch(BASE + "/" + slug + "/");
  const pageOk = page.status === 200
    && page.text.includes(bride) && page.text.includes(groom)
    && !page.text.includes("data:image"); // draft data URLs must not leak into published page
  check("live website 200 + names, no draft data", pageOk, "status " + page.status);

  // image URLs on the published page come from Supabase storage
  const imgMatch = page.text.match(/https:[^"']+\/storage\/v1\/object\/public\/[^"']+/);
  if (imgMatch) {
    const img = await jfetch(imgMatch[0]);
    check("published gallery image loads from storage", img.status === 200 && img.text && img.text.length > 100);
  } else {
    check("published gallery image loads from storage", false, "no storage image URL found in page");
  }

  return finish();

  async function finish() {
    fs.writeFileSync(path.join(__dirname, "e2e_context.json"), JSON.stringify(ctx, null, 2));
    const failed = results.filter((r) => !r.ok);
    console.log("\n" + (failed.length ? failed.length + " FAILED / " : "ALL ") + results.length + " checks — slug: " + (ctx.slug || "n/a"));
    await cleanUp(ctx);
    process.exit(failed.length ? 1 : 0);
  }
})().catch(async (e) => {
  console.error("E2E crashed:", e && e.message);
  await cleanUp(currentCtx);
  process.exit(2);
});

// The run's Supabase rows and images are removed whether it passed, failed or crashed.
async function cleanUp(ctx) {
  if (!ctx) return;
  if (KEEP) { console.log("E2E_KEEP=1: test data kept. Remove it with: node _tools/vercel_e2e_cleanup.cjs"); return; }
  try { await cleanupRun(ctx); } catch (e) { console.error("E2E cleanup failed:", e.message, "- run: node _tools/vercel_e2e_cleanup.cjs --all"); }
}
