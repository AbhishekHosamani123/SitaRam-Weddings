/**
 * Razorpay helper for Cloudflare Workers (fetch-based port of lib/razorpay.js).
 * Uses node:crypto (nodejs_compat) for HMAC signature verification.
 */
import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";

export function websitePricePaise(env) {
  return Number(env.WEBSITE_PRICE_PAISE || 99900);
}

export function isTestMode(env) {
  return String(env.RZP_KEY_ID || "").startsWith("rzp_test_");
}

export function previewPaymentsEnabled(env) {
  return isTestMode(env) || String(env.ALLOW_LIVE_PREVIEW_PAYMENTS || "").toLowerCase() === "true";
}

async function rzpRequest(env, method, pathname, body) {
  const id = env.RZP_KEY_ID || "";
  const secret = env.RZP_KEY_SECRET || "";
  let res;
  try {
    // bounded wait: a hung provider must not leave the checkout spinner running forever
    res = await fetch("https://api.razorpay.com/v1" + pathname, {
      method,
      headers: {
        Authorization: "Basic " + btoa(id + ":" + secret),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new Error(e && e.name === "TimeoutError" ? "Payment provider timed out — try again in a moment." : "Payment provider unavailable — try again in a moment.");
  }
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* non-JSON error body */ }
  if (res.status >= 200 && res.status < 300) return json;
  const err = json.error || {};
  throw new Error(err.description || err.reason || `Razorpay HTTP ${res.status}`);
}

// create a payment order (this does not charge anything — the client-side
// checkout completes it later)
// `notes` are stored on the Razorpay order and come back in webhooks, which is
// how a payment is matched to its preview even if the browser never returns.
export function rzpCreateOrder(env, amountPaise, receipt, notes = {}) {
  return rzpRequest(env, "POST", "/orders", {
    amount: amountPaise,
    currency: "INR",
    receipt: String(receipt || "").slice(0, 40),
    notes: { ...notes, product: "wedding-website" },
  });
}

export function rzpWebhookSignatureOk(env, rawBody, signature) {
  const secret = env.RZP_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(String(signature), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

// verify the signature Razorpay returns after a payment, using the key secret
export function rzpVerifyPayment(env, orderId, paymentId, signature) {
  if (!orderId || !paymentId || !signature) return false;
  const expected = createHmac("sha256", env.RZP_KEY_SECRET || "")
    .update(String(orderId) + "|" + String(paymentId))
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(String(signature), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function rzpAuthOk(env) {
  return !!(env.RZP_KEY_ID && env.RZP_KEY_SECRET);
}
