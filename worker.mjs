/**
 * SitaRam Weddings — Cloudflare Worker (self-contained).
 *
 * Serves:
 *   • static assets from public/ via the ASSETS binding
 *   • the public API natively (previously proxied to a now-dead Vercel origin):
 *       POST /api/create-preview        — save draft (Supabase)
 *       GET  /api/draft-site?token=     — render a draft site
 *       POST /api/publish-preview       — publish a paid draft
 *       GET  /preview/:token            — preview shell (unlock bar + iframe)
 *       POST /api/razorpay/order        — create Razorpay order
 *       POST /api/razorpay/verify       — verify payment signature
 *       POST /api/public-website        — direct publish with payment
 *       GET  /:slug                     — dynamic couple website (Supabase)
 *       GET  /mirror/.../sites/.../<slug>-page.mjs|<slug>-main.mjs — per-couple bundles
 *
 * Secrets (wrangler secret put): RZP_KEY_ID, RZP_KEY_SECRET, SUPABASE_URL,
 * SUPABASE_SERVICE_ROLE_KEY, WEBSITE_PRICE_PAISE (or var), SUPABASE_BUCKET (optional).
 */
import { Buffer } from "node:buffer";
import { SITE_SUBDIR_ID, PAGE_BUNDLE, MAIN_BUNDLE, buildLegacyCouplePage, normalizeFramerText } from "./worker/lib/legacy-build.mjs";
import { sbEnabled, sbSelect, sbInsert, sbUpdate, sbUploadImage, sbPatchRaw } from "./worker/lib/supabase.mjs";
import { websitePricePaise, previewPaymentsEnabled, rzpCreateOrder, rzpVerifyPayment, rzpAuthOk } from "./worker/lib/razorpay.mjs";
import { createFormOrder, verifyFormPayment, handleFormWebhook } from "./lib/form-payment.mjs";
import {
  createOrUpdateDraft, getDraft, deleteDraft, isExpired, paymentWindowOpen,
  createPaymentOrder, markPaymentVerified, getVerifiedPayment,
} from "./worker/lib/drafts.mjs";
import { publishPreview } from "./worker/lib/publish.mjs";
import { externalizeImages, parseImagePath, decodeSlot } from "./worker/lib/draft-images.mjs";

const PREVIEW_PATH = /^\/preview\/([a-f0-9]{64})\/?$/i;
const BUNDLE_RE = /^\/mirror\/framerusercontent\.com\/sites\/[^/]+\/([a-z0-9-]+)-(page|main)\.mjs$/;
const SLUG_RE = /^\/([a-z0-9-]+)\/?$/;
const AVAILABLE_TEMPLATES = ["ram-mandir"];

// ---------------------------------------------------------------------------
// small response helpers
// ---------------------------------------------------------------------------
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function html(body, status = 200, headers = {}) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function text(body, status = 200, headers = {}) {
  return new Response(body, { status, headers });
}

function js(body, status = 200, headers = {}) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

async function readJson(request, limit = 8e6) {
  try {
    const raw = await request.text();
    if (raw.length > limit) return {};
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function originOf(request) {
  const url = new URL(request.url);
  const fwdHost = request.headers.get("x-forwarded-host");
  const fwdProto = request.headers.get("x-forwarded-proto");
  if (fwdHost && /^[a-z0-9.-]+(:\d+)?$/i.test(fwdHost.split(",")[0].trim())) {
    const host = fwdHost.split(",")[0].trim();
    const proto = (fwdProto || url.protocol.replace(":", "")).split(",")[0].trim();
    return `${proto}://${host}`;
  }
  return url.origin;
}

// ---------------------------------------------------------------------------
// Supabase couple rows
// ---------------------------------------------------------------------------
function rowToCouple(row) {
  const d = (row && row.data) || {};
  return {
    id: row.id,
    slug: row.slug,
    template: row.template || "ram-mandir",
    title: row.title,
    metaDescription: row.meta_description,
    source: row.source || "public",
    demo: !!row.demo,
    active: row.active !== false,
    paymentStatus: row.payment_status || "unpaid",
    paymentRef: row.payment_ref || null,
    paidAt: row.paid_at ? Date.parse(row.paid_at) : null,
    contact: row.contact || "",
    createdAt: row.created_at ? Date.parse(row.created_at) : Date.now(),
    ...d,
  };
}

// ---------------------------------------------------------------------------
// template sources (static assets, cached per isolate)
// ---------------------------------------------------------------------------
let legacyCache = null;
async function legacySources(env, request) {
  if (legacyCache) return legacyCache;
  const origin = new URL(request.url).origin;
  const base = `/mirror/framerusercontent.com/sites/${SITE_SUBDIR_ID}/`;
  const [htmlRes, pageRes, mainRes] = await Promise.all([
    env.ASSETS.fetch(new URL("/engine/ram-mandir-template.html", origin)),
    env.ASSETS.fetch(new URL(base + PAGE_BUNDLE, origin)),
    env.ASSETS.fetch(new URL(base + MAIN_BUNDLE, origin)),
  ]);
  if (!htmlRes.ok || !pageRes.ok || !mainRes.ok) {
    throw new Error("Template sources are unavailable.");
  }
  legacyCache = {
    html: await htmlRes.text(),
    pageBundle: normalizeFramerText(await pageRes.text()),
    mainBundle: await mainRes.text(),
  };
  return legacyCache;
}

async function renderCouplePage(env, request, couple) {
  const tpl = couple.template && AVAILABLE_TEMPLATES.includes(couple.template) ? couple.template : "ram-mandir";
  if (tpl !== "ram-mandir") throw new Error(`Unknown template "${couple.template}"`);
  const L = await legacySources(env, request);
  return buildLegacyCouplePage(couple, L.html, L.pageBundle, L.mainBundle, {
    rootOnly: false,
    noWrite: true,
    siteUrl: originOf(request),
  });
}

// ---------------------------------------------------------------------------
// draft rendering (port of lib/render-draft.js)
// ---------------------------------------------------------------------------
const REL_SPEC_RE = /(["'`])(\.{1,2}\/[A-Za-z0-9._\-\/@%]+\.(?:mjs|js|css|json))\1/g;
const PAGE_SPEC = "srw-preview-page";

function absolutize(src, dirUrl) {
  return src.replace(REL_SPEC_RE, (match, quote, specifier) => quote + new URL(specifier, dirUrl).href + quote);
}

function jsDataUrl(source) {
  return "data:text/javascript;base64," + Buffer.from(source, "utf8").toString("base64");
}

function addPreviewWatermark(htmlStr) {
  const overlay = `<style id="srw-preview-watermark-style">#srw-preview-watermark{position:fixed;inset:0;z-index:2147483647;pointer-events:none;opacity:.22;background:repeating-linear-gradient(-30deg,transparent 0 170px,#fff 171px 202px,transparent 203px 360px)}#srw-preview-watermark:after{content:"PREVIEW · PAY ₹999 TO UNLOCK";position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);padding:16px 25px;border:2px solid #a83e4c;border-radius:10px;color:#a83e4c;background:#fffdf9a8;font:800 clamp(18px,3vw,32px)/1.2 Arial,sans-serif;white-space:nowrap;letter-spacing:.04em}</style><div id="srw-preview-watermark" aria-hidden="true"></div>`;
  if (/<\/body\s*>/i.test(htmlStr)) return htmlStr.replace(/<\/body\s*>/i, overlay + "</body>");
  return htmlStr + overlay;
}

async function renderDraftPage(env, request, draft, token) {
  let couple = { ...draft.draft_data, slug: "preview-" + draft.id.replace(/-/g, "") };
  // serve photos as separate (cacheable) image URLs instead of inlining them
  if (token) couple = externalizeImages(couple, originOf(request) + "/api/draft-image/" + encodeURIComponent(token));
  if (draft.template_id !== "ram-mandir") throw new Error("The selected wedding template is no longer available.");

  const L = await legacySources(env, request);
  const result = buildLegacyCouplePage(couple, L.html, L.pageBundle, L.mainBundle, {
    rootOnly: false,
    noWrite: true,
    siteUrl: originOf(request),
  });
  if (!result.bundles) throw new Error("Could not render the wedding preview.");
  // one URL per photo (drop Framer's ?width=/scale-down-to= suffixes) so the
  // browser downloads and caches each photo once
  const oneUrl = (s) => String(s).replace(/(\/api\/draft-image\/[A-Za-z0-9%]+\/[A-Za-z0-9]+-[a-z0-9]+\.jpg)\?[^"'`\s)]*/g, "$1");
  result.html = oneUrl(result.html);
  result.bundles.page = oneUrl(result.bundles.page);
  result.bundles.main = oneUrl(result.bundles.main);

  const origin = originOf(request);
  const dirUrl = origin + `/mirror/framerusercontent.com/sites/${SITE_SUBDIR_ID}/`;
  const page = absolutize(result.bundles.page, dirUrl);
  const main = absolutize(result.bundles.main.split("./" + result.bundles.pageName).join(PAGE_SPEC), dirUrl);
  let out = result.html;
  const mainRe = new RegExp(`(["'])[^"']*${String(result.bundles.mainName).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\1`, "g");
  out = out.replace(mainRe, (match, quote) => quote + jsDataUrl(main) + quote);

  const importMap = `<script type="importmap">${JSON.stringify({ imports: { [PAGE_SPEC]: jsDataUrl(page) } })}</script>`;
  const headExtra = `<base href="${origin}/">${importMap}`;
  const renderedHtml = /<head[^>]*>/i.test(out) ? out.replace(/<head[^>]*>/i, (head) => head + headExtra) : headExtra + out;
  return draft.status === "unpaid" ? addPreviewWatermark(renderedHtml) : renderedHtml;
}

// ---------------------------------------------------------------------------
// preview shell (port of lib/preview-page.js)
// ---------------------------------------------------------------------------
function renderPreviewShell({ token, expiresAt, paid = false, publishedUrl = "" }) {
  const safeToken = String(token || "").replace(/[^a-f0-9]/gi, "");
  const safeExpiresAt = new Date(expiresAt).toISOString();
  const safePublishedUrl = JSON.stringify(publishedUrl);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">
<title>Wedding preview — SitaRam Weddings</title>
<link rel="icon" type="image/png" href="/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light;--ink:#3d222a;--muted:#735660;--brand:#c2535f;--gold:#e8b04b;--line:#f0ddd3;--paper:#fffdf9}
*{box-sizing:border-box}html,body{height:100%;min-height:100%;margin:0}body{height:100vh;height:100dvh;display:flex;flex-direction:column;overflow:hidden;font-family:Inter,Arial,sans-serif;color:var(--ink);background:#fff9f3}
.bar{position:relative;z-index:3;flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px clamp(14px,3vw,32px);background:#fffdf9;border-bottom:1px solid var(--line);box-shadow:0 4px 20px #3d222a12}
.brand{font-family:"Bricolage Grotesque",sans-serif;font-weight:700;font-size:17px}.meta{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.badge{font-size:13px;font-weight:700;color:#7a3a12;background:#fff0d6;border:1px solid #efd29f;border-radius:999px;padding:8px 12px}
.expires{font-size:12px;color:var(--muted)}
.unlock{border:0;border-radius:999px;background:linear-gradient(120deg,#d96c7a,#e8b04b);color:white;font-weight:700;font-size:14px;padding:12px 20px;min-height:44px;cursor:pointer;box-shadow:0 8px 18px #c2535f35}
.unlock:disabled{opacity:.6;cursor:wait}.layout{flex:1 1 auto;min-height:0;position:relative}.site{display:block;width:100%;height:100%;min-height:0;border:0;background:#fff}
.status{position:fixed;z-index:5;left:50%;bottom:16px;transform:translateX(-50%);padding:10px 16px;border-radius:999px;background:#3d222a;color:#fff;box-shadow:0 8px 24px #3d222a33;font-size:13px;display:none;max-width:calc(100% - 24px);text-align:center}
.status.show{display:block}.status.error{background:#9e2620}
@media(max-width:640px){.bar{align-items:flex-start}.meta{justify-content:flex-end;gap:8px}.expires{width:100%;text-align:right}.unlock{padding:10px 14px}}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
</style>
</head>
<body>
<header class="bar">
  <div class="brand">SitaRam Weddings</div>
  <div class="meta">
    <span class="badge" id="attemptBadge">${paid ? "Payment verified" : "Private preview"}</span>
    <span class="expires" id="expiry"></span>
    <button class="unlock" id="unlock" type="button" ${paid ? "hidden" : ""}>${paid ? "Unlocked" : "Unlock for ₹999"}</button>
  </div>
</header>
<main class="layout">
  <iframe class="site" id="site" title="Watermarked wedding website preview" referrerpolicy="no-referrer"></iframe>
</main>
<div class="status" id="status" role="status" aria-live="polite"></div>
<script>
(function(){
  "use strict";
  var token=${JSON.stringify(safeToken)};
  var expiry=new Date(${JSON.stringify(safeExpiresAt)});
  var paid=${paid ? "true" : "false"};
  var publishedUrl=${safePublishedUrl};
  var site=document.getElementById("site");
  var badge=document.getElementById("attemptBadge");
  var status=document.getElementById("status");
  var unlockButtons=[document.getElementById("unlock")];
  function showStatus(message,error){status.textContent=message;status.className="status show"+(error?" error":"")}
  function hideStatus(){status.className="status"}
  function removeWatermark(){
    var doc=site.contentDocument;
    if(!doc)return;
    var mark=doc.getElementById("srw-preview-watermark");
    var style=doc.getElementById("srw-preview-watermark-style");
    if(mark)mark.remove();
    if(style)style.remove();
  }
  document.getElementById("expiry").textContent=paid?"":"Preview expires "+expiry.toLocaleString();
  if(paid){
    badge.textContent="Payment verified";
    if(publishedUrl){location.replace(publishedUrl);return}
  }
  site.src="/api/draft-site?token="+encodeURIComponent(token);
  async function publishAfterPayment(payment){
    showStatus("Payment received — publishing your website…",false);
    try{
      var r=await fetch("/api/publish-preview",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({draft_token:token})});
      var data=await r.json().catch(function(){return {}});
      if(!r.ok)throw new Error(data.error||"Payment was received, but publishing failed.");
      showStatus("Your website is live. Opening it…",false);
      location.assign(data.url);
    }catch(error){showStatus(error.message+" You can retry publishing from this preview.",true)}
  }
  async function startCheckout(){
    if(paid){showStatus("Payment verified — finishing your website…",false);return publishAfterPayment(null)}
    unlockButtons.forEach(function(button){button.disabled=true});
    showStatus("Opening secure Razorpay checkout…",false);
    try{
      var orderResponse=await fetch("/api/razorpay/order",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({amount:99900,draft_token:token})});
      var order=await orderResponse.json().catch(function(){return {}});
      if(!orderResponse.ok||!order.order_id)throw new Error(order.error||"Could not start payment.");
      if(!window.Razorpay){
        await new Promise(function(resolve,reject){
          var script=document.createElement("script");script.src="https://checkout.razorpay.com/v1/checkout.js";
          script.onload=resolve;script.onerror=function(){reject(new Error("Could not load Razorpay checkout."))};document.head.appendChild(script);
        });
      }
      var checkout=new Razorpay({key:order.key_id,amount:order.amount,currency:order.currency||"INR",name:"SitaRam Weddings",description:"Wedding website unlock · ₹999",order_id:order.order_id,theme:{color:"#c2535f"},handler:async function(result){
        try{
          var verifiedResponse=await fetch("/api/razorpay/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({order_id:result.razorpay_order_id,payment_id:result.razorpay_payment_id,signature:result.razorpay_signature,draft_token:token})});
          var verified=await verifiedResponse.json().catch(function(){return {}});
          if(!verifiedResponse.ok||!verified.ok)throw new Error(verified.error||"Payment verification failed.");
          paid=true;removeWatermark();badge.textContent="Payment verified";document.getElementById("unlock").hidden=true;
          await publishAfterPayment({order_id:result.razorpay_order_id,payment_id:result.razorpay_payment_id,signature:result.razorpay_signature});
        }catch(error){showStatus(error.message+" Contact us if your payment was charged.",true)}
      },modal:{ondismiss:function(){hideStatus();unlockButtons.forEach(function(button){button.disabled=false})}}});
      checkout.open();
      hideStatus();
    }catch(error){showStatus(error.message,true);unlockButtons.forEach(function(button){button.disabled=false})}
  }
  unlockButtons.forEach(function(button){button.addEventListener("click",startCheckout)});
  if(paid&&!publishedUrl){
    document.getElementById("unlock").hidden=false;
    document.getElementById("unlock").textContent="Finish publishing";
  }
})();
</script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// API handlers
// ---------------------------------------------------------------------------
// Baraat (showcase template) form payments -> Google Sheet "Payment" column (lib/form-payment.mjs)
async function apiFormPayment(env, request, action) {
  try {
    if (action === "webhook") {
      const raw = await request.text();
      return json(await handleFormWebhook(env, raw, request.headers.get("x-razorpay-signature")));
    }
    const b = await readJson(request, 1e6);
    return json(action === "order" ? await createFormOrder(env, b) : await verifyFormPayment(env, b));
  } catch (e) {
    return json({ error: String((e && e.message) || "Payment error") }, (e && e.status) || 500);
  }
}

async function apiRazorpayOrder(env, request) {
  if (!rzpAuthOk(env)) return json({ error: "Payment provider is not configured." }, 503);
  const b = await readJson(request, 1e6);
  const amt = Number(b.amount);
  const price = websitePricePaise(env);
  if (b.draft_token && !previewPaymentsEnabled(env)) {
    return json({ error: "Preview checkout requires Razorpay test credentials. Explicitly enable live preview payments only after testing." }, 503);
  }
  if (!Number.isInteger(amt) || amt !== price) {
    return json({ error: "Invalid amount." }, 400);
  }
  try {
    let draft = null;
    if (b.draft_token) {
      draft = await getDraft(env, String(b.draft_token));
      if (!draft || isExpired(draft) || draft.status !== "unpaid") {
        return json({ error: "This preview has expired or is already unlocked." }, 410);
      }
    }
    const order = await rzpCreateOrder(env, amt, "weds-" + Date.now());
    if (draft) await createPaymentOrder(env, draft, order.id);
    return json({
      order_id: order.id,
      key_id: env.RZP_KEY_ID,
      amount: order.amount,
      currency: order.currency || "INR",
    });
  } catch (e) {
    const status = String(e && e.message || "").includes("Supabase") ? 503 : 502;
    return json({ error: String(e && e.message || "Payment provider unavailable — try again in a moment.") }, status);
  }
}

async function apiRazorpayVerify(env, request) {
  const b = await readJson(request, 1e6);
  if (!rzpVerifyPayment(env, b.order_id, b.payment_id, b.signature)) {
    return json({ error: "Invalid payment signature." }, 400);
  }
  if (b.draft_token) {
    if (!previewPaymentsEnabled(env)) {
      return json({ error: "Preview checkout requires Razorpay test credentials. Explicitly enable live preview payments only after testing." }, 503);
    }
    try {
      const draft = await getDraft(env, String(b.draft_token));
      if (!draft || isExpired(draft) && draft.status === "unpaid" && !paymentWindowOpen(draft)) {
        return json({ error: "This preview has expired." }, 410);
      }
      await markPaymentVerified(env, draft, {
        order_id: String(b.order_id),
        payment_id: String(b.payment_id),
        signature: String(b.signature),
      });
      return json({ ok: true, payment_status: "paid" });
    } catch (error) {
      return json({ error: String(error && error.message || "Payment could not be linked to this preview.") }, error.status || 409);
    }
  }
  if (sbEnabled(env)) {
    try {
      await sbInsert(env, "orders", {
        order_id: b.order_id,
        payment_id: b.payment_id,
        signature: b.signature || null,
        amount: websitePricePaise(env),
        couple_slug: null,
        created_at: new Date().toISOString(),
      }, { onConflict: "order_id" });
    } catch { /* non-fatal */ }
  }
  return json({ ok: true });
}

async function apiCreatePreview(env, request) {
  if (!sbEnabled(env)) return json({ error: "Supabase must be configured to save preview drafts." }, 503);
  const body = await readJson(request);
  const template = String(body.template || "");
  if (!AVAILABLE_TEMPLATES.includes(template)) {
    return json({ error: "Choose an available wedding template." }, 400);
  }
  try {
    const saved = await createOrUpdateDraft(env, template, body.couple, String(body.draft_token || ""));
    return json({
      draft_token: saved.token,
      preview_url: `${originOf(request)}/preview/${saved.token}`,
      expires_at: saved.expiresAt,
    }, 201);
  } catch (error) {
    return json({ error: String(error && error.message || error) }, error.status || 400);
  }
}

async function apiDraftSite(env, request, token) {
  try {
    const draft = await getDraft(env, String(token || ""));
    if (!draft || isExpired(draft) && draft.status === "unpaid") {
      return text("Preview expired.", 410);
    }
    if (draft.status === "published" && draft.couple_slug) {
      return new Response(null, { status: 302, headers: { Location: `/${encodeURIComponent(draft.couple_slug)}/`, "Cache-Control": "no-store" } });
    }
    if (!["unpaid", "paid"].includes(draft.status) || !draft.draft_data) {
      return text("Preview unavailable.", 410);
    }
    const out = await renderDraftPage(env, request, draft, token);
    return html(out, 200, {
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer",
    });
  } catch (error) {
    const status = Number.isInteger(error && error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
    return text(status === 503 ? "Preview storage is temporarily unavailable." : "Could not render this wedding preview.", status, { "Cache-Control": "no-store" });
  }
}

// photos of a preview draft, referenced by the rendered preview page
async function apiDraftImage(env, rest) {
  const ref = parseImagePath(rest);
  if (!ref) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  try {
    const draft = await getDraft(env, ref.token);
    const img = draft && draft.draft_data ? decodeSlot(draft.draft_data, ref.slot) : null;
    if (!img) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    return new Response(img.bytes, { status: 200, headers: { "Content-Type": img.mime, "Cache-Control": "private, max-age=86400", "X-Robots-Tag": "noindex" } });
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

async function apiPublishPreview(env, request) {
  try {
    const body = await readJson(request, 1e6);
    const { slug } = await publishPreview(env, String(body.draft_token || ""));
    return json({ ok: true, slug, url: `${originOf(request)}/${encodeURIComponent(slug)}/` }, 200, { "Cache-Control": "no-store" });
  } catch (error) {
    return json({ error: String(error && error.message || "Could not publish the wedding website.") }, error.status || 500);
  }
}

async function previewShell(env, request, token) {
  try {
    const draft = await getDraft(env, String(token || ""));
    if (!draft) {
      return html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Preview expired</title><main style="font:16px system-ui;max-width:560px;margin:12vh auto;padding:24px;text-align:center"><h1>This wedding preview has expired</h1><p>Unpaid preview data is removed after 24 hours. Return to the builder to create a new preview.</p><a href="/create">Back to the builder</a></main>`, 410);
    }
    if (draft.status === "published" && draft.couple_slug) {
      return new Response(null, { status: 302, headers: { Location: `/${encodeURIComponent(draft.couple_slug)}/`, "Cache-Control": "no-store" } });
    }
    if (draft.status === "unpaid" && isExpired(draft)) {
      if (!paymentWindowOpen(draft)) await deleteDraft(env, draft.id);
      return html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Preview expired</title><main style="font:16px system-ui;max-width:560px;margin:12vh auto;padding:24px;text-align:center"><h1>This wedding preview has expired</h1><p>Unpaid preview data is removed after 24 hours. Return to the builder to create a new preview.</p><a href="/create">Back to the builder</a></main>`, 410);
    }
    return html(renderPreviewShell({
      token,
      expiresAt: draft.expires_at,
      paid: draft.status === "paid",
    }), 200, {
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer",
    });
  } catch {
    return json({ error: "Could not load this preview right now." }, 503);
  }
}

// ---------------------------------------------------------------------------
// public self-service publishing (port of api/public-website.js)
// ---------------------------------------------------------------------------
const MIME_EXT = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" };

async function saveImageData(env, dataUrl, slug, slot) {
  const m = /^data:([a-z/+]+);base64,(.+)$/.exec(dataUrl || "");
  if (!m) return null;
  const ext = MIME_EXT[m[1].toLowerCase()];
  if (!ext) return null;
  const buf = Buffer.from(m[2], "base64");
  if (buf.length < 100 || buf.length > 2.5 * 1024 * 1024) return null;
  try {
    return await sbUploadImage(env, `couples/${slug}/${slot}${ext}`, buf, "image/jpeg");
  } catch { return null; }
}

async function paidOrder(env, orderId, paymentId, signature) {
  if (!rzpVerifyPayment(env, orderId, paymentId, signature)) return null;
  try {
    const { json } = await sbSelect(env, "orders", { select: "order_id,payment_id,couple_slug", eq: { order_id: orderId }, limit: 2 });
    return (json || []).find((r) => r.payment_id === paymentId) || null;
  } catch { return null; }
}

async function apiPublicWebsite(env, request) {
  if (!sbEnabled(env)) return json({ error: "Supabase must be configured." }, 503);
  if (!rzpAuthOk(env)) return json({ error: "Payment provider is not configured." }, 503);
  const b = await readJson(request);
  const template = AVAILABLE_TEMPLATES.includes(b.template) ? b.template : null;
  const c = (b.couple && typeof b.couple === "object") ? b.couple : {};
  const brideName = String((c.bride && c.bride.firstName) || "").trim().slice(0, 40);
  const groomName = String((c.groom && c.groom.firstName) || "").trim().slice(0, 40);
  const contact = String(c.contact || "").trim().replace(/\D/g, "").slice(0, 15);
  if (!template || !brideName || !groomName) {
    return json({ error: "Choose a template and provide bride & groom first names." }, 400);
  }
  if (contact.length < 10) {
    return json({ error: "Please provide a valid 10-digit contact number (required)." }, 400);
  }

  const pay = (b.payment && typeof b.payment === "object") ? b.payment : {};
  const order = await paidOrder(env, pay.order_id, pay.payment_id, pay.signature);

  const { json: rows } = await sbSelect(env, "couples", { order: "created_at.asc" });
  const all = (rows || []).map(rowToCouple);

  let slug = safeSlugPub(brideName + "-" + groomName);
  let n = 2;
  const existing = all.find((x) => String(x.slug).toLowerCase() === slug && x.source === "public" && x.contact === contact);
  if (!existing) {
    const taken = new Set(all.map((x) => String(x.slug).toLowerCase()));
    while (taken.has(slug)) slug = safeSlugPub(brideName + "-" + groomName) + "-" + n++;
  }

  const alreadyPaid = existing && existing.source === "public" && existing.paymentStatus === "paid";
  const paid = order ? await claimOrderFor(env, order, slug, all) : false;
  if (order && !paid && !alreadyPaid) {
    return json({ error: "This payment has already been used for another website. Please complete a new checkout." }, 402);
  }
  if (!paid && !alreadyPaid) {
    return json({ error: "Payment required before publishing. Please complete the ₹999 checkout." }, 402);
  }

  const imgs = (c.images && typeof c.images === "object") ? c.images : {};
  const images = {};
  const gallery = [];
  for (let i = 1; i <= 6; i++) {
    const slot = "gallery" + i;
    gallery.push(await saveImageData(env, imgs[slot], slug, slot));
  }
  for (const slot of ["hero", "bridePhoto", "groomPhoto", "portrait"]) {
    images[slot] = await saveImageData(env, imgs[slot], slug, slot);
  }

  const inv = (c.invitation && typeof c.invitation === "object") ? c.invitation : {};
  const stripP = (s, max) => String(s == null ? "" : s).trim().slice(0, max || 2000);
  const events = Array.isArray(c.events) ? c.events.map((e) => ({
    slot: 1,
    name: stripP(e && e.name, 80) || "Shaadi",
    day: stripP(e && e.day, 40),
    time: stripP(e && e.time, 40),
    dateLabel: stripP(e && e.dateLabel, 60),
    city: stripP(e && e.city, 80),
    venueName: stripP(e && e.venueName, 120),
    venueAddress: stripP(e && e.venueAddress, 200),
    lat: stripP(e && e.lat, 20),
    lng: stripP(e && e.lng, 20),
    note: stripP(e && e.note, 200) || "More details below",
  })).slice(0, 6) : [{
    slot: 1, name: "Shaadi", day: "", time: "", dateLabel: "", city: "",
    venueName: "", venueAddress: "", lat: "", lng: "", note: "More details below",
  }];
  if (!events.length) events.push({ slot: 1, name: "Shaadi", day: "", time: "", dateLabel: "", city: "", venueName: "", venueAddress: "", lat: "", lng: "", note: "More details below" });

  const wa = (c.whatsapp && typeof c.whatsapp === "object") ? c.whatsapp : {};
  const intl = stripP(wa.intl, 20).replace(/\D/g, "").slice(0, 15);

  const couple = {
    id: existing ? existing.id : null,
    slug,
    demo: existing ? existing.demo : false,
    active: true,
    source: "public",
    paymentStatus: paid ? "paid" : (existing && existing.paymentStatus ? existing.paymentStatus : "unpaid"),
    ...(paid ? { paymentRef: pay.payment_id, paidAt: Date.now() } : {}),
    createdAt: existing && existing.createdAt ? existing.createdAt : Date.now(),
    contact,
    template,
    title: `${brideName} & ${groomName} | Wedding Invitation`,
    metaDescription: `Join us to celebrate the wedding of ${brideName} & ${groomName}.`,
    bride: { firstName: brideName, fullName: stripP(c.bride && c.bride.fullName, 120), parents: stripP(c.bride && c.bride.parents, 200), photo: null },
    groom: { firstName: groomName, fullName: stripP(c.groom && c.groom.fullName, 120), parents: stripP(c.groom && c.groom.parents, 200), photo: null },
    invitation: {
      headline: stripP(inv.headline, 200) || "{bride} weds {groom}",
      intro: stripP(inv.intro, 300),
      story: stripP(inv.story, 3000),
      hashtag: stripP(inv.hashtag, 60),
      closing: stripP(inv.closing, 120) || "Looking forward to see you",
    },
    events,
    countdownTarget: /^\d{4}-\d{2}-\d{2}T/.test(String(c.countdownTarget || "")) ? c.countdownTarget : "",
    whatsapp: { display: stripP(wa.display, 20), intl },
    gallery,
    thingsToKnow: [
      { key: "weather", title: "Weather", text: "" },
      { key: "staff", title: "Staff", text: "" },
      { key: "parking", title: "Parking", text: "" },
    ],
    images,
  };

  function coupleToRow(cc) {
    const {
      id, slug: s, template: t, title: ti, metaDescription: md, source, demo, active,
      paymentStatus, paymentRef, paidAt, contact: ct, createdAt, ...data
    } = cc || {};
    return {
      slug: String(s || "").trim(),
      template: t || "ram-mandir",
      title: ti || "",
      meta_description: md || null,
      source: source || "public",
      demo: !!demo,
      active: active !== false,
      payment_status: paymentStatus || "unpaid",
      payment_ref: paymentRef || null,
      paid_at: paidAt ? new Date(paidAt).toISOString() : null,
      contact: ct || "",
      data: data || {},
    };
  }

  try {
    if (existing) {
      await sbUpdate(env, "couples", { id: existing.id }, coupleToRow(couple));
    } else {
      const row = coupleToRow(couple);
      const { json: inserted } = await sbInsert(env, "couples", { ...row, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      if (inserted && inserted[0]) slug = inserted[0].slug || slug;
    }
    if (paid) {
      try {
        await sbInsert(env, "orders", {
          order_id: pay.order_id,
          payment_id: pay.payment_id,
          signature: pay.signature || null,
          amount: websitePricePaise(env),
          couple_slug: slug,
          created_at: new Date().toISOString(),
        }, { onConflict: "order_id" });
      } catch { /* non-fatal */ }
    }
    return json({ ok: true, slug, url: `${originOf(request)}/${slug}/` });
  } catch (e) {
    return json({ error: "Could not publish right now.", detail: String(e && e.message || e) }, 500);
  }
}

function safeSlugPub(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "couple";
}

async function claimOrderFor(env, order, slug, all) {
  if (!order) return false;
  const owner = order.couple_slug || null;
  if (owner === slug) return true;
  if (owner && all.some((x) => String(x.slug).toLowerCase() === String(owner).toLowerCase())) return false;
  const q = new URLSearchParams();
  q.set("order_id", `eq.${order.order_id}`);
  q.set("payment_id", `eq.${order.payment_id}`);
  q.set("couple_slug", owner ? `eq.${owner}` : "is.null");
  q.set("select", "order_id,couple_slug");
  try {
    const rows = await sbPatchRaw(env, `/rest/v1/orders?${q.toString()}`, { couple_slug: slug });
    if (Array.isArray(rows) && rows.length) return true;
  } catch { return false; }
  try {
    const { json } = await sbSelect(env, "orders", { select: "couple_slug", eq: { order_id: order.order_id }, limit: 1 });
    return !!(json && json[0] && json[0].couple_slug === slug);
  } catch { return false; }
}

// ---------------------------------------------------------------------------
// router
// ---------------------------------------------------------------------------
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;

    // API — always handled by the worker (no external origin anymore)
    if (p === "/api" || p.startsWith("/api/")) {
      const rest = p.slice("/api/".length).split("/").filter(Boolean);
      const route = rest[0] || "";
      try {
        if (route === "form-payment" && request.method === "POST" && ["order", "verify", "webhook"].includes(rest[1])) return await apiFormPayment(env, request, rest[1]);
        if (route === "razorpay" && rest[1] === "order" && request.method === "POST") return await apiRazorpayOrder(env, request);
        if (route === "razorpay" && rest[1] === "verify" && request.method === "POST") return await apiRazorpayVerify(env, request);
        if (route === "create-preview" && request.method === "POST") return await apiCreatePreview(env, request);
        if (route === "draft-image" && request.method === "GET") return await apiDraftImage(env, rest);
        if (route === "draft-site" && request.method === "GET") return await apiDraftSite(env, request, url.searchParams.get("token") || "");
        if (route === "publish-preview" && request.method === "POST") return await apiPublishPreview(env, request);
        if (route === "public-website" && request.method === "POST") return await apiPublicWebsite(env, request);
        return json({ error: "no such api route" }, 404);
      } catch (e) {
        return json({ error: String(e && e.message || e) }, 500);
      }
    }

    const previewMatch = PREVIEW_PATH.exec(p);
    if (previewMatch) return previewShell(env, request, previewMatch[1]);

    // /engine/ holds raw template sources read via the ASSETS binding — not public
    if (p === "/engine" || p.startsWith("/engine/")) return new Response("Not found", { status: 404 });

    // static assets first — mirrors local server behaviour (static wins)
    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404) return asset;

    // dynamic per-couple bundles
    const bm = BUNDLE_RE.exec(p);
    if (bm) {
      const slug = bm[1];
      const kind = bm[2];
      try {
        const { json: rows } = await sbSelect(env, "couples", { eq: { slug }, limit: 1 });
        const couple = rows && rows.length ? rowToCouple(rows[0]) : null;
        if (!couple || !couple.active) return text("Not found", 404);
        const { bundles } = await renderCouplePage(env, request, couple);
        if (!bundles) return text("Not found", 404);
        return js(kind === "page" ? bundles.page : bundles.main);
      } catch (e) {
        return text(String(e && e.message || e), 500);
      }
    }

    // dynamic couple pages (single-segment slug with no static file)
    const sm = SLUG_RE.exec(p);
    if (sm && !p.startsWith("/mirror/")) {
      const slug = sm[1].toLowerCase();
      if (!["create", "templates", "tpl", "couples", "admin", "engine"].includes(slug)) {
        try {
          const { json: rows } = await sbSelect(env, "couples", { eq: { slug }, limit: 1 });
          const couple = rows && rows.length ? rowToCouple(rows[0]) : null;
          if (couple && couple.active) {
            if (couple.template !== "ram-mandir") couple.template = "ram-mandir";
            const { html: out } = await renderCouplePage(env, request, couple);
            return html(out);
          }
        } catch (e) {
          return text("Could not render this page right now.", 500);
        }
      }
    }

    return new Response("Not found", { status: 404 });
  },
};
