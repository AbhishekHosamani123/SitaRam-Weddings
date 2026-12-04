// Baraat form payments (lib/form-payment.mjs): Razorpay and the Google Sheet are mocked.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createFormOrder, verifyFormPayment, handleFormWebhook } from "../lib/form-payment.mjs";

const env = {
  RZP_KEY_ID: "rzp_test_abc",
  RZP_KEY_SECRET: "keysecret",
  RZP_WEBHOOK_SECRET: "hooksecret",
  SHEET_PAYMENT_SECRET: "sheetsecret",
  SHEET_SCRIPT_URL: "https://sheet.example.test/exec",
};
const REF = "1AbCdEfGhIjKlMnOpQrStUv";

function mockFetch(routes) {
  const calls = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: String(url), method: init.method || "GET", body });
    for (const [match, reply] of routes) {
      if (String(url).includes(match) && (!reply.method || reply.method === (init.method || "GET"))) {
        const data = typeof reply.data === "function" ? reply.data(body) : reply.data;
        return new Response(JSON.stringify(data), { status: reply.status || 200 });
      }
    }
    return new Response("{}", { status: 404 });
  };
  return { calls, restore: () => { globalThis.fetch = orig; } };
}

const sign = (o, p) => createHmac("sha256", env.RZP_KEY_SECRET).update(o + "|" + p).digest("hex");
const order = { id: "order_1", amount: 99900, notes: { product: "showcase-form", sheet_ref: REF } };

test("creates a ₹999 order linked to the sheet row", async () => {
  const m = mockFetch([["/v1/orders", { method: "POST", data: (b) => ({ id: "order_1", amount: b.amount, currency: "INR", notes: b.notes }) }]]);
  try {
    const out = await createFormOrder(env, { sheet_ref: REF, template: "baraat" });
    assert.equal(out.order_id, "order_1");
    assert.equal(out.amount, 99900);
    assert.equal(out.key_id, "rzp_test_abc");
    assert.equal(m.calls[0].body.notes.sheet_ref, REF);
    assert.equal(m.calls[0].body.notes.product, "showcase-form");
  } finally { m.restore(); }
});

test("refuses an order without a saved form", async () => {
  await assert.rejects(createFormOrder(env, { sheet_ref: "../x" }), /Submit the form first/);
});

test("verified payment marks the sheet row paid with the server secret", async () => {
  const m = mockFetch([
    ["/v1/orders/order_1", { data: order }],
    ["/v1/payments/pay_1", { method: "GET", data: { id: "pay_1", order_id: "order_1", status: "captured", amount: 99900 } }],
    ["sheet.example.test", { method: "POST", data: { ok: true, row: 5 } }],
  ]);
  try {
    const out = await verifyFormPayment(env, { order_id: "order_1", payment_id: "pay_1", signature: sign("order_1", "pay_1") });
    assert.deepEqual(out, { ok: true, payment_status: "paid" });
    const sheet = m.calls.find((c) => c.url.includes("sheet.example.test"));
    assert.equal(sheet.body.action, "paid");
    // the Apps Script rejects any request without the form token, before the secret check
    assert.equal(sheet.body.token, "sr-7f3c9d21a6b84e05");
    assert.equal(sheet.body.secret, "sheetsecret");
    assert.equal(sheet.body.folderId, REF);
    assert.equal(sheet.body.paymentId, "pay_1");
    assert.equal(sheet.body.amount, 99900);
  } finally { m.restore(); }
});

test("an only-authorised payment is captured before the row is marked", async () => {
  const m = mockFetch([
    ["/v1/orders/order_1", { data: order }],
    ["/v1/payments/pay_1/capture", { method: "POST", data: { id: "pay_1", order_id: "order_1", status: "captured", amount: 99900 } }],
    ["/v1/payments/pay_1", { method: "GET", data: { id: "pay_1", order_id: "order_1", status: "authorized", amount: 99900 } }],
    ["sheet.example.test", { method: "POST", data: { ok: true } }],
  ]);
  try {
    await verifyFormPayment(env, { order_id: "order_1", payment_id: "pay_1", signature: sign("order_1", "pay_1") });
    assert.ok(m.calls.some((c) => c.url.endsWith("/payments/pay_1/capture")));
    assert.ok(m.calls.some((c) => c.url.includes("sheet.example.test")));
  } finally { m.restore(); }
});

test("a forged signature never reaches the sheet", async () => {
  const m = mockFetch([["sheet.example.test", { method: "POST", data: { ok: true } }]]);
  try {
    await assert.rejects(verifyFormPayment(env, { order_id: "order_1", payment_id: "pay_1", signature: "0".repeat(64) }), /Invalid payment signature/);
    assert.equal(m.calls.length, 0);
  } finally { m.restore(); }
});

test("a sheet failure is reported, not swallowed", async () => {
  const m = mockFetch([
    ["/v1/orders/order_1", { data: order }],
    ["/v1/payments/pay_1", { method: "GET", data: { id: "pay_1", order_id: "order_1", status: "captured", amount: 99900 } }],
    ["sheet.example.test", { method: "POST", data: { ok: false, error: "unauthorized" } }],
  ]);
  try {
    await assert.rejects(
      verifyFormPayment(env, { order_id: "order_1", payment_id: "pay_1", signature: sign("order_1", "pay_1") }),
      /sheet could not be updated: unauthorized/,
    );
  } finally { m.restore(); }
});

test("webhook marks the row paid even if the browser never came back", async () => {
  const raw = JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: { id: "pay_9", order_id: "order_1", amount: 99900, notes: {} } } },
  });
  const sig = createHmac("sha256", env.RZP_WEBHOOK_SECRET).update(raw).digest("hex");
  const m = mockFetch([
    ["/v1/orders/order_1", { data: order }],
    ["sheet.example.test", { method: "POST", data: { ok: true } }],
  ]);
  try {
    const out = await handleFormWebhook(env, raw, sig);
    assert.deepEqual(out, { ok: true, handled: true });
    const sheet = m.calls.find((c) => c.url.includes("sheet.example.test"));
    assert.equal(sheet.body.source, "webhook");
    assert.equal(sheet.body.paymentId, "pay_9");
  } finally { m.restore(); }
});

test("webhook with a bad signature is rejected", async () => {
  await assert.rejects(handleFormWebhook(env, "{}", "bad"), /Invalid webhook signature/);
});

test("webhook for other products (Ram Mandir previews) is ignored", async () => {
  const raw = JSON.stringify({ event: "order.paid", payload: { order: { entity: { id: "order_x", notes: { product: "wedding-website" } } }, payment: { entity: { id: "pay_x" } } } });
  const sig = createHmac("sha256", env.RZP_WEBHOOK_SECRET).update(raw).digest("hex");
  const m = mockFetch([]);
  try {
    assert.deepEqual(await handleFormWebhook(env, raw, sig), { ok: true, handled: false });
    assert.equal(m.calls.length, 0);
  } finally { m.restore(); }
});
