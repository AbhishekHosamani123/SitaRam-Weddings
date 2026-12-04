// Reliability / performance behaviour of worker.mjs: health check, rate limits,
// resized image variants, couple-row caching + ETags, duplicate-order reuse and
// the Razorpay webhook for preview checkouts. All network calls are mocked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac } from "node:crypto";

const { default: worker } = await import("../worker.mjs");

const SB = "https://sb.example.test";
function baseEnv(extra = {}) {
  return {
    SUPABASE_URL: SB,
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    RZP_KEY_ID: "rzp_test_abc",
    RZP_KEY_SECRET: "secret",
    RZP_WEBHOOK_SECRET: "whsec",
    WEBSITE_PRICE_PAISE: "99900",
    ASSETS: { fetch: async () => new Response("not found", { status: 404 }) },
    ...extra,
  };
}

async function withFetch(handler, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  try { return await fn(); } finally { globalThis.fetch = original; }
}

test("health check reports configuration without exposing secrets", async () => {
  const res = await worker.fetch(new Request("https://sita.example/api/health"), baseEnv());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.config.supabase, true);
  assert.equal(body.config.razorpay, true);
  assert.ok(!JSON.stringify(body).includes("secret"));
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
});

test("deep health check fails with 503 when Supabase is down", async () => {
  await withFetch(async () => new Response("", { status: 500 }), async () => {
    const res = await worker.fetch(new Request("https://sita.example/api/health?deep=1", { headers: { "CF-Connecting-IP": "10.0.0.9" } }), baseEnv());
    assert.equal(res.status, 503);
    assert.equal((await res.json()).supabase.ok, false);
  });
});

test("POST APIs are rate limited per client", async () => {
  const env = baseEnv();
  const send = () => worker.fetch(new Request("https://sita.example/api/razorpay/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.1.1.1" },
    body: JSON.stringify({ order_id: "o", payment_id: "p", signature: "bad" }),
  }), env);
  const statuses = [];
  for (let i = 0; i < 35; i++) statuses.push((await send()).status);
  assert.equal(statuses[0], 400);
  assert.equal(statuses.at(-1), 429);
  // a different client is unaffected
  const other = await worker.fetch(new Request("https://sita.example/api/razorpay/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.1.1.2" },
    body: "{}",
  }), env);
  assert.equal(other.status, 400);
});

test("uses the Workers rate-limit binding when present", async () => {
  const env = baseEnv({ RL_WRITE: { limit: async () => ({ success: false }) } });
  const res = await worker.fetch(new Request("https://sita.example/api/create-preview", {
    method: "POST", headers: { "CF-Connecting-IP": "10.2.2.2" }, body: "{}",
  }), env);
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("retry-after"), "60");
});

test("serves a resized WebP for Framer scale-down-to image URLs", async () => {
  const seen = [];
  const env = baseEnv({
    ASSETS: {
      fetch: async (req) => {
        const url = new URL(req.url || req);
        seen.push(url.pathname);
        if (url.pathname === "/mirror/framerusercontent.com/images/_sd/1024/A.png.webp") return new Response("small", { status: 200 });
        return new Response("original", { status: 200, headers: { "Content-Type": "image/png" } });
      },
    },
  });
  const url = "https://sita.example/mirror/framerusercontent.com/images/A.png?scale-down-to=1024&width=1515";
  const webp = await worker.fetch(new Request(url, { headers: { Accept: "image/avif,image/webp,*/*" } }), env);
  assert.equal(await webp.text(), "small");
  assert.equal(webp.headers.get("content-type"), "image/webp");
  assert.equal(webp.headers.get("vary"), "Accept");
  assert.match(webp.headers.get("cache-control"), /immutable/);
  // browsers that do not advertise WebP get the original
  const png = await worker.fetch(new Request(url, { headers: { Accept: "image/png" } }), env);
  assert.equal(await png.text(), "original");
});

test("unknown couple slugs are cached briefly instead of querying Supabase every time", async () => {
  let queries = 0;
  await withFetch(async (url) => {
    if (String(url).startsWith(SB + "/rest/v1/couples")) { queries++; return Response.json([]); }
    throw new Error("unexpected fetch " + url);
  }, async () => {
    const env = baseEnv();
    for (let i = 0; i < 5; i++) {
      const res = await worker.fetch(new Request("https://sita.example/nobody-here-xyz/"), env);
      assert.equal(res.status, 404);
    }
  });
  assert.equal(queries, 1);
});

test("a second checkout click for the same preview reuses the open Razorpay order", async () => {
  const token = "c".repeat(64);
  let ordersCreated = 0;
  await withFetch(async (url) => {
    const u = String(url);
    if (u.includes("/rest/v1/preview_drafts")) {
      return Response.json([{
        id: "11111111-1111-1111-1111-111111111111", lead_id: "l", template_id: "ram-mandir", draft_data: {}, status: "unpaid",
        expires_at: new Date(Date.now() + 3600e3).toISOString(),
        payment_pending_until: new Date(Date.now() + 600e3).toISOString(),
        payment_order_id: "order_existing",
      }]);
    }
    if (u.includes("api.razorpay.com")) { ordersCreated++; return Response.json({ id: "order_new", amount: 99900 }); }
    throw new Error("unexpected fetch " + u);
  }, async () => {
    const res = await worker.fetch(new Request("https://sita.example/api/razorpay/order", {
      method: "POST", headers: { "CF-Connecting-IP": "10.3.3.3" },
      body: JSON.stringify({ amount: 99900, draft_token: token }),
    }), baseEnv());
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.order_id, "order_existing");
    assert.equal(body.reused, true);
  });
  assert.equal(ordersCreated, 0);
});

test("preview payment webhook marks the draft paid once and ignores replays", async () => {
  const draftId = "22222222-2222-2222-2222-222222222222";
  const state = { verified: false, draftStatus: "unpaid", writes: [] };
  const handler = async (url, init = {}) => {
    const u = String(url);
    const method = init.method || "GET";
    if (u.startsWith("https://api.razorpay.com/v1/orders/")) return Response.json({ id: "order_1", notes: { product: "wedding-website", draft_id: draftId } });
    if (u.includes("/rest/v1/preview_payment_orders") && method === "GET") {
      return Response.json([{ order_id: "order_1", draft_id: draftId, payment_id: state.verified ? "pay_1" : null, verified_at: state.verified ? "now" : null }]);
    }
    if (u.includes("/rest/v1/preview_drafts") && method === "GET") {
      return Response.json([{ id: draftId, lead_id: "lead_1", template_id: "ram-mandir", status: state.draftStatus, expires_at: new Date(Date.now() + 3600e3).toISOString(), payment_id: state.verified ? "pay_1" : null }]);
    }
    if (method !== "GET") {
      state.writes.push(method + " " + u.split("?")[0].replace(SB, ""));
      if (u.includes("/rest/v1/preview_payment_orders")) state.verified = true;
      if (u.includes("/rest/v1/preview_drafts")) state.draftStatus = "paid";
      return Response.json([{}]);
    }
    throw new Error("unexpected fetch " + u);
  };
  const evt = { event: "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 99900, notes: { product: "wedding-website" } } } } };
  const raw = JSON.stringify(evt);
  const sig = createHmac("sha256", "whsec").update(raw).digest("hex");
  const send = (signature) => worker.fetch(new Request("https://sita.example/api/razorpay/webhook", {
    method: "POST", headers: { "X-Razorpay-Signature": signature }, body: raw,
  }), baseEnv());
  await withFetch(handler, async () => {
    assert.equal((await send("deadbeef")).status, 400);
    const first = await send(sig);
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { ok: true, handled: true });
    const writesAfterFirst = state.writes.length;
    assert.ok(state.writes.some((w) => w.includes("/rest/v1/orders")));
    const replay = await send(sig);
    assert.equal((await replay.json()).duplicate, true);
    assert.equal(state.writes.length, writesAfterFirst);
  });
});
