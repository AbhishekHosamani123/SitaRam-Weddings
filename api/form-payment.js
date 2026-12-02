/**
 * Vercel serverless function — Baraat (showcase template) form payments.
 * Mirrors POST /api/form-payment/{order,verify,webhook} on server.js / worker.mjs;
 * the logic is in lib/form-payment.mjs.
 */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }
  const action = String((req.query && req.query.action) || "");
  try {
    const FP = await import("../lib/form-payment.mjs");
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    if (action === "webhook") {
      res.status(200).json(await FP.handleFormWebhook(process.env, raw, req.headers["x-razorpay-signature"]));
      return;
    }
    let b = {};
    try { b = JSON.parse(raw.toString("utf8") || "{}"); } catch { /* empty */ }
    if (action === "order") res.status(200).json(await FP.createFormOrder(process.env, b));
    else if (action === "verify") res.status(200).json(await FP.verifyFormPayment(process.env, b));
    else res.status(404).json({ error: "no such api route" });
  } catch (e) {
    res.status((e && e.status) || 500).json({ error: String((e && e.message) || "Payment error") });
  }
};

// the webhook signature is over the raw body, so keep Vercel from parsing it
module.exports.config = { api: { bodyParser: false } };
