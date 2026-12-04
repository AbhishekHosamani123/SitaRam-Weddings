/**
 * Payments for the showcase-template forms (Baraat) whose submissions live in
 * the Google Sheet behind the Apps Script web app (wedding tamplate 2/apps-script).
 *
 *   1. The form saves the couple's row first; the row's "Payment" column says
 *      "Not done".
 *   2. POST /api/form-payment/order  { sheet_ref }  creates a Razorpay order whose
 *      notes carry sheet_ref (the row's Drive folder id).
 *   3. POST /api/form-payment/verify { order_id, payment_id, signature } checks
 *      Razorpay's signature, captures the payment if it is only authorised, and
 *      then THIS SERVER tells the sheet to mark the row "Done".
 *   4. POST /api/form-payment/webhook (Razorpay webhook: payment.captured /
 *      order.paid) does the same from Razorpay's side, so the row is marked
 *      even if the customer closes the tab right after paying.
 *
 * The browser can never mark a row paid itself: the Apps Script "paid" action
 * needs SHEET_PAYMENT_SECRET, which only the server knows. Marking is
 * idempotent, so verify + webhook both arriving is fine.
 *
 * One ESM source for all runtimes: worker.mjs imports it; server.js and the
 * Vercel functions load it with import(). `env` is process.env or the Worker env.
 *
 * Env:
 *   RZP_KEY_ID / RZP_KEY_SECRET   Razorpay keys (already used by the builder)
 *   RZP_WEBHOOK_SECRET            secret set on the Razorpay webhook
 *   SHEET_PAYMENT_SECRET          same value as the Apps Script property PAYMENT_SECRET
 *   SHEET_SCRIPT_URL              optional, defaults to the Baraat form's web app
 *   FORM_PRICE_PAISE              optional, default 99900 (₹999)
 */
import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";

const DEFAULT_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbyIxbtXlmIFXrB8nfB_utblX4EAw-R6sbtO3RS4J0PSihm6Nrvt7P72IYFNTNH9Iloo4A/exec";
// The Apps Script checks this form token on EVERY action before anything else
// (same public value the Baraat page sends); the "paid" action then also
// needs SHEET_PAYMENT_SECRET.
const DEFAULT_FORM_TOKEN = "sr-7f3c9d21a6b84e05";
const SHEET_REF_RE = /^[A-Za-z0-9_-]{10,100}$/;
const PRODUCT = "showcase-form";

export class PaymentError extends Error {
  constructor(message, status) { super(message); this.status = status || 400; }
}

export function formPricePaise(env) {
  const n = Number(env.FORM_PRICE_PAISE || 99900);
  return Number.isInteger(n) && n > 0 ? n : 99900;
}

function safeEqualHex(expected, given) {
  const a = Buffer.from(String(expected), "utf8");
  const b = Buffer.from(String(given || ""), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function rzp(env, method, pathname, body) {
  if (!env.RZP_KEY_ID || !env.RZP_KEY_SECRET) throw new PaymentError("Payments are not configured yet.", 503);
  let res;
  try {
    res = await fetch("https://api.razorpay.com/v1" + pathname, {
      method,
      headers: {
        Authorization: "Basic " + Buffer.from(env.RZP_KEY_ID + ":" + env.RZP_KEY_SECRET).toString("base64"),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new PaymentError(e && e.name === "TimeoutError" ? "Payment provider timed out — try again." : "Payment provider unavailable — try again.", 504);
  }
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { /* non-JSON error body */ }
  if (res.ok) return data;
  const err = data.error || {};
  throw new PaymentError(err.description || err.reason || `Razorpay HTTP ${res.status}`, 502);
}

/** Tell the sheet the row is paid (server → Apps Script, authenticated by the shared secret). */
export async function markSheetPaid(env, { sheetRef, paymentId, orderId, amount, source }) {
  const secret = env.SHEET_PAYMENT_SECRET;
  if (!secret) throw new PaymentError("SHEET_PAYMENT_SECRET is not set on the server.", 503);
  if (!SHEET_REF_RE.test(String(sheetRef || ""))) throw new PaymentError("This payment is not linked to a form.", 400);
  const res = await fetch(env.SHEET_SCRIPT_URL || DEFAULT_SCRIPT_URL, {
    method: "POST",
    // text/plain keeps Apps Script happy (it reads e.postData.contents either way)
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({
      token: env.SHEET_FORM_TOKEN || DEFAULT_FORM_TOKEN,
      action: "paid",
      secret,
      folderId: sheetRef,
      paymentId,
      orderId,
      amount,
      source: source || "verify",
    }),
    redirect: "follow",
    // Apps Script cold starts take a few seconds; never wait unbounded
    signal: AbortSignal.timeout(25000),
  }).catch((e) => {
    throw new PaymentError("Payment received, but the sheet did not respond: " + (e && e.name === "TimeoutError" ? "timed out" : "unreachable") + ". Your payment is safe — we will confirm it shortly.", 504);
  });
  let data = {};
  try { data = JSON.parse(await res.text()); } catch { /* HTML error page */ }
  if (!data.ok) throw new PaymentError("Payment received, but the sheet could not be updated: " + (data.error || `HTTP ${res.status}`), 502);
  return data;
}

/** POST /api/form-payment/order */
export async function createFormOrder(env, body) {
  const sheetRef = String((body && body.sheet_ref) || "");
  if (!SHEET_REF_RE.test(sheetRef)) throw new PaymentError("Submit the form first.", 400);
  const amount = formPricePaise(env);
  const order = await rzp(env, "POST", "/orders", {
    amount,
    currency: "INR",
    receipt: ("form-" + Date.now()).slice(0, 40),
    notes: {
      product: PRODUCT,
      template: String((body && body.template) || "baraat").slice(0, 40),
      sheet_ref: sheetRef,
    },
  });
  return { order_id: order.id, key_id: env.RZP_KEY_ID, amount: order.amount, currency: order.currency || "INR" };
}

// make sure the money is actually captured (accounts with manual capture leave
// a checkout payment "authorized" and Razorpay refunds those after a few days)
export async function ensureCaptured(env, payment) {
  if (payment.status === "captured") return payment;
  if (payment.status === "authorized") {
    return rzp(env, "POST", `/payments/${encodeURIComponent(payment.id)}/capture`, {
      amount: payment.amount,
      currency: payment.currency || "INR",
    });
  }
  throw new PaymentError(`Payment is ${payment.status || "not complete"}.`, 402);
}

/** POST /api/form-payment/verify */
export async function verifyFormPayment(env, body) {
  const orderId = String((body && body.order_id) || "");
  const paymentId = String((body && body.payment_id) || "");
  const expected = createHmac("sha256", env.RZP_KEY_SECRET || "").update(orderId + "|" + paymentId).digest("hex");
  if (!orderId || !paymentId || !safeEqualHex(expected, body && body.signature)) {
    throw new PaymentError("Invalid payment signature.", 400);
  }
  // trust only what Razorpay says about the order, never the browser
  const order = await rzp(env, "GET", `/orders/${encodeURIComponent(orderId)}`);
  const notes = order.notes || {};
  if (notes.product !== PRODUCT || !notes.sheet_ref) throw new PaymentError("This payment is not linked to a form.", 400);
  let payment = await rzp(env, "GET", `/payments/${encodeURIComponent(paymentId)}`);
  if (payment.order_id !== orderId) throw new PaymentError("Payment does not belong to this order.", 400);
  payment = await ensureCaptured(env, payment);
  await markSheetPaid(env, {
    sheetRef: notes.sheet_ref,
    paymentId,
    orderId,
    amount: payment.amount,
    source: "verify",
  });
  return { ok: true, payment_status: "paid" };
}

/**
 * POST /api/form-payment/webhook — raw body + X-Razorpay-Signature header.
 * Returns { ok, handled }. Events that are not ours are acknowledged and ignored.
 */
export async function handleFormWebhook(env, rawBody, signature) {
  const secret = env.RZP_WEBHOOK_SECRET;
  if (!secret) throw new PaymentError("RZP_WEBHOOK_SECRET is not set on the server.", 503);
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  if (!safeEqualHex(expected, signature)) throw new PaymentError("Invalid webhook signature.", 400);
  let evt = {};
  try { evt = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody)); } catch { /* ignore */ }
  if (evt.event !== "payment.captured" && evt.event !== "order.paid") return { ok: true, handled: false };
  const payment = (evt.payload && evt.payload.payment && evt.payload.payment.entity) || {};
  let order = (evt.payload && evt.payload.order && evt.payload.order.entity) || null;
  if ((!order || !order.notes || !order.notes.sheet_ref) && payment.order_id) {
    order = await rzp(env, "GET", `/orders/${encodeURIComponent(payment.order_id)}`);
  }
  const notes = (order && order.notes) || {};
  if (notes.product !== PRODUCT || !notes.sheet_ref) return { ok: true, handled: false };
  await markSheetPaid(env, {
    sheetRef: notes.sheet_ref,
    paymentId: payment.id || "",
    orderId: (order && order.id) || payment.order_id || "",
    amount: payment.amount || (order && order.amount_paid) || 0,
    source: "webhook",
  });
  return { ok: true, handled: true };
}
