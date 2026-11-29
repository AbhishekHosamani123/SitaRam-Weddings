const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { runInNewContext } = require("node:vm");
const DRAFTS = require("../lib/preview-drafts");
const { originFor, renderDraftPage } = require("../lib/render-draft");
const { renderPreviewShell } = require("../lib/preview-page");
const RAZORPAY = require("../lib/razorpay");
const draftSite = require("../api/draft-site");

test("Supabase migration creates the private orders table required by checkout", () => {
  const migration = fs.readFileSync(
    path.join(__dirname, "..", "supabase", "migrations", "20261127140000_create_orders_table.sql"),
    "utf8"
  );
  assert.match(migration, /create table if not exists public\.orders\s*\(/i);
  assert.match(migration, /order_id text primary key/i);
  assert.match(migration, /payment_id text not null unique/i);
  assert.match(migration, /amount bigint not null/i);
  assert.match(migration, /alter table public\.orders enable row level security/i);
  assert.match(migration, /grant all privileges on table public\.orders to service_role/i);
  assert.match(migration, /notify pgrst, 'reload schema'/i);
});

test("Supabase migration creates the private couples table required by publishing", () => {
  const migration = fs.readFileSync(
    path.join(__dirname, "..", "supabase", "migrations", "20261127210000_create_couples_table.sql"),
    "utf8"
  );
  assert.match(migration, /create table if not exists public\.couples\s*\(/i);
  assert.match(migration, /id uuid primary key/i);
  assert.match(migration, /slug text not null unique/i);
  assert.match(migration, /data jsonb not null/i);
  assert.match(migration, /payment_ref text unique/i);
  assert.match(migration, /alter table public\.couples enable row level security/i);
  assert.match(migration, /grant all privileges on table public\.couples to service_role/i);
  assert.match(migration, /notify pgrst, 'reload schema'/i);
});

const couple = {
  contact: "9876543210",
  bride: { firstName: "Asha", fullName: "Asha Rao" },
  groom: { firstName: "Arun", fullName: "Arun Das" },
  events: [{ name: "Wedding" }],
  images: {},
};

test("preview normalization keeps contact details out of wedding-site data", () => {
  const normalized = DRAFTS.normalizeDraft("ram-mandir", couple);
  assert.equal(normalized.phone, "9876543210");
  assert.equal(normalized.coupleNames, "Asha Rao & Arun Das");
  assert.equal("contact" in normalized.coupleData, false);
});

test("preview normalization rejects phone numbers shorter than ten digits", () => {
  assert.throws(
    () => DRAFTS.normalizeDraft("ram-mandir", { ...couple, contact: "12345" }),
    /valid contact phone number/
  );
});

test("local preview URLs use HTTP unless a proxy specifies the protocol", () => {
  assert.equal(originFor({ headers: { host: "127.0.0.1:8080" } }), "http://127.0.0.1:8080");
  assert.equal(originFor({ headers: { host: "localhost:8080" } }), "http://localhost:8080");
  assert.equal(
    originFor({ headers: { host: "127.0.0.1:8080", "x-forwarded-proto": "https" } }),
    "https://127.0.0.1:8080"
  );
  assert.equal(originFor({ headers: { host: "example.com" } }), "https://example.com");
});

test("draft HTML contains its own watermark while unpaid and removes it when paid", () => {
  const draft = {
    id: "00000000-0000-4000-8000-000000000001",
    template_id: "ram-mandir",
    status: "unpaid",
    draft_data: DRAFTS.normalizeDraft("ram-mandir", couple).coupleData,
  };
  const req = { headers: { host: "localhost:8080", "x-forwarded-proto": "http" } };
  const unpaidHtml = renderDraftPage(draft, req);
  assert.match(unpaidHtml, /srw-preview-watermark/);
  assert.match(unpaidHtml, /PAY ₹999 TO UNLOCK/);

  const paidHtml = renderDraftPage({ ...draft, status: "paid" }, req);
  assert.doesNotMatch(paidHtml, /srw-preview-watermark/);
});

test("preview shell allows unlimited opens and publishes only through the verified preview endpoint", () => {
  const html = renderPreviewShell({
    token: "a".repeat(64),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.doesNotMatch(html, /maxAttempts|srw_preview_attempts|free opens|Your free previews are used/i);
  assert.match(html, /Private preview/);
  assert.match(html, /height:100dvh/);
  assert.match(html, /\/api\/publish-preview/);
  assert.doesNotMatch(html, /\/api\/public-website/);
});

test("preview shell opens repeatedly without browser storage and flexes below its header", () => {
  const token = "b".repeat(64);
  const html = renderPreviewShell({ token, expiresAt: new Date(Date.now() + 60_000).toISOString() });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

  for (let open = 0; open < 5; open++) {
    const elements = {
      site: { src: "" },
      attemptBadge: { textContent: "Private preview" },
      expiry: { textContent: "" },
      status: { textContent: "", className: "" },
      unlock: { addEventListener() {}, disabled: false, hidden: false, textContent: "" },
    };

    runInNewContext(script, {
      document: { getElementById: (id) => elements[id] },
      localStorage: { getItem() { throw new Error("storage is not required"); }, setItem() { throw new Error("storage is not required"); } },
      location: { replace() {}, assign() {} },
      Date,
    });

    assert.equal(elements.site.src, `/api/draft-site?token=${token}`);
    assert.equal(elements.attemptBadge.textContent, "Private preview");
  }
});

test("draft checkout requires a Razorpay test-mode key", () => {
  const originalKey = process.env.RZP_KEY_ID;
  const originalLiveFlag = process.env.ALLOW_LIVE_PREVIEW_PAYMENTS;
  try {
    process.env.RZP_KEY_ID = "rzp_live_example";
    assert.equal(RAZORPAY.isTestMode(), false);
    delete process.env.ALLOW_LIVE_PREVIEW_PAYMENTS;
    assert.equal(RAZORPAY.previewPaymentsEnabled(), false);
    process.env.ALLOW_LIVE_PREVIEW_PAYMENTS = "true";
    assert.equal(RAZORPAY.previewPaymentsEnabled(), true);
    process.env.RZP_KEY_ID = "rzp_test_example";
    assert.equal(RAZORPAY.isTestMode(), true);
    process.env.ALLOW_LIVE_PREVIEW_PAYMENTS = "false";
    assert.equal(RAZORPAY.previewPaymentsEnabled(), true);
  } finally {
    if (originalKey === undefined) delete process.env.RZP_KEY_ID;
    else process.env.RZP_KEY_ID = originalKey;
    if (originalLiveFlag === undefined) delete process.env.ALLOW_LIVE_PREVIEW_PAYMENTS;
    else process.env.ALLOW_LIVE_PREVIEW_PAYMENTS = originalLiveFlag;
  }
});

test("draft lookup reports unavailable Supabase configuration without caching", async () => {
  const originalUrl = process.env.SUPABASE_URL;
  const originalServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    end(body) { this.body = body; },
  };
  try {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await draftSite({ method: "GET", query: { token: "a".repeat(64) } }, response);
    assert.equal(response.statusCode, 503);
    assert.equal(response.headers["Cache-Control"], "no-store");
    assert.equal(response.body, "Preview storage is temporarily unavailable.");
  } finally {
    if (originalUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalUrl;
    if (originalServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceKey;
  }
});
