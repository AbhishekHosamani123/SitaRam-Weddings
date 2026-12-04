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
import { sbEnabled, sbSelect, sbInsert, sbUpdate, sbUploadImage, sbPatchRaw, sbPing } from "./worker/lib/supabase.mjs";
import { websitePricePaise, previewPaymentsEnabled, rzpCreateOrder, rzpVerifyPayment, rzpAuthOk, rzpWebhookSignatureOk } from "./worker/lib/razorpay.mjs";
import { createFormOrder, verifyFormPayment, handleFormWebhook } from "./lib/form-payment.mjs";
import {
  createOrUpdateDraft, getDraft, getDraftMeta, getDraftPhoto, deleteDraft, isExpired, paymentWindowOpen,
  createPaymentOrder, markPaymentVerified, getVerifiedPayment, handlePreviewPaymentWebhook,
} from "./worker/lib/drafts.mjs";
import { publishPreview } from "./worker/lib/publish.mjs";
import { externalizeImages, parseImagePath, decodeSlot, decodeDataUrl } from "./worker/lib/draft-images.mjs";
import { formPricePaise } from "./lib/form-payment.mjs";
import { renderBaraatPage, sampleVideoNotice } from "./worker/lib/baraat-render.mjs";
import * as baraat from "./worker/lib/baraat.mjs";
import * as admin from "./worker/lib/admin.mjs";
import { renderAdminPage } from "./worker/lib/admin-page.mjs";

const PREVIEW_PATH = /^\/preview\/([a-f0-9]{64})\/?$/i;
const BARAAT_PREVIEW_PATH = /^\/preview\/baraat\/([a-f0-9]{64})\/?$/i;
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

// ---------------------------------------------------------------------------
// structured logging (visible in Cloudflare Workers Logs / `wrangler tail`)
// ---------------------------------------------------------------------------
function log(level, event, fields = {}) {
  const line = JSON.stringify({ level, event, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For")?.split(",")[0].trim() || "unknown";
}

// ---------------------------------------------------------------------------
// rate limiting
// ---------------------------------------------------------------------------
// Uses the Workers Rate Limiting binding (RL_WRITE in wrangler.jsonc), which is
// shared across Cloudflare's edge. If the binding is missing (local tests, older
// config) a per-isolate fixed-window counter is used instead.
const RATE_LIMITS = {
  "create-preview": 20,
  "razorpay-order": 15,
  "razorpay-verify": 30,
  "publish-preview": 15,
  "public-website": 10,
  "form-order": 15,
  "form-verify": 30,
  "health-deep": 10,
  "admin-login": 10,
};
const localBuckets = new Map();
function localLimit(key, limit, windowMs = 60000) {
  const now = Date.now();
  let b = localBuckets.get(key);
  if (!b || now - b.start >= windowMs) {
    b = { start: now, count: 0 };
    localBuckets.set(key, b);
    if (localBuckets.size > 5000) localBuckets.delete(localBuckets.keys().next().value);
  }
  b.count++;
  return b.count <= limit;
}
async function rateLimited(env, request, bucket) {
  const limit = RATE_LIMITS[bucket] || 30;
  const key = bucket + ":" + clientIp(request);
  try {
    if (env.RL_WRITE && typeof env.RL_WRITE.limit === "function") {
      // edge-wide budget per bucket+IP (limit set in wrangler.jsonc)
      const { success } = await env.RL_WRITE.limit({ key });
      if (!success) return true;
    }
  } catch { /* fall through to the local counter */ }
  return !localLimit(key, limit);
}
function tooMany() {
  return json({ error: "Too many requests — please wait a minute and try again." }, 429, { "Retry-After": "60" });
}

// ---------------------------------------------------------------------------
// published couple rows: short per-isolate cache
// ---------------------------------------------------------------------------
// A shared invitation link can be opened by hundreds of guests within minutes.
// Each page view is three requests (HTML + two script bundles), each of which
// looked the couple up in Supabase. Rows are cached per isolate for a short
// time; unknown slugs are cached briefly too, so random URLs cannot hammer the
// database. Edits made in the dashboard show up within COUPLE_TTL_MS.
const COUPLE_TTL_MS = 60 * 1000;
const MISSING_TTL_MS = 15 * 1000;
const coupleCache = new Map();
async function getCoupleBySlug(env, slug) {
  const now = Date.now();
  const hit = coupleCache.get(slug);
  if (hit && hit.until > now) return hit.couple;
  const { json: rows } = await sbSelect(env, "couples", { eq: { slug }, limit: 1 });
  const couple = rows && rows.length ? rowToCouple(rows[0]) : null;
  coupleCache.set(slug, { couple, until: now + (couple ? COUPLE_TTL_MS : MISSING_TTL_MS) });
  if (coupleCache.size > 500) coupleCache.delete(coupleCache.keys().next().value);
  return couple;
}
function forgetCouple(slug) {
  coupleCache.delete(String(slug || "").toLowerCase());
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

// A couple page and its two script bundles arrive as three requests, each of
// which used to rebuild the whole page (~200 ms). Keep recent results per isolate.
const renderMemo = new Map();
function memoKey(couple, origin) {
  return origin + "|" + JSON.stringify(couple);
}
async function renderCouplePage(env, request, couple) {
  const key = memoKey(couple, originOf(request));
  const hit = renderMemo.get(key);
  if (hit) return hit;
  const out = await renderCouplePageUncached(env, request, couple);
  renderMemo.set(key, out);
  if (renderMemo.size > 20) renderMemo.delete(renderMemo.keys().next().value);
  return out;
}

async function renderCouplePageUncached(env, request, couple) {
  const tpl = couple.template && AVAILABLE_TEMPLATES.includes(couple.template) ? couple.template : "ram-mandir";
  if (tpl !== "ram-mandir") throw new Error(`Unknown template "${couple.template}"`);
  const L = await legacySources(env, request);
  const out = buildLegacyCouplePage(couple, L.html, L.pageBundle, L.mainBundle, {
    rootOnly: false,
    noWrite: true,
    siteUrl: originOf(request),
  });
  // shared links (WhatsApp etc.) show the couple's own main photo
  const hero = couple.images && couple.images.hero;
  out.html = setSocialImage(out.html, originOf(request), hero, `${couple.title || "Wedding invitation"} — photo`);
  return out;
}

// Point og:image / twitter:image at one absolute URL (relative or WebP images are
// ignored by WhatsApp). Falls back to the site-wide 1200x630 card.
function setSocialImage(html, origin, imageUrl, alt) {
  let url = "";
  try {
    if (imageUrl && !String(imageUrl).startsWith("data:")) url = new URL(String(imageUrl), origin + "/").href;
  } catch { url = ""; }
  const isCard = !url;
  if (isCard) url = origin + "/og-image.jpg";
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const drop = /<meta\b(?=[^>]*\b(?:property|name)=["'](?:og:image(?::[a-z_]+)?|twitter:image(?::alt)?)["'])[^>]*>\s*/gi;
  const tags =
    `<meta property="og:image" content="${esc(url)}">` +
    `<meta property="og:image:secure_url" content="${esc(url)}">` +
    (isCard ? `<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">` : "") +
    `<meta property="og:image:alt" content="${esc(alt || "Wedding invitation")}">` +
    `<meta name="twitter:image" content="${esc(url)}">`;
  html = html.replace(drop, "");
  if (!/property=["']og:site_name["']/i.test(html)) html = html.replace(/<head\b[^>]*>/i, (m) => m + `<meta property="og:site_name" content="SitaRam Weddings">`);
  return html.replace(/<head\b[^>]*>/i, (m) => m + tags);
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

function addPreviewWatermark(htmlStr, priceLabel = "₹999") {
  const overlay = `<style id="srw-preview-watermark-style">#srw-preview-watermark{position:fixed;inset:0;z-index:2147483647;pointer-events:none;opacity:.22;background:repeating-linear-gradient(-30deg,transparent 0 170px,#fff 171px 202px,transparent 203px 360px)}#srw-preview-watermark:after{content:"PREVIEW · PAY ${priceLabel} TO UNLOCK";position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);padding:16px 25px;border:2px solid #a83e4c;border-radius:10px;color:#a83e4c;background:#fffdf9a8;font:800 clamp(18px,3vw,32px)/1.2 Arial,sans-serif;white-space:nowrap;letter-spacing:.04em}</style><div id="srw-preview-watermark" aria-hidden="true"></div>`;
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
  // the page bundle comes from the importmap; a preload of it would download
  // and compile the 650 KB bundle a second time
  let out = result.html
    .split(/(<link[^>]*>)/)
    .filter((part) => !(part.startsWith("<link") && part.includes('rel="modulepreload"') && part.includes(result.bundles.pageName)))
    .join("");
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
function renderPreviewShell({ token, expiresAt, paid = false, publishedUrl = "", pricePaise = 99900, templateId = "", kind = "ram-mandir", notice = "" }) {
  const baraat = kind === "baraat";
  // back to the builder for this template: it restores the autosaved details
  // and updates this same preview link when "Create preview" is pressed again
  const safeTemplate = String(templateId || "").replace(/[^a-z0-9-]/gi, "").slice(0, 60);
  const editUrl = baraat ? "/templates/baraat/?continue=1" : "/create/" + (safeTemplate ? "?template=" + safeTemplate : "");
  const safePrice = Number.isInteger(pricePaise) && pricePaise > 0 ? pricePaise : 99900;
  const priceLabel = "₹" + (safePrice / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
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
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/landing/fonts/nichrome-bold.woff" as="font" type="font/woff" crossorigin>
<style>
/* same design language as the landing page and /create: blush canvas, black &
   white pills, signal orange, Nichrome display + Neue Montreal UI type */
@font-face{font-family:"Nichrome";src:url("/landing/fonts/nichrome-bold.woff") format("woff");font-weight:700;font-display:swap}
@font-face{font-family:"Neue Montreal";src:url("/landing/fonts/neuemontreal-regular.otf") format("opentype");font-weight:400;font-display:swap}
@font-face{font-family:"Neue Montreal";src:url("/landing/fonts/neuemontreal-medium.otf") format("opentype");font-weight:500;font-display:swap}
:root{color-scheme:light;--bg:#f8eee8;--bg-2:#f8e6da;--paper:#fdf8f5;--ink:#000;--ink-soft:#3b2a24;--muted:#7a645b;--brand:#ff5400;--line:rgba(0,0,0,.1);
  --f-display:"Nichrome","Arial Narrow",Arial,sans-serif;--f-ui:"Neue Montreal",Arial,Helvetica,sans-serif}
*{box-sizing:border-box}html,body{height:100%;min-height:100%;margin:0}body{height:100vh;height:100dvh;display:flex;flex-direction:column;overflow:hidden;font-family:var(--f-ui);color:var(--ink);background:var(--bg)}
:focus-visible{outline:2.5px solid var(--brand);outline-offset:3px}
.bar{position:relative;z-index:3;flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:76px;padding:10px clamp(16px,3vw,32px);background:rgba(248,238,232,.92);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
.brand{display:block;flex:0 0 auto;line-height:0}.brand img{height:42px;width:auto;display:block}
.meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end}
.pill{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 18px;border:0;border-radius:999px;background:#fff;color:var(--ink);font:500 14px var(--f-ui);text-decoration:none;white-space:nowrap;transition:background .25s,color .25s}
.pill svg{width:16px;height:16px;flex:none}
a.pill:hover{background:var(--ink);color:#fff}.pill[hidden]{display:none}
.badge{min-height:36px;padding:0 14px;background:var(--bg-2);font-size:13px}
.badge .dot{width:8px;height:8px;border-radius:50%;background:var(--brand)}
.badge.ok .dot{background:#1e9e5a}
.expires{min-height:36px;padding:0 14px;background:transparent;color:var(--ink-soft);font-size:13px;border:1.5px solid var(--line)}
.expires:empty{display:none}
.unlock{display:inline-flex;align-items:center;gap:12px;height:48px;padding:0 6px 0 22px;border:0;border-radius:999px;background:var(--ink);color:#fff;font:500 15px var(--f-ui);white-space:nowrap;cursor:pointer;transition:background .25s}
.unlock .dot{width:36px;height:36px;border-radius:50%;background:var(--brand);display:grid;place-items:center;transition:transform .35s cubic-bezier(.2,.8,.2,1)}
.unlock .dot svg{width:14px;height:14px}
.unlock:hover .dot{transform:rotate(-45deg)}
.unlock:disabled{opacity:.55;cursor:wait}.unlock[hidden]{display:none}
.layout{flex:1 1 auto;min-height:0;position:relative}.site{display:block;width:100%;height:100%;min-height:0;border:0;background:#fff}
.status{position:fixed;z-index:5;left:50%;bottom:18px;transform:translateX(-50%);padding:12px 20px;border-radius:999px;background:var(--ink);color:#fff;box-shadow:0 10px 26px rgba(0,0,0,.25);font-size:14px;display:none;max-width:calc(100% - 32px);text-align:center}
.status.show{display:block}.status.error{background:#c62828}
.notice{flex:0 0 auto;margin:0;padding:9px clamp(16px,3vw,32px);background:#fff3e8;color:var(--ink-soft);font-size:13px;line-height:1.4;text-align:center;border-top:1px solid var(--line)}.notice b{color:var(--brand)}
@media(max-width:760px){
  /* two compact rows: logo + countdown, then the two actions side by side */
  .bar{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:10px;min-height:0;padding:10px 16px 12px}
  .meta{display:contents}
  .brand img{height:30px}
  .badge{display:none}
  .expires{grid-row:1;grid-column:2;justify-self:end;min-height:0;padding:0;border:0;font-size:12px;color:var(--muted)}
  #editLink{grid-row:2;grid-column:1;min-height:42px;padding:0 14px;font-size:13px}
  .unlock{grid-row:2;grid-column:2;justify-content:space-between;height:42px;padding-left:16px;font-size:14px;gap:8px}
  .unlock .dot{width:30px;height:30px}
  .bar.is-paid .unlock,.unlock[hidden]{display:none}
}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
.party{position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.55);backdrop-filter:blur(4px);animation:pIn .3s ease both}
.party canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.party-card{position:relative;width:100%;max-width:440px;text-align:center;background:var(--paper);border-radius:28px;padding:32px 24px 26px;box-shadow:0 24px 70px rgba(0,0,0,.35);animation:pPop .55s cubic-bezier(.2,1.4,.4,1) .1s both}
.party-icon{font-size:58px;line-height:1;animation:pWobble 1.1s ease-in-out .6s infinite}
.party-title{margin:14px 0 0;font-family:var(--f-display);font-weight:700;text-transform:uppercase;font-size:44px;line-height:.9;color:var(--brand)}
.party-text{margin:14px 0 0;font-size:16px;line-height:1.5;color:var(--ink-soft)}
.party-link{display:block;margin:14px 0 0;padding:12px 16px;border-radius:999px;background:var(--bg);color:var(--ink);font-weight:500;font-size:14px;word-break:break-all;text-decoration:none}
.party-actions{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:20px}
.party-actions a,.party-actions button{border:0;border-radius:999px;min-height:46px;padding:0 20px;font:500 15px var(--f-ui);cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:8px;transition:background .25s,color .25s}
.party-open{background:var(--ink);color:#fff}.party-open:hover{background:var(--brand)}
.party-wa{background:#25d366;color:#fff}
.party-copy{background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--line)}.party-copy:hover{background:var(--ink);color:#fff}
.party-spin{display:inline-block;width:20px;height:20px;margin-top:16px;border:3px solid rgba(255,84,0,.25);border-top-color:var(--brand);border-radius:50%;animation:pSpin .8s linear infinite}
.party-err{color:#c62828}
@keyframes pIn{from{opacity:0}to{opacity:1}}@keyframes pPop{from{opacity:0;transform:scale(.6) translateY(30px)}to{opacity:1;transform:none}}
@keyframes pWobble{0%,100%{transform:rotate(0)}50%{transform:rotate(-12deg) scale(1.08)}}@keyframes pSpin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.party,.party-card,.party-icon{animation:none!important}}
</style>
</head>
<body>
<header class="bar">
  <a class="brand" href="/" aria-label="SitaRam Weddings home"><img src="/landing/logo.webp" alt="SitaRam Weddings" width="640" height="187"></a>
  <div class="meta">
    <span class="pill badge${paid ? " ok" : ""}"><span class="dot" aria-hidden="true"></span><span id="attemptBadge">${paid ? "Payment verified" : "Private preview"}</span></span>
    <span class="pill expires" id="expiry"></span>
    <a class="pill" id="editLink" href="${editUrl}" ${paid ? "hidden" : ""}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>Continue editing</a>
    <button class="unlock" id="unlock" type="button" ${paid ? "hidden" : ""}><span id="unlockLabel">${paid ? "Unlocked" : "Unlock for " + priceLabel}</span><span class="dot" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg></span></button>
  </div>
</header>
${notice && !paid ? `<p class="notice" id="notice">${notice}</p>` : ""}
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
  // friendly countdown ("Expires in 23h 40m"), refreshed every minute
  function renderExpiry(){
    var el=document.getElementById("expiry");
    if(paid){el.textContent="";return}
    var ms=expiry.getTime()-Date.now();
    if(ms<=0){el.textContent="Preview expired";return}
    var m=Math.floor(ms/60000),h=Math.floor(m/60);
    el.textContent="Expires in "+(h?h+"h "+(m%60)+"m":m+"m");
    el.title="Preview expires "+expiry.toLocaleString();
  }
  renderExpiry();setInterval(renderExpiry,60000);
  // load Razorpay's checkout in the background so "Unlock" opens it at once
  var rzpReady=null;
  function loadRzp(){
    if(window.Razorpay)return Promise.resolve();
    if(!rzpReady)rzpReady=new Promise(function(resolve,reject){
      var script=document.createElement("script");script.src="https://checkout.razorpay.com/v1/checkout.js";script.async=true;
      script.onload=resolve;script.onerror=function(){rzpReady=null;reject(new Error("Could not load Razorpay checkout."))};document.head.appendChild(script);
    });
    return rzpReady;
  }
  if(!paid)setTimeout(function(){loadRzp().catch(function(){})},1200);
  if(paid){
    badge.textContent="Payment verified";
    if(publishedUrl){location.replace(publishedUrl);return}
  }
  site.src=${JSON.stringify(baraat ? "/api/baraat/site?token=" : "/api/draft-site?token=")}+encodeURIComponent(token);
  // party poppers: confetti cannons from both bottom corners + a success card
  var party=null;
  function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
  function celebrate(){
    if(party)return party;
    var wrap=document.createElement("div");
    wrap.className="party";wrap.setAttribute("role","dialog");wrap.setAttribute("aria-modal","true");wrap.setAttribute("aria-label","Payment successful");
    wrap.innerHTML='<canvas aria-hidden="true"></canvas><div class="party-card"><div class="party-icon" aria-hidden="true">🎉</div><h2 class="party-title">Payment successful!</h2><div class="party-body"><p class="party-text">Publishing your wedding website…</p><span class="party-spin" aria-hidden="true"></span></div></div>';
    document.body.appendChild(wrap);
    party={el:wrap,body:wrap.querySelector(".party-body"),title:wrap.querySelector(".party-title")};
    if(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)return party;
    var cv=wrap.querySelector("canvas"),ctx=cv.getContext("2d"),dpr=Math.min(window.devicePixelRatio||1,2),W=0,H=0;
    function size(){W=cv.width=innerWidth*dpr;H=cv.height=innerHeight*dpr}size();addEventListener("resize",size);
    var C=["#d96c7a","#e8b04b","#ff5400","#3ddc97","#4dabff","#ffffff","#b46cff"],bits=[];
    function pop(fromLeft){
      for(var i=0;i<90;i++){
        var a=(fromLeft?-62:-118)+(Math.random()-.5)*40,s=(9+Math.random()*9)*dpr,rad=a*Math.PI/180;
        bits.push({x:fromLeft?0:W,y:H,vx:Math.cos(rad)*s,vy:Math.sin(rad)*s,w:(5+Math.random()*6)*dpr,h:(8+Math.random()*9)*dpr,r:Math.random()*6,vr:(Math.random()-.5)*.35,c:C[(Math.random()*C.length)|0],round:Math.random()<.3});
      }
    }
    var t0=performance.now(),shots=[0,250,1300,1550,2700,2950];
    (function tick(t){
      if(!document.body.contains(wrap))return;
      var el=t-t0;
      while(shots.length&&el>=shots[0]){pop(shots.length%2===0);shots.shift()}
      ctx.clearRect(0,0,W,H);
      for(var i=bits.length-1;i>=0;i--){
        var b=bits[i];b.vx*=.985;b.vy=b.vy*.985+.28*dpr;b.x+=b.vx;b.y+=b.vy;b.r+=b.vr;
        if(b.y>H+60){bits.splice(i,1);continue}
        ctx.save();ctx.translate(b.x,b.y);ctx.rotate(b.r);ctx.fillStyle=b.c;
        if(b.round){ctx.beginPath();ctx.arc(0,0,b.w/2,0,7);ctx.fill()}else ctx.fillRect(-b.w/2,-b.h/2,b.w,b.h*Math.abs(Math.cos(b.r*2)));
        ctx.restore();
      }
      if(shots.length||bits.length)requestAnimationFrame(tick);else removeEventListener("resize",size);
    })(t0);
    return party;
  }
  function showLive(url){
    var p=celebrate();p.title.textContent="Your website is live!";
    var share="https://wa.me/?text="+encodeURIComponent("Our wedding website is live! 💍 "+url);
    p.body.innerHTML='<p class="party-text">Congratulations! Share this link with your family and guests:</p>${baraat && notice ? '<p class="party-text">' + notice + '</p>' : ""}<a class="party-link" href="'+esc(url)+'">'+esc(url.replace(/^https?:\\/\\//,""))+'</a><div class="party-actions"><a class="party-open" href="'+esc(url)+'">Open my website →</a><a class="party-wa" href="'+esc(share)+'" target="_blank" rel="noopener">Share on WhatsApp</a><button type="button" class="party-copy">Copy link</button></div>';
    var copy=p.body.querySelector(".party-copy");
    copy.addEventListener("click",function(){
      var done=function(){copy.textContent="Copied ✓"};
      if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(url).then(done,function(){prompt("Copy your link:",url)});else prompt("Copy your link:",url);
    });
    setTimeout(function(){var o=p.body.querySelector(".party-open");if(o)o.focus()},300);
  }
  async function publishAfterPayment(payment){
    showStatus("Payment received — publishing your website…",false);
    try{
      var r=await fetch(${JSON.stringify(baraat ? "/api/baraat/verify" : "/api/publish-preview")},{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(${baraat ? "Object.assign({token:token},payment||{})" : "{draft_token:token}"})});
      var data=await r.json().catch(function(){return {}});
      if(!r.ok)throw new Error(data.error||"Payment was received, but publishing failed.");
      hideStatus();
      if(party){showLive(data.url);return}
      showStatus("Your website is live. Opening it…",false);
      location.assign(data.url);
    }catch(error){
      showStatus(error.message+" You can retry publishing from this preview.",true);
      if(party){
        party.title.textContent="Payment received";
        party.body.innerHTML='<p class="party-text party-err">'+esc(error.message)+'</p><div class="party-actions"><button type="button" class="party-copy">Close and retry</button></div>';
        party.body.querySelector("button").addEventListener("click",function(){party.el.remove();party=null});
      }
    }
  }
  async function startCheckout(){
    if(paid){showStatus("Payment verified — finishing your website…",false);return publishAfterPayment(null)}
    unlockButtons.forEach(function(button){button.disabled=true});
    showStatus("Opening secure Razorpay checkout…",false);
    try{
      var orderPromise=fetch(${JSON.stringify(baraat ? "/api/baraat/order" : "/api/razorpay/order")},{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({amount:${safePrice},draft_token:token,token:token})});
      var both=await Promise.all([orderPromise,loadRzp()]);
      var orderResponse=both[0];
      var order=await orderResponse.json().catch(function(){return {}});
      if(!orderResponse.ok||!order.order_id)throw new Error(order.error||"Could not start payment.");
      var checkout=new Razorpay({key:order.key_id,amount:order.amount,currency:order.currency||"INR",name:"SitaRam Weddings",description:${JSON.stringify(baraat ? "Baraat wedding website" : "Wedding website unlock")}+" · ${priceLabel}",order_id:order.order_id,theme:{color:"#c2535f"},handler:async function(result){
        try{
          if(${baraat ? "true" : "false"}){
            paid=true;removeWatermark();badge.textContent="Payment received";badge.parentNode.classList.add("ok");renderExpiry();document.getElementById("unlock").hidden=true;document.getElementById("editLink").hidden=true;var nt=document.getElementById("notice");if(nt)nt.hidden=true;
            celebrate();
            await publishAfterPayment({order_id:result.razorpay_order_id,payment_id:result.razorpay_payment_id,signature:result.razorpay_signature});
            return;
          }
          var verifiedResponse=await fetch("/api/razorpay/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({order_id:result.razorpay_order_id,payment_id:result.razorpay_payment_id,signature:result.razorpay_signature,draft_token:token})});
          var verified=await verifiedResponse.json().catch(function(){return {}});
          if(!verifiedResponse.ok||!verified.ok)throw new Error(verified.error||"Payment verification failed.");
          paid=true;removeWatermark();badge.textContent="Payment verified";badge.parentNode.classList.add("ok");renderExpiry();document.getElementById("unlock").hidden=true;document.getElementById("editLink").hidden=true;
          celebrate();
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
    document.getElementById("unlockLabel").textContent="Finish publishing";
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
      const signature = request.headers.get("x-razorpay-signature");
      const formResult = await handleFormWebhook(env, raw, signature);
      if (formResult.handled) {
        log("info", "webhook.form_paid", {});
        return json(formResult);
      }
      const baraatResult = await baraatWebhook(env, raw);
      if (baraatResult) return json(baraatResult);
      return json(await previewWebhook(env, raw, signature));
    }
    const b = await readJson(request, 1e6);
    return json(action === "order" ? await createFormOrder(env, b) : await verifyFormPayment(env, b));
  } catch (e) {
    return json({ error: String((e && e.message) || "Payment error") }, (e && e.status) || 500);
  }
}

// Razorpay webhook for preview checkouts (same endpoint and secret as the form
// webhook; also reachable at /api/razorpay/webhook). A 5xx makes Razorpay retry.
async function previewWebhook(env, raw, signature) {
  if (!rzpWebhookSignatureOk(env, raw, signature)) {
    const e = new Error("Invalid webhook signature.");
    e.status = 400;
    throw e;
  }
  let evt = {};
  try { evt = JSON.parse(raw); } catch { return { ok: true, handled: false }; }
  if (!sbEnabled(env)) return { ok: true, handled: false };
  try {
    const out = await handlePreviewPaymentWebhook(env, evt);
    log(out.missing_draft ? "error" : "info", "webhook.preview", { event: evt.event, ...out });
    return out;
  } catch (e) {
    const transient = (e && e.status) === 503;
    log("error", "webhook.preview_failed", { event: evt.event, message: String(e && e.message || e), transient });
    // conflicts (e.g. a second payment for an already-paid preview) need a human
    // and must not be retried forever; only database outages are retried
    if (transient) throw e;
    return { ok: true, handled: false, needs_review: true };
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
    // a double click or a retry while a checkout is still open reuses that
    // order instead of creating a second one (avoids two charges for one site)
    if (draft && draft.payment_order_id && paymentWindowOpen(draft)) {
      return json({ order_id: draft.payment_order_id, key_id: env.RZP_KEY_ID, amount: price, currency: "INR", reused: true });
    }
    const order = await rzpCreateOrder(env, amt, "weds-" + Date.now(), draft ? { draft_id: draft.id } : {});
    if (draft) await createPaymentOrder(env, draft, order.id);
    log("info", "razorpay.order_created", { order_id: order.id, preview: !!draft });
    return json({
      order_id: order.id,
      key_id: env.RZP_KEY_ID,
      amount: order.amount,
      currency: order.currency || "INR",
    });
  } catch (e) {
    const status = String(e && e.message || "").includes("Supabase") ? 503 : 502;
    log("error", "razorpay.order_failed", { message: String(e && e.message || e) });
    return json({ error: String(e && e.message || "Payment provider unavailable — try again in a moment.") }, status);
  }
}

async function apiRazorpayVerify(env, request) {
  const b = await readJson(request, 1e6);
  if (!rzpVerifyPayment(env, b.order_id, b.payment_id, b.signature)) {
    log("warn", "razorpay.bad_signature", { order_id: String(b.order_id || "").slice(0, 40) });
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
      log("info", "razorpay.preview_verified", { order_id: String(b.order_id), payment_id: String(b.payment_id) });
      return json({ ok: true, payment_status: "paid" });
    } catch (error) {
      log("error", "razorpay.preview_verify_failed", { order_id: String(b.order_id), payment_id: String(b.payment_id), message: String(error && error.message || error) });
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
    let img = null;
    try {
      const value = await getDraftPhoto(env, ref.token, ref.slot);
      img = value ? decodeDataUrl(value) : null;
    } catch {
      // JSON-path select unavailable: fall back to the whole draft
      const draft = await getDraft(env, ref.token);
      img = draft && draft.draft_data ? decodeSlot(draft.draft_data, ref.slot) : null;
    }
    if (!img) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    return new Response(img.bytes, { status: 200, headers: { "Content-Type": img.mime, "Cache-Control": "private, max-age=86400, immutable", "X-Robots-Tag": "noindex" } });
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

async function apiPublishPreview(env, request) {
  try {
    const body = await readJson(request, 1e6);
    const { slug } = await publishPreview(env, String(body.draft_token || ""));
    forgetCouple(slug);
    log("info", "preview.published", { slug });
    return json({ ok: true, slug, url: `${originOf(request)}/${encodeURIComponent(slug)}/` }, 200, { "Cache-Control": "no-store" });
  } catch (error) {
    log("error", "preview.publish_failed", { message: String(error && error.message || error), status: error && error.status });
    return json({ error: String(error && error.message || "Could not publish the wedding website.") }, error.status || 500);
  }
}

async function previewShell(env, request, token) {
  try {
    const draft = await getDraftMeta(env, String(token || ""));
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
      pricePaise: websitePricePaise(env),
      templateId: draft.template_id,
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

  // only rows whose slug can collide with this couple's (base, base-2, …), and
  // only the columns used below — not every couple's full site data
  const baseSlug = safeSlugPub(groomName + "-" + brideName);
  const { json: rows } = await sbSelect(env, "couples", {
    select: "id,slug,source,contact,payment_status,demo,created_at",
    filters: { slug: `like.${baseSlug}*` },
    order: "created_at.asc",
  });
  const all = (rows || []).map(rowToCouple);

  let slug = baseSlug;
  let n = 2;
  const existing = all.find((x) => String(x.slug).toLowerCase() === slug && x.source === "public" && x.contact === contact);
  if (!existing) {
    const taken = new Set(all.map((x) => String(x.slug).toLowerCase()));
    while (taken.has(slug)) slug = safeSlugPub(groomName + "-" + brideName) + "-" + n++;
  }

  const alreadyPaid = existing && existing.source === "public" && existing.paymentStatus === "paid";
  const paid = order ? await claimOrderFor(env, order, slug) : false;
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
    forgetCouple(slug);
    return json({ ok: true, slug, url: `${originOf(request)}/${slug}/` });
  } catch (e) {
    log("error", "public_website.failed", { message: String(e && e.message || e) });
    return json({ error: "Could not publish right now." }, 500);
  }
}

function safeSlugPub(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "couple";
}

async function claimOrderFor(env, order, slug) {
  if (!order) return false;
  const owner = order.couple_slug || null;
  if (owner === slug) return true;
  if (owner) {
    const { json: ownerRows } = await sbSelect(env, "couples", { select: "id", eq: { slug: String(owner).toLowerCase() }, limit: 1 });
    if (ownerRows && ownerRows.length) return false;
  }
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

// content hash for ETags (FNV-1a over every character, so any edit — even one
// that keeps the length — changes the ETag). Computed once per rendered page
// and remembered on the memoised render result.
function bodyHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16) + "-" + s.length.toString(36);
}
function etagOf(rendered, kind, body) {
  rendered.etags = rendered.etags || {};
  return rendered.etags[kind] || (rendered.etags[kind] = '"' + bodyHash(body) + '"');
}

// ---------------------------------------------------------------------------
// browser caching for static assets
// ---------------------------------------------------------------------------
// The ASSETS binding answers every file with "max-age=0, must-revalidate", so
// browsers re-check every image, video, font and script on each visit. HTML
// keeps that (edits show up at once); everything else may be cached.
// Per-couple bundles (<slug>-page.mjs / -main.mjs) change when a couple edits
// their site, so they are left alone; other /mirror/ files and fonts never change.
const IMMUTABLE_RE = /^\/mirror\/|\.(?:woff2?|otf|ttf)$/i;
const SHARED_RE = /^\/(?:templates|landing)\//;
function withAssetCaching(res, path) {
  if (res.status !== 200 && res.status !== 206) return res;
  const type = res.headers.get("Content-Type") || "";
  if (type.includes("text/html") || BUNDLE_RE.test(path)) return res;
  let policy;
  if (IMMUTABLE_RE.test(path)) policy = "public, max-age=31536000, immutable";
  else if (SHARED_RE.test(path)) policy = "public, max-age=86400, stale-while-revalidate=604800";
  else policy = "public, max-age=3600, stale-while-revalidate=86400";
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", policy);
  return out;
}

const SCALED_IMG_RE = /^\/mirror\/framerusercontent\.com\/images\/([A-Za-z0-9._-]+\.(?:webp|png|jpe?g))$/i;
async function scaledImageVariant(env, request, url) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const m = SCALED_IMG_RE.exec(url.pathname);
  const n = url.searchParams.get("scale-down-to");
  if (!m || !n || !/^\d{2,4}$/.test(n)) return null;
  if (!/image\/webp/.test(request.headers.get("Accept") || "")) return null;
  const res = await env.ASSETS.fetch(new URL(`/mirror/framerusercontent.com/images/_sd/${n}/${m[1]}.webp`, url.origin), { method: request.method });
  if (res.status !== 200) return null;
  const out = new Response(res.body, res);
  out.headers.set("Content-Type", "image/webp");
  out.headers.set("Cache-Control", "public, max-age=31536000, immutable");
  out.headers.set("Vary", "Accept");
  return out;
}

// ---------------------------------------------------------------------------
// router
// ---------------------------------------------------------------------------
// Baraat template — its own Supabase project (worker/lib/baraat.mjs).
// Form -> /api/baraat/init + photo + generate -> /preview/baraat/<token>
// (watermarked, 24 hours) -> Razorpay -> live at /<groom>-<bride>/.
// ---------------------------------------------------------------------------
const BARAAT_HOME = "/templates/baraat/";
const RESERVED_SLUGS = ["create", "templates", "tpl", "couples", "admin", "engine", "api", "preview", "mirror", "landing", "assets"];
const PUBLIC_ORIGIN = "https://sita.ramweddings.workers.dev";
let baraatTpl = null;
async function baraatTemplateHtml(env, origin) {
  if (baraatTpl && baraatTpl.until > Date.now()) return baraatTpl.html;
  const res = await env.ASSETS.fetch(new Request(new URL(BARAAT_HOME, origin)));
  if (!res.ok) throw new Error(`Baraat template unavailable (${res.status})`);
  const tpl = await res.text();
  baraatTpl = { html: tpl, until: Date.now() + 10 * 60 * 1000 };
  return tpl;
}

const priceLabelOf = (paise) => "₹" + (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

function baraatError(e) {
  const status = Number.isInteger(e && e.status) && e.status >= 400 && e.status <= 599 ? e.status : 500;
  if (status >= 500) log("error", "baraat.error", { message: String(e && e.message || e), status });
  const body = { error: status === 500 ? "Something went wrong — please try again." : String(e.message) };
  if (e && e.fallback) body.fallback = true;
  if (e && e.missing) body.missing = e.missing;
  return json(body, status, { "Cache-Control": "no-store" });
}

// a Baraat slug must not shadow a static page, a Ram Mandir couple or a route
async function slugTaken(env, origin, slug) {
  if (RESERVED_SLUGS.includes(slug)) return true;
  const file = await env.ASSETS.fetch(new Request(new URL(`/${slug}/`, origin)));
  if (file.status !== 404) return true;
  if (sbEnabled(env)) {
    try { if (await getCoupleBySlug(env, slug)) return true; } catch { return true; }
  }
  return false;
}

const BARAAT_SITE_TTL_MS = 60 * 1000;
const baraatSiteCache = new Map();
const baraatRendered = new WeakMap(); // site row -> rendered page (lives as long as the cached row)
async function baraatSiteBySlug(env, slug) {
  const now = Date.now();
  const hit = baraatSiteCache.get(slug);
  if (hit && hit.until > now) return hit.site;
  const site = await baraat.getSite(env, slug);
  baraatSiteCache.set(slug, { site, until: now + (site ? BARAAT_SITE_TTL_MS : MISSING_TTL_MS) });
  if (baraatSiteCache.size > 500) baraatSiteCache.delete(baraatSiteCache.keys().next().value);
  return site;
}

function renderBaraatSite(tpl, site, origin) {
  const photos = baraat.sitePhotoUrls(site.photos);
  const media = site.hero_video_url ? {
    hero: site.hero_video_url,
    hero720: site.hero_video_720_url || site.hero_video_url,
    poster: site.hero_poster_url || photos.groom[0],
    og: site.hero_poster_url || photos.groom[0],
  } : null;
  return renderBaraatPage(tpl, baraat.renderConfig(site.details, photos, {
    media,
    pageUrl: `${origin}/${site.slug}/`,
    homeHref: `/${site.slug}/`,
    strict: false,
    onWarning: (m) => log("warn", "baraat.render_warning", { slug: site.slug, message: m }),
  }));
}

function baraatGonePage(title, message) {
  return html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title}</title><main style="font:16px system-ui;max-width:560px;margin:12vh auto;padding:24px;text-align:center"><h1>${title}</h1><p>${message}</p><a href="${BARAAT_HOME}">Back to the Baraat template</a></main>`, 410, { "Cache-Control": "no-store" });
}

async function baraatPreviewShell(env, request, token) {
  const gone = () => baraatGonePage("This preview has expired", "Unpaid previews are removed after 24 hours. Fill the form again to make a new one.");
  if (!baraat.baraatEnabled(env)) return gone();
  try {
    const draft = await baraat.getDraft(env, token);
    if (!draft || draft.status === "draft") return gone();
    if (draft.status === "published" && draft.site_slug) {
      return new Response(null, { status: 302, headers: { Location: `/${encodeURIComponent(draft.site_slug)}/`, "Cache-Control": "no-store" } });
    }
    if (draft.status === "unpaid" && baraat.isExpired(draft)) {
      if (!baraat.paymentWindowOpen(draft)) {
        try { await baraat.purgeDraft(env, draft); } catch { /* the cron retries */ }
      }
      return gone();
    }
    return html(renderPreviewShell({
      token,
      expiresAt: draft.expires_at,
      paid: draft.status === "paid",
      pricePaise: formPricePaise(env),
      kind: "baraat",
      notice: draft.details && draft.details.media && draft.details.media.hero ? "" : sampleVideoNotice(),
    }), 200, { "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" });
  } catch (e) {
    log("error", "baraat.preview_failed", { message: String(e && e.message || e) });
    return text("Could not load this preview right now. Please refresh in a moment.", 503, { "Cache-Control": "no-store" });
  }
}

async function apiBaraatSite(env, request, token) {
  try {
    const draft = await baraat.getDraft(env, token);
    if (!draft) return text("Preview expired.", 410);
    if (draft.status === "published" && draft.site_slug) {
      return new Response(null, { status: 302, headers: { Location: `/${encodeURIComponent(draft.site_slug)}/`, "Cache-Control": "no-store" } });
    }
    if (!["draft", "unpaid", "paid"].includes(draft.status)) return text("Preview unavailable.", 410);
    if (draft.status !== "paid" && baraat.isExpired(draft) && !baraat.paymentWindowOpen(draft)) return text("Preview expired.", 410);
    const origin = originOf(request);
    const draftPhotos = baraat.draftPhotoUrls(draft, origin, token);
    let out = renderBaraatPage(await baraatTemplateHtml(env, origin), baraat.renderConfig(
      draft.details,
      draftPhotos,
      { media: baraat.draftMedia(draft.details, draftPhotos), pageUrl: `${origin}${BARAAT_HOME}`, homeHref: "#", strict: false, onWarning: (m) => log("warn", "baraat.render_warning", { message: m }) },
    ));
    out = out.replace(/<head[^>]*>/i, (h) => h + '<meta name="robots" content="noindex,nofollow,noarchive">');
    if (draft.status !== "paid") out = addPreviewWatermark(out, priceLabelOf(formPricePaise(env)));
    return html(out, 200, { "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" });
  } catch (e) {
    log("error", "baraat.render_failed", { message: String(e && e.message || e) });
    return text("Could not render this preview right now.", (e && e.status) === 503 ? 503 : 500, { "Cache-Control": "no-store" });
  }
}

async function apiBaraatPhoto(env, token, slot) {
  const none = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!baraat.isToken(token) || !baraat.PHOTO_SLOTS.includes(slot)) return none();
  try {
    const draft = await baraat.getDraft(env, token);
    if (!draft || !(draft.photos || {})[slot] || !["draft", "unpaid", "paid"].includes(draft.status)) return none();
    const res = await baraat.getObject(env, "baraat-drafts", `${draft.id}/${slot}`);
    if (!res) return none();
    return new Response(res.body, { status: 200, headers: {
      "Content-Type": res.headers.get("Content-Type") || "image/jpeg",
      "Cache-Control": "private, max-age=86400, immutable",
      "X-Robots-Tag": "noindex",
    } });
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

async function apiBaraat(env, request, url, sub, rest) {
  const origin = originOf(request);
  try {
    if (request.method === "GET" && sub === "site") return await apiBaraatSite(env, request, url.searchParams.get("token") || "");
    if (request.method === "GET" && sub === "photo") return await apiBaraatPhoto(env, rest[2] || "", rest[3] || "");
    if (request.method !== "POST") return json({ error: "no such api route" }, 404);
    if (!baraat.baraatEnabled(env)) return json({ error: "Baraat storage is not configured yet.", fallback: true }, 503, { "Cache-Control": "no-store" });
    if (sub === "init") {
      const out = await baraat.initDraft(env, await readJson(request, 2e5));
      return json(out, 200, { "Cache-Control": "no-store" });
    }
    if (sub === "photo") {
      const len = Number(request.headers.get("Content-Length") || 0);
      if (len > baraat.MAX_PHOTO_BYTES) return json({ error: "Each photo must be under 5 MB." }, 413);
      const bytes = await request.arrayBuffer();
      const out = await baraat.uploadPhoto(env, url.searchParams.get("token") || "", url.searchParams.get("slot") || "", bytes);
      return json({ ok: true, ...out }, 200, { "Cache-Control": "no-store" });
    }
    const body = await readJson(request, 1e5);
    const token = String(body.token || "");
    if (sub === "generate") {
      const out = await baraat.generatePreview(env, token, body.slots);
      log("info", "baraat.preview_created", {});
      return json({ ok: true, preview_url: `${origin}/preview/baraat/${token}`, expires_at: out.expires_at }, 200, { "Cache-Control": "no-store" });
    }
    if (sub === "order") {
      if (!rzpAuthOk(env)) return json({ error: "Payments are not configured yet." }, 503);
      const out = await baraat.createOrder(env, token);
      log("info", "baraat.order_created", { order_id: out.order_id, reused: !!out.reused });
      return json(out, 200, { "Cache-Control": "no-store" });
    }
    if (sub === "verify") {
      const { slug } = await baraat.verifyAndPublish(env, body, (s) => slugTaken(env, origin, s));
      baraatSiteCache.delete(slug);
      log("info", "baraat.published", { slug });
      return json({ ok: true, slug, url: `${origin}/${encodeURIComponent(slug)}/` }, 200, { "Cache-Control": "no-store" });
    }
    return json({ error: "no such api route" }, 404);
  } catch (e) {
    return baraatError(e);
  }
}

// Razorpay webhook part for Baraat orders (signature already verified).
// Returns null when the event is not a Baraat order.
async function baraatWebhook(env, raw) {
  let evt = {};
  try { evt = JSON.parse(raw); } catch { return null; }
  try {
    const out = await baraat.handleBaraatWebhook(env, evt, (s) => slugTaken(env, PUBLIC_ORIGIN, s));
    if (!out.handled) return null;
    if (out.slug) baraatSiteCache.delete(out.slug);
    log(out.missing_draft ? "error" : "info", "webhook.baraat", { event: evt.event, ...out });
    return { ok: true, ...out };
  } catch (e) {
    const transient = (e && e.status) === 503;
    log("error", "webhook.baraat_failed", { event: evt.event, message: String(e && e.message || e), transient });
    if (transient) throw e;
    return { ok: true, handled: false, needs_review: true };
  }
}

// ---------------------------------------------------------------------------
// /admin — main admin dashboard (worker/lib/admin.mjs, admin-page.mjs).
// Password: Cloudflare secret ADMIN_PASSWORD, checked only on the server.
// ---------------------------------------------------------------------------
const ADMIN_HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow, noarchive", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" };

async function apiAdmin(env, request, url, rest) {
  const sub = rest[1] || "";
  // admin POSTs only from this site's own pages
  const origin = request.headers.get("Origin");
  if (request.method === "POST" && origin && origin !== url.origin) return json({ error: "Forbidden." }, 403, ADMIN_HEADERS);

  if (sub === "login" && request.method === "POST") {
    // 8 tries per 10 minutes per address, on top of the edge-wide limit
    if (!localLimit("admin-login:" + clientIp(request), 8, 10 * 60 * 1000) || await rateLimited(env, request, "admin-login")) {
      log("warn", "admin.login_limited", { ip: clientIp(request) });
      return tooMany();
    }
    if (!admin.adminConfigured(env)) return json({ error: "The admin password is not set on the server yet." }, 503, ADMIN_HEADERS);
    const body = await readJson(request, 2e3).catch(() => ({}));
    if (!admin.passwordOk(env, body.password)) {
      log("warn", "admin.login_failed", { ip: clientIp(request) });
      await new Promise((r) => setTimeout(r, 600));
      return json({ error: "Wrong password." }, 401, ADMIN_HEADERS);
    }
    log("info", "admin.login", { ip: clientIp(request) });
    return json({ ok: true }, 200, { ...ADMIN_HEADERS, "Set-Cookie": admin.sessionCookie(admin.makeSession(env), admin.SESSION_MS / 1000) });
  }
  if (sub === "logout" && request.method === "POST") {
    return json({ ok: true }, 200, { ...ADMIN_HEADERS, "Set-Cookie": admin.sessionCookie("", 0) });
  }
  if (!admin.sessionOk(env, request)) return json({ error: "Please log in." }, 401, ADMIN_HEADERS);

  try {
    if (sub === "data" && request.method === "GET") return json(await admin.adminData(env), 200, ADMIN_HEADERS);

    // previews of unpaid drafts, opened by id (the customer's link token is never stored)
    if (sub === "preview" && request.method === "GET") {
      const [kind, id] = [rest[2], rest[3]];
      if (kind === "ram-mandir") {
        const draft = await admin.ramMandirDraft(env, id);
        if (!draft || !draft.draft_data) return text("This preview has been deleted.", 404, ADMIN_HEADERS);
        return html(await renderDraftPage(env, request, draft, null), 200, ADMIN_HEADERS);
      }
      if (kind === "baraat") {
        const draft = await baraat.getDraftById(env, id);
        if (!draft) return text("This preview has been deleted.", 404, ADMIN_HEADERS);
        const p = draft.photos || {};
        const photo = (s) => `${url.origin}/api/admin/baraat-photo/${draft.id}/${s}?v=${encodeURIComponent(p[s])}`;
        const pick = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}-${i + 1}`).filter((s) => p[s]).map(photo);
        const photos = { groom: pick("groom", 2), bride: pick("bride", 2), frames: pick("frames", 10) };
        if (!photos.groom.length || !photos.bride.length) return text("This draft has no groom/bride photos yet (the form was not finished).", 404, ADMIN_HEADERS);
        const out = renderBaraatPage(await baraatTemplateHtml(env, url.origin), baraat.renderConfig(draft.details, photos, { media: baraat.draftMedia(draft.details, photos), pageUrl: `${url.origin}${BARAAT_HOME}`, homeHref: "#", strict: false, onWarning: (m) => log("warn", "baraat.render_warning", { message: m }) }));
        return html(out.replace(/<head[^>]*>/i, (h) => h + '<meta name="robots" content="noindex,nofollow,noarchive">'), 200, ADMIN_HEADERS);
      }
    }
    if (sub === "baraat-photo" && request.method === "GET") {
      const [id, slot] = [rest[2], rest[3]];
      if (!/^[0-9a-f-]{36}$/i.test(id || "") || !baraat.PHOTO_SLOTS.includes(slot)) return text("Not found", 404, ADMIN_HEADERS);
      const res = await baraat.getObject(env, "baraat-drafts", `${id}/${slot}`);
      if (!res) return new Response(null, { status: 404, headers: ADMIN_HEADERS });
      return new Response(res.body, { status: 200, headers: { "Content-Type": res.headers.get("Content-Type") || "image/jpeg", "Cache-Control": "private, max-age=3600" } });
    }

    // the couple's own hero video (made in Flow) for a paid Baraat site
    if (sub === "baraat-media" && request.method === "POST") {
      if (rest[2] === "clear") {
        const body = await readJson(request, 2e3);
        const out = await baraat.clearMedia(env, { slug: body.slug || "", draftId: body.draftId || "" });
        if (out.slug) baraatSiteCache.delete(out.slug);
        log("info", "admin.video_cleared", out);
        return json({ ok: true, ...out }, 200, ADMIN_HEADERS);
      }
      const len = Number(request.headers.get("Content-Length") || 0);
      if (len > baraat.MAX_VIDEO_BYTES) return json({ error: "The video must be under 50 MB." }, 413, ADMIN_HEADERS);
      const ref = { slug: url.searchParams.get("slug") || "", draftId: url.searchParams.get("draft") || "" };
      const out = await baraat.setMedia(env, ref, url.searchParams.get("kind") || "", await request.arrayBuffer());
      if (out.slug) baraatSiteCache.delete(out.slug);
      log("info", "admin.video_uploaded", { slug: out.slug, draft: out.draftId, kind: out.kind });
      return json({ ok: true, ...out }, 200, ADMIN_HEADERS);
    }
    // ---- edits ----
    if (sub === "baraat" && request.method === "POST") {
      const action = rest[2] || "";
      if (action === "photo") {
        const ref = { slug: url.searchParams.get("slug") || "", draftId: url.searchParams.get("draft") || "" };
        const out = await baraat.adminSetPhoto(env, ref, url.searchParams.get("slot") || "", await request.arrayBuffer());
        if (out.slug) baraatSiteCache.delete(out.slug);
        log("info", "admin.photo_replaced", { slug: out.slug, draft: out.draftId, slot: out.slot });
        return json({ ok: true, ...out }, 200, ADMIN_HEADERS);
      }
      const body = await readJson(request, 2e4);
      const ref = { slug: body.slug || "", draftId: body.draftId || "" };
      let out;
      if (action === "details") out = await baraat.updateDetails(env, ref, body.details || {});
      else if (action === "photo-remove") out = await baraat.adminRemovePhoto(env, ref, String(body.slot || ""));
      else if (action === "active") out = await baraat.setSiteActive(env, String(body.slug || ""), body.active);
      else return json({ error: "no such api route" }, 404, ADMIN_HEADERS);
      if (out.slug) baraatSiteCache.delete(out.slug);
      log("info", "admin.baraat_" + action, { slug: out.slug, draft: out.draftId });
      return json({ ok: true, ...out }, 200, ADMIN_HEADERS);
    }
    if (sub === "ram-mandir" && rest[2] === "update" && request.method === "POST") {
      const body = await readJson(request, 2e4);
      const out = await admin.ramMandirUpdate(env, String(body.kind || ""), String(body.id || ""), body.fields);
      if (out.slug) forgetCouple(out.slug);
      log("info", "admin.ram_mandir_update", { kind: out.kind, slug: out.slug });
      return json({ ok: true, ...out }, 200, ADMIN_HEADERS);
    }
    return json({ error: "no such api route" }, 404, ADMIN_HEADERS);
  } catch (e) {
    const status = Number.isInteger(e && e.status) && e.status >= 400 && e.status <= 599 ? e.status : 500;
    log("error", "admin.error", { sub, message: String(e && e.message || e), status });
    return json({ error: status === 500 ? "Something went wrong: " + String(e && e.message || e) : String(e.message) }, status, ADMIN_HEADERS);
  }
}

// ---------------------------------------------------------------------------
// GET /api/health — liveness for uptime monitors / deploy checks.
// GET /api/health?deep=1 also checks that Supabase answers (rate limited).
// Reports only whether things are configured, never their values.
async function apiHealth(env, request, deep) {
  const body = {
    ok: true,
    service: "sitaram-weddings",
    time: new Date().toISOString(),
    config: {
      supabase: sbEnabled(env),
      razorpay: rzpAuthOk(env),
      razorpay_webhook: !!env.RZP_WEBHOOK_SECRET,
      baraat_supabase: baraat.baraatEnabled(env),
      rate_limit_binding: !!(env.RL_WRITE && typeof env.RL_WRITE.limit === "function"),
    },
  };
  if (deep) {
    if (await rateLimited(env, request, "health-deep")) return tooMany();
    try {
      body.supabase = sbEnabled(env) ? await sbPing(env) : { ok: false, status: 0, ms: 0 };
    } catch (e) {
      body.supabase = { ok: false, error: String(e && e.message || e) };
    }
    if (baraat.baraatEnabled(env)) {
      try { body.baraat_supabase = await baraat.baraatPing(env); } catch (e) { body.baraat_supabase = { ok: false, error: String(e && e.message || e) }; }
    }
    body.ok = !!body.supabase.ok;
  }
  return json(body, body.ok ? 200 : 503);
}

// POST endpoints and their rate-limit buckets
function postBucket(route, sub) {
  if (route === "create-preview") return "create-preview";
  if (route === "razorpay" && sub === "order") return "razorpay-order";
  if (route === "razorpay" && sub === "verify") return "razorpay-verify";
  if (route === "publish-preview") return "publish-preview";
  if (route === "public-website") return "public-website";
  if (route === "form-payment" && sub === "order") return "form-order";
  if (route === "form-payment" && sub === "verify") return "form-verify";
  if (route === "baraat" && ["init", "generate", "order", "verify"].includes(sub)) return "baraat-" + sub;
  if (route === "baraat" && sub === "photo") return "baraat-photo";
  return null; // webhooks come from Razorpay and are signature-checked instead
}

async function handleApi(request, env, url, p) {
  const rest = p.slice("/api/".length).split("/").filter(Boolean);
  const route = rest[0] || "";
  if (route === "health" && (request.method === "GET" || request.method === "HEAD")) {
    return apiHealth(env, request, url.searchParams.get("deep") === "1");
  }
  if (request.method === "POST") {
    const bucket = postBucket(route, rest[1]);
    if (bucket && await rateLimited(env, request, bucket)) {
      log("warn", "rate_limited", { bucket, ip: clientIp(request) });
      return tooMany();
    }
    const len = Number(request.headers.get("Content-Length") || 0);
    // admin video uploads go up to 50 MB; everything else is small
    if (len > (route === "admin" ? 52e6 : 9e6)) return json({ error: "Request is too large." }, 413);
  }
  try {
    if (route === "form-payment" && request.method === "POST" && ["order", "verify", "webhook"].includes(rest[1])) return await apiFormPayment(env, request, rest[1]);
    if (route === "razorpay" && rest[1] === "webhook" && request.method === "POST") return await apiFormPayment(env, request, "webhook");
    if (route === "razorpay" && rest[1] === "order" && request.method === "POST") return await apiRazorpayOrder(env, request);
    if (route === "razorpay" && rest[1] === "verify" && request.method === "POST") return await apiRazorpayVerify(env, request);
    if (route === "create-preview" && request.method === "POST") return await apiCreatePreview(env, request);
    if (route === "draft-image" && request.method === "GET") return await apiDraftImage(env, rest);
    if (route === "draft-site" && request.method === "GET") return await apiDraftSite(env, request, url.searchParams.get("token") || "");
    if (route === "publish-preview" && request.method === "POST") return await apiPublishPreview(env, request);
    if (route === "public-website" && request.method === "POST") return await apiPublicWebsite(env, request);
    if (route === "baraat") return await apiBaraat(env, request, url, rest[1] || "", rest);
    if (route === "admin") return await apiAdmin(env, request, url, rest);
    return json({ error: "no such api route" }, 404);
  } catch (e) {
    log("error", "api.unhandled", { route, message: String(e && e.message || e) });
    return json({ error: "Something went wrong — please try again." }, 500);
  }
}

// Baseline security headers on every response (no CSP: the Framer runtime
// and Razorpay checkout need inline scripts and third-party frames).
function withSecurityHeaders(res) {
  if (!res || res.status === 101) return res;
  const out = new Response(res.body, res);
  const h = out.headers;
  if (!h.has("X-Content-Type-Options")) h.set("X-Content-Type-Options", "nosniff");
  if (!h.has("Referrer-Policy")) h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (!h.has("Strict-Transport-Security")) h.set("Strict-Transport-Security", "max-age=31536000");
  if (!h.has("Permissions-Policy")) h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), interest-cohort=()");
  return out;
}

export default {
  // cron (wrangler.jsonc "triggers"): erase unpaid Baraat previews after 24 hours
  async scheduled(event, env, ctx) {
    ctx.waitUntil(baraat.purgeExpired(env).then(
      (out) => log("info", "cron.baraat_purge", out),
      (e) => log("error", "cron.baraat_purge_failed", { message: String(e && e.message || e) }),
    ));
  },
  async fetch(request, env, ctx) {
    try {
      return withSecurityHeaders(await route(request, env, ctx));
    } catch (e) {
      log("error", "unhandled", { path: new URL(request.url).pathname, message: String(e && e.message || e) });
      return withSecurityHeaders(text("Something went wrong. Please refresh in a moment.", 503, { "Cache-Control": "no-store", "Retry-After": "5" }));
    }
  },
};

async function route(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;

    // API — always handled by the worker (no external origin anymore)
    if (p === "/api" || p.startsWith("/api/")) return handleApi(request, env, url, p);

    if (p === "/admin" || p === "/admin/") return html(renderAdminPage(), 200, ADMIN_HEADERS);

    const baraatPreview = BARAAT_PREVIEW_PATH.exec(p);
    if (baraatPreview) return baraatPreviewShell(env, request, baraatPreview[1].toLowerCase());

    const previewMatch = PREVIEW_PATH.exec(p);
    if (previewMatch) return previewShell(env, request, previewMatch[1]);

    // /engine/ holds raw template sources read via the ASSETS binding — not public
    if (p === "/engine" || p.startsWith("/engine/")) return new Response("Not found", { status: 404 });

    // the old template gallery is replaced by the homepage's templates section
    // (the template demos under /templates/<id>/ are unaffected)
    if (p === "/templates" || p === "/templates/" || p === "/templates/index.html") {
      return new Response(null, { status: 301, headers: { Location: "/#templates", "Cache-Control": "public, max-age=3600" } });
    }

    // Search-engine ownership files (google<hash>.html) must answer 200 at the
    // exact .html URL; the ASSETS binding would 307-redirect to the bare path.
    if (/^\/google[0-9a-f]+\.html$/.test(p)) {
      const file = await env.ASSETS.fetch(new URL(p.slice(0, -5), url.origin));
      if (file.ok) return new Response(await file.text(), { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
    }

    // Framer srcsets ask for "<image>?scale-down-to=N"; static hosting ignores the
    // query, so phones were downloading the full-size original. Serve the
    // pre-resized WebP copy made by _tools/make_image_variants.py when there is one.
    const variant = await scaledImageVariant(env, request, url);
    if (variant) return variant;

    // static assets first — mirrors local server behaviour (static wins)
    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404) return withAssetCaching(asset, p);

    // dynamic per-couple bundles
    const bm = BUNDLE_RE.exec(p);
    if (bm) {
      const slug = bm[1];
      const kind = bm[2];
      try {
        const couple = await getCoupleBySlug(env, slug);
        if (!couple || !couple.active) return text("Not found", 404);
        const rendered = await renderCouplePage(env, request, couple);
        const { bundles } = rendered;
        if (!bundles) return text("Not found", 404);
        const body = kind === "page" ? bundles.page : bundles.main;
        const etag = etagOf(rendered, kind, body);
        if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "no-cache" } });
        return js(body, 200, { ETag: etag, "Cache-Control": "no-cache" });
      } catch (e) {
        log("error", "bundle.render_failed", { path: p, message: String(e && e.message || e) });
        return text("Could not load this page right now.", 503, { "Cache-Control": "no-store" });
      }
    }

    // dynamic couple pages (single-segment slug with no static file)
    const sm = SLUG_RE.exec(p);
    if (sm && !p.startsWith("/mirror/")) {
      const slug = sm[1].toLowerCase();
      if (!["create", "templates", "tpl", "couples", "admin", "engine"].includes(slug)) {
        try {
          const couple = await getCoupleBySlug(env, slug);
          if (couple && couple.active) {
            if (couple.template !== "ram-mandir") couple.template = "ram-mandir";
            const rendered = await renderCouplePage(env, request, couple);
            const out = rendered.html;
            // revalidate instead of re-downloading on repeat visits; "no-cache"
            // means the browser always checks, so edits still show immediately
            const etag = etagOf(rendered, "html", out);
            if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "no-cache" } });
            return html(out, 200, { ETag: etag, "Cache-Control": "no-cache" });
          }
        } catch (e) {
          log("error", "couple.render_failed", { slug, message: String(e && e.message || e) });
          return text("Could not render this page right now. Please refresh in a moment.", 503, { "Cache-Control": "no-store", "Retry-After": "5" });
        }
        // paid Baraat websites (their own Supabase project)
        try {
          const site = await baraatSiteBySlug(env, slug);
          if (site) {
            let out = baraatRendered.get(site);
            if (!out) { out = renderBaraatSite(await baraatTemplateHtml(env, url.origin), site, url.origin); baraatRendered.set(site, out); }
            const etag = '"b-' + bodyHash(out) + '"';
            if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "no-cache" } });
            return html(out, 200, { ETag: etag, "Cache-Control": "no-cache" });
          }
        } catch (e) {
          log("error", "baraat.site_failed", { slug, message: String(e && e.message || e) });
          return text("Could not render this page right now. Please refresh in a moment.", 503, { "Cache-Control": "no-store", "Retry-After": "5" });
        }
      }
    }

    return new Response("Not found", { status: 404 });
}
