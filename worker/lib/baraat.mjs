/**
 * Baraat template: drafts, previews, payments and published sites, stored in
 * the Baraat template's OWN Supabase project (not the Ram Mandir one).
 *
 *   BARAAT_SUPABASE_URL                https://<ref>.supabase.co
 *   BARAAT_SUPABASE_SERVICE_ROLE_KEY   service_role secret (wrangler secret)
 *
 * Schema: supabase/baraat/001_baraat_schema.sql
 *
 * Flow
 *   init      details -> baraat_leads (kept for outreach) + baraat_drafts
 *   photo     each photo -> private bucket "baraat-drafts" at <draft id>/<slot>
 *   generate  draft becomes "unpaid", private preview link valid for 24 hours
 *   order / verify / webhook   Razorpay, notes.product = "baraat-website"
 *   publish   photos copied to public bucket "baraat-sites", row in baraat_sites
 *   purge     (cron) unpaid drafts past 24 hours: photos + draft deleted,
 *             the lead (names + WhatsApp number) is kept and marked "expired"
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import { rzp, ensureCaptured, formPricePaise } from "../../lib/form-payment.mjs";

export const BARAAT_TTL_MS = 24 * 60 * 60 * 1000;
export const PAYMENT_WINDOW_MS = 20 * 60 * 1000;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PRODUCT = "baraat-website";
export const PHOTO_SLOTS = [
  "groom-1", "groom-2", "bride-1", "bride-2",
  ...Array.from({ length: 10 }, (_, i) => `frames-${i + 1}`),
];
export const REQUIRED_SLOTS = ["groom-1", "bride-1"];
const DRAFT_BUCKET = "baraat-drafts";
const SITE_BUCKET = "baraat-sites";
const TOKEN_RE = /^[a-f0-9]{64}$/;
const READ_TIMEOUT_MS = 8000;
const WRITE_TIMEOUT_MS = 20000;

// ---------------------------------------------------------------------------
// errors + config
// ---------------------------------------------------------------------------
export class BaraatError extends Error {
  constructor(message, status = 400, extra = {}) { super(message); this.status = status; Object.assign(this, extra); }
}

export function baraatEnabled(env) {
  return !!(env.BARAAT_SUPABASE_URL && env.BARAAT_SUPABASE_SERVICE_ROLE_KEY);
}

function cfg(env) {
  if (!baraatEnabled(env)) throw new BaraatError("Baraat storage is not configured yet.", 503, { fallback: true });
  return { url: String(env.BARAAT_SUPABASE_URL).replace(/\/+$/, ""), key: env.BARAAT_SUPABASE_SERVICE_ROLE_KEY };
}

async function call(env, pathname, { method = "GET", json, body, headers = {}, raw = false } = {}) {
  const c = cfg(env);
  const isRead = method === "GET" || method === "HEAD";
  const h = { apikey: c.key, Authorization: "Bearer " + c.key, ...headers };
  if (json !== undefined) h["Content-Type"] = "application/json";
  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(c.url + pathname, {
        method, headers: h,
        body: json !== undefined ? JSON.stringify(json) : body,
        signal: AbortSignal.timeout(isRead ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS),
      });
      if (isRead && attempt === 0 && [502, 503, 504].includes(res.status)) { await res.body?.cancel(); continue; }
      break;
    } catch (e) {
      if (isRead && attempt === 0) continue;
      throw new BaraatError(e && e.name === "TimeoutError" ? "Storage timed out — please try again." : "Storage is unreachable — please try again.", 503);
    }
  }
  if (raw) return res;
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 300) }; }
  if (res.ok) return data;
  const err = new BaraatError((data && (data.message || data.error || data.hint)) || `Baraat storage HTTP ${res.status}`, res.status >= 500 ? 503 : 500);
  err.upstream = res.status;
  throw err;
}

const q = (o) => new URLSearchParams(o).toString();
const rows = (env, table, params) => call(env, `/rest/v1/${table}?${q(params)}`);
const insert = (env, table, row) => call(env, `/rest/v1/${table}?select=*`, { method: "POST", json: row, headers: { Prefer: "return=representation" } });
const patch = (env, table, filter, row) => call(env, `/rest/v1/${table}?${q(filter)}&select=*`, { method: "PATCH", json: row, headers: { Prefer: "return=representation" } });
const remove = (env, table, filter) => call(env, `/rest/v1/${table}?${q(filter)}`, { method: "DELETE" });

function objPath(p) { return String(p).split("/").map(encodeURIComponent).join("/"); }
async function putObject(env, bucket, path, bytes, contentType) {
  await call(env, `/storage/v1/object/${bucket}/${objPath(path)}`, {
    method: "PUT", body: bytes, headers: { "Content-Type": contentType, "x-upsert": "true", "Cache-Control": "max-age=31536000" },
  });
}
export async function getObject(env, bucket, path) {
  const res = await call(env, `/storage/v1/object/${bucket}/${objPath(path)}`, { raw: true });
  if (res.status === 404 || res.status === 400) { await res.body?.cancel(); return null; }
  if (!res.ok) { await res.body?.cancel(); throw new BaraatError("Could not load the photo.", 503); }
  return res;
}
async function deleteObjects(env, bucket, paths) {
  if (!paths.length) return;
  await call(env, `/storage/v1/object/${bucket}`, { method: "DELETE", json: { prefixes: paths } });
}
export function publicUrl(env, path) {
  return `${cfg(env).url}/storage/v1/object/public/${SITE_BUCKET}/${objPath(path)}`;
}

// ---------------------------------------------------------------------------
// input
// ---------------------------------------------------------------------------
const clip = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);

export function normalizeDetails(input) {
  const b = input && typeof input === "object" ? input : {};
  const groom = clip(b.groom, 40);
  const bride = clip(b.bride, 40);
  let whatsapp = String(b.whatsapp || "").replace(/\D/g, "");
  if (whatsapp.length === 10) whatsapp = "91" + whatsapp;
  if (whatsapp.length === 11 && whatsapp.startsWith("0")) whatsapp = "91" + whatsapp.slice(1);
  const date = clip(b.date, 10);
  if (!groom || !bride) throw new BaraatError("Enter both the groom's and the bride's name.");
  if (whatsapp.length < 11 || whatsapp.length > 15) throw new BaraatError("Enter a valid WhatsApp number.");
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (!d || d.getUTCDate() !== +m[3] || +m[1] < 2024 || +m[1] > 2100) throw new BaraatError("Choose your wedding date.");
  let venueLink = clip(b.venueLink, 500);
  if (venueLink && !/^https:\/\/[^\s"'<>]+$/i.test(venueLink)) venueLink = "";
  const tags = (Array.isArray(b.tags) ? b.tags : []).map((t) => clip(t, 28)).filter(Boolean).slice(0, 3);
  return {
    groom, bride, whatsapp, date,
    venueName: clip(b.venueName, 120),
    venueAddress: clip(b.venueAddress, 220),
    venueLink,
    about: String(b.about == null ? "" : b.about).trim().slice(0, 600),
    tags,
  };
}

// magic bytes -> content type (only real JPEG / PNG / WebP images are stored)
export function sniffImage(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u.length > 3 && u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return "image/jpeg";
  if (u.length > 8 && u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return "image/png";
  if (u.length > 12 && String.fromCharCode(...u.slice(0, 4)) === "RIFF" && String.fromCharCode(...u.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

const hashToken = (t) => createHash("sha256").update(String(t)).digest("hex");
export const isToken = (t) => TOKEN_RE.test(String(t || ""));

// ---------------------------------------------------------------------------
// leads + drafts
// ---------------------------------------------------------------------------
async function upsertLead(env, d, newDraft) {
  const found = await rows(env, "baraat_leads", { select: "id,status,drafts_count", whatsapp: `eq.${d.whatsapp}`, limit: "1" });
  const lead = found && found[0];
  const base = { groom_name: d.groom, bride_name: d.bride, wedding_date: d.date };
  if (lead) {
    await patch(env, "baraat_leads", { id: `eq.${lead.id}` }, {
      ...base,
      status: lead.status === "paid" ? "paid" : "previewed",
      drafts_count: (lead.drafts_count || 0) + (newDraft ? 1 : 0),
    });
    return lead.id;
  }
  try {
    const made = await insert(env, "baraat_leads", { ...base, whatsapp: d.whatsapp });
    return made[0].id;
  } catch (e) {
    // two tabs submitting at once: the other one created it
    if (e.upstream !== 409) throw e;
    return upsertLead(env, d, newDraft);
  }
}

const DRAFT_COLS = "id,lead_id,details,photos,status,expires_at,payment_order_id,payment_pending_until,payment_id,site_slug";

export async function getDraft(env, token) {
  if (!isToken(token)) return null;
  const found = await rows(env, "baraat_drafts", { select: DRAFT_COLS, token_hash: `eq.${hashToken(token)}`, limit: "1" });
  return found && found[0] ? found[0] : null;
}

async function getDraftById(env, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) return null;
  const found = await rows(env, "baraat_drafts", { select: DRAFT_COLS, id: `eq.${id}`, limit: "1" });
  return found && found[0] ? found[0] : null;
}

export const isExpired = (draft, now = Date.now()) => !draft || Date.parse(draft.expires_at) <= now;
export const paymentWindowOpen = (draft, now = Date.now()) => {
  const t = Date.parse((draft && draft.payment_pending_until) || "");
  return Number.isFinite(t) && t > now;
};
const editable = (draft, now) => draft && ["draft", "unpaid"].includes(draft.status) && !isExpired(draft, now);

/** POST /api/baraat/init — save the details, return the (new or same) token. */
export async function initDraft(env, body, now = Date.now()) {
  cfg(env);
  const details = normalizeDetails(body && body.details);
  const oldToken = String((body && body.token) || "");
  const existing = isToken(oldToken) ? await getDraft(env, oldToken) : null;
  if (existing && ["paid", "published"].includes(existing.status)) {
    throw new BaraatError("This website is already paid for. Open your preview link to see it.", 409, { slug: existing.site_slug || "" });
  }
  if (editable(existing, now)) {
    const leadId = await upsertLead(env, details, false);
    await patch(env, "baraat_drafts", { id: `eq.${existing.id}` }, { details, lead_id: leadId });
    return { token: oldToken, photos: existing.photos || {}, expires_at: existing.expires_at };
  }
  const leadId = await upsertLead(env, details, true);
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(now + BARAAT_TTL_MS).toISOString();
  await insert(env, "baraat_drafts", { token_hash: hashToken(token), lead_id: leadId, details, photos: {}, status: "draft", expires_at: expiresAt });
  return { token, photos: {}, expires_at: expiresAt };
}

/** POST /api/baraat/photo?token=&slot= — raw image body. */
export async function uploadPhoto(env, token, slot, bytes, now = Date.now()) {
  if (!PHOTO_SLOTS.includes(slot)) throw new BaraatError("Unknown photo slot.");
  const draft = await getDraft(env, token);
  if (!editable(draft, now)) throw new BaraatError("This form session has expired. Please submit the form again.", 410);
  const u = new Uint8Array(bytes);
  if (u.length < 200) throw new BaraatError("That photo looks empty.");
  if (u.length > MAX_PHOTO_BYTES) throw new BaraatError("Each photo must be under 5 MB.", 413);
  const type = sniffImage(u);
  if (!type) throw new BaraatError("Photos must be JPG, PNG or WebP.");
  await putObject(env, DRAFT_BUCKET, `${draft.id}/${slot}`, u, type);
  const ver = now;
  // atomic jsonb merge, so photos can upload in parallel
  await call(env, "/rest/v1/rpc/baraat_set_photo", { method: "POST", json: { p_draft: draft.id, p_slot: slot, p_ver: ver } });
  return { slot, ver };
}

/** POST /api/baraat/generate — the preview link (valid 24 hours). */
export async function generatePreview(env, token, slots, now = Date.now()) {
  const draft = await getDraft(env, token);
  if (!editable(draft, now)) throw new BaraatError("This form session has expired. Please submit the form again.", 410);
  let photos = draft.photos || {};
  // photos the couple removed while editing are dropped from the preview
  const keep = Array.isArray(slots) ? slots.filter((s) => PHOTO_SLOTS.includes(s)) : null;
  if (keep) photos = Object.fromEntries(Object.entries(photos).filter(([s]) => keep.includes(s)));
  const missing = REQUIRED_SLOTS.filter((s) => !photos[s]);
  if (missing.length) throw new BaraatError("Please add at least one photo of the groom and one of the bride.", 400, { missing });
  const expiresAt = new Date(now + BARAAT_TTL_MS).toISOString();
  await patch(env, "baraat_drafts", { id: `eq.${draft.id}` }, { status: "unpaid", expires_at: expiresAt, photos });
  return { token, expires_at: expiresAt };
}

/** Photo URLs of a draft (served by /api/baraat/photo/<token>/<slot>). */
export function draftPhotoUrls(draft, origin, token) {
  const photos = draft.photos || {};
  const url = (slot) => `${origin}/api/baraat/photo/${token}/${slot}?v=${encodeURIComponent(photos[slot])}`;
  const pick = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}-${i + 1}`).filter((s) => photos[s]).map(url);
  return { groom: pick("groom", 2), bride: pick("bride", 2), frames: pick("frames", 10) };
}

/** Template config for renderBaraatPage from saved details. */
/** The couple's own hero video on a draft (uploaded by the admin before payment). */
export function draftMedia(details, photos) {
  const m = (details && details.media) || {};
  if (!m.hero) return null;
  const still = m.poster || (photos && photos.groom && photos.groom[0]);
  return { hero: m.hero, hero720: m.hero720 || m.hero, poster: still, og: still };
}
const mediaPaths = (details) => ((details && details.media && details.media.paths) || []).filter((p) => /^drafts\//.test(p));

export function renderConfig(details, photos, extra = {}) {
  return {
    groom: details.groom,
    bride: details.bride,
    date: details.date,
    venue: { name: details.venueName, address: details.venueAddress, query: [details.venueName, details.venueAddress].filter(Boolean).join(", ") },
    about: details.about,
    // the three hero tags stay the template's own (not editable by couples)
    photos,
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// payments
// ---------------------------------------------------------------------------
/** POST /api/baraat/order */
export async function createOrder(env, token, now = Date.now()) {
  const draft = await getDraft(env, token);
  if (!draft || draft.status !== "unpaid" || isExpired(draft, now)) {
    throw new BaraatError(draft && ["paid", "published"].includes(draft.status) ? "This website is already paid for." : "This preview has expired. Please fill the form again.", 410);
  }
  const amount = formPricePaise(env);
  if (draft.payment_order_id && paymentWindowOpen(draft, now)) {
    return { order_id: draft.payment_order_id, key_id: env.RZP_KEY_ID, amount, currency: "INR", reused: true };
  }
  const order = await rzp(env, "POST", "/orders", {
    amount, currency: "INR", receipt: ("baraat-" + now).slice(0, 40),
    notes: { product: PRODUCT, draft_id: draft.id, couple: `${draft.details.groom} & ${draft.details.bride}`.slice(0, 200) },
  });
  await Promise.all([
    insert(env, "baraat_payment_orders", { order_id: order.id, draft_id: draft.id, amount }),
    patch(env, "baraat_drafts", { id: `eq.${draft.id}` }, {
      payment_order_id: order.id, payment_pending_until: new Date(now + PAYMENT_WINDOW_MS).toISOString(),
    }),
  ]);
  return { order_id: order.id, key_id: env.RZP_KEY_ID, amount: order.amount, currency: order.currency || "INR" };
}

function signatureOk(env, orderId, paymentId, signature) {
  const expected = createHmac("sha256", env.RZP_KEY_SECRET || "").update(`${orderId}|${paymentId}`).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(String(signature || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

async function markPaid(env, draft, { orderId, paymentId, signature, amount }, now = Date.now()) {
  const link = await rows(env, "baraat_payment_orders", { select: "order_id,draft_id,payment_id", order_id: `eq.${orderId}`, limit: "1" });
  if (!link || !link[0] || link[0].draft_id !== draft.id) throw new BaraatError("This payment does not belong to this preview.", 400);
  if (draft.payment_id && draft.payment_id !== paymentId) throw new BaraatError("A different payment is already linked to this preview.", 409);
  const at = new Date(now).toISOString();
  await patch(env, "baraat_payment_orders", { order_id: `eq.${orderId}` }, { payment_id: paymentId, signature, verified_at: at, amount });
  if (draft.status === "unpaid" || draft.status === "draft") {
    await patch(env, "baraat_drafts", { id: `eq.${draft.id}` }, {
      status: "paid", payment_id: paymentId, payment_order_id: orderId, payment_pending_until: null, paid_at: at,
    });
    draft.status = "paid";
    draft.payment_id = paymentId;
  }
  if (draft.lead_id) await patch(env, "baraat_leads", { id: `eq.${draft.lead_id}` }, { status: "paid", paid_at: at });
}

/** POST /api/baraat/verify — then publishes. Returns { slug }. */
export async function verifyAndPublish(env, body, isTaken, now = Date.now()) {
  const token = String((body && body.token) || "");
  const draft = await getDraft(env, token);
  if (!draft) throw new BaraatError("This preview has expired.", 410);
  if (draft.status === "published" && draft.site_slug) return { slug: draft.site_slug };
  if (draft.status !== "paid") {
    const orderId = String(body.order_id || ""), paymentId = String(body.payment_id || "");
    if (!signatureOk(env, orderId, paymentId, body.signature)) throw new BaraatError("Invalid payment signature.", 400);
    const order = await rzp(env, "GET", `/orders/${encodeURIComponent(orderId)}`);
    if ((order.notes || {}).product !== PRODUCT || (order.notes || {}).draft_id !== draft.id) throw new BaraatError("This payment is not linked to this preview.", 400);
    let payment = await rzp(env, "GET", `/payments/${encodeURIComponent(paymentId)}`);
    if (payment.order_id !== orderId) throw new BaraatError("Payment does not belong to this order.", 400);
    payment = await ensureCaptured(env, payment);
    if (Number(payment.amount) !== Number(order.amount)) throw new BaraatError("Payment amount does not match.", 400);
    await markPaid(env, draft, { orderId, paymentId, signature: String(body.signature), amount: Number(payment.amount) }, now);
  }
  return publishDraft(env, draft, isTaken);
}

/** Razorpay webhook (payment.captured / order.paid). Signature already checked. */
export async function handleBaraatWebhook(env, evt, isTaken) {
  if (evt.event !== "payment.captured" && evt.event !== "order.paid") return { handled: false };
  const payment = (evt.payload && evt.payload.payment && evt.payload.payment.entity) || {};
  const order = (evt.payload && evt.payload.order && evt.payload.order.entity) || {};
  const notes = payment.notes && payment.notes.product ? payment.notes : (order.notes || {});
  if (notes.product !== PRODUCT) return { handled: false };
  if (!baraatEnabled(env)) throw new BaraatError("Baraat storage is not configured.", 503);
  const orderId = String(payment.order_id || order.id || "");
  const paymentId = String(payment.id || "");
  const draft = await getDraftById(env, notes.draft_id);
  if (!draft || !orderId || !paymentId) return { handled: true, missing_draft: true };
  if (draft.status === "published") return { handled: true, duplicate: true, slug: draft.site_slug };
  if (draft.status !== "paid") {
    const amount = Number(payment.amount || order.amount_paid || 0);
    if (amount !== formPricePaise(env)) throw new BaraatError(`Webhook amount ${amount} does not match the Baraat price.`, 400);
    await markPaid(env, draft, { orderId, paymentId, signature: "webhook:" + evt.event, amount });
  }
  const { slug } = await publishDraft(env, draft, isTaken);
  return { handled: true, slug };
}

// ---------------------------------------------------------------------------
// publishing
// ---------------------------------------------------------------------------
export function slugBase(details) {
  const part = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
  return [part(details.groom), part(details.bride)].filter(Boolean).join("-") || "baraat-wedding";
}

async function siteBySlug(env, slug) {
  const found = await rows(env, "baraat_sites", { select: "*", slug: `eq.${slug}`, limit: "1" });
  return found && found[0] ? found[0] : null;
}

async function freeSlug(env, details, isTaken) {
  const base = slugBase(details);
  for (let i = 1; i < 50; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (await siteBySlug(env, slug)) continue;
    if (isTaken && await isTaken(slug)) continue;
    return slug;
  }
  return `${base}-${randomBytes(3).toString("hex")}`;
}

/** Copy the draft photos to the public bucket and create the live site. Idempotent. */
export async function publishDraft(env, draft, isTaken) {
  if (draft.status === "published" && draft.site_slug) return { slug: draft.site_slug };
  if (draft.status !== "paid") throw new BaraatError("Payment is not verified yet.", 402);
  const done = await rows(env, "baraat_sites", { select: "slug", draft_id: `eq.${draft.id}`, limit: "1" });
  let slug = done && done[0] && done[0].slug;
  if (!slug) {
    slug = await freeSlug(env, draft.details, isTaken);
    const photos = {};
    for (const [slot, ver] of Object.entries(draft.photos || {})) {
      if (!PHOTO_SLOTS.includes(slot)) continue;
      const res = await getObject(env, DRAFT_BUCKET, `${draft.id}/${slot}`);
      if (!res) continue;
      const type = res.headers.get("Content-Type") || "image/jpeg";
      const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
      const path = `${slug}/${slot}-${ver}.${ext}`;
      await putObject(env, SITE_BUCKET, path, new Uint8Array(await res.arrayBuffer()), type);
      photos[slot] = publicUrl(env, path);
    }
    try {
      const m = (draft.details && draft.details.media) || {};
      const { media: _media, ...details } = draft.details || {};
      await insert(env, "baraat_sites", {
        slug, draft_id: draft.id, lead_id: draft.lead_id, details, photos, payment_id: draft.payment_id,
        hero_video_url: m.hero || null, hero_video_720_url: m.hero720 || null, hero_poster_url: m.poster || null,
      });
    } catch (e) {
      if (e.upstream !== 409) throw e;
      // slug taken between the check and the insert: retry once with a fresh one
      draft.status = "paid";
      return publishDraft(env, draft, isTaken);
    }
  }
  await patch(env, "baraat_drafts", { id: `eq.${draft.id}` }, { status: "published", site_slug: slug });
  // the private copies are no longer needed
  try {
    await deleteObjects(env, DRAFT_BUCKET, Object.keys(draft.photos || {}).map((s) => `${draft.id}/${s}`));
  } catch { /* left for the purge; never fail a paid publish on cleanup */ }
  draft.status = "published";
  draft.site_slug = slug;
  return { slug };
}

/** Published site row for /<slug>/ (null when none / inactive). */
export async function getSite(env, slug) {
  if (!baraatEnabled(env)) return null;
  const site = await siteBySlug(env, slug);
  return site && site.active ? site : null;
}

/** Site photos (slot -> URL) arranged for renderBaraatPage. */
export function sitePhotoUrls(photos) {
  const p = photos || {};
  const pick = (prefix, n) => Array.from({ length: n }, (_, i) => p[`${prefix}-${i + 1}`]).filter(Boolean);
  return { groom: pick("groom", 2), bride: pick("bride", 2), frames: pick("frames", 10) };
}

// ---------------------------------------------------------------------------
// purge (cron): unpaid drafts past 24 hours
// ---------------------------------------------------------------------------
export async function purgeExpired(env, now = Date.now()) {
  if (!baraatEnabled(env)) return { purged: 0, skipped: "not configured" };
  const iso = new Date(now).toISOString();
  const due = await rows(env, "baraat_drafts", {
    select: "id,lead_id,photos,details,payment_pending_until",
    status: "in.(draft,unpaid)",
    expires_at: `lte.${iso}`,
    or: `(payment_pending_until.is.null,payment_pending_until.lte.${iso})`,
    order: "expires_at.asc",
    limit: "100",
  });
  let purged = 0;
  const leads = new Set();
  for (const d of due || []) {
    try {
      await deleteObjects(env, DRAFT_BUCKET, PHOTO_SLOTS.map((s) => `${d.id}/${s}`));
      await deleteObjects(env, SITE_BUCKET, mediaPaths(d.details));
      await remove(env, "baraat_drafts", { id: `eq.${d.id}`, status: "in.(draft,unpaid)" });
      if (d.lead_id) leads.add(d.lead_id);
      purged++;
    } catch { /* retried on the next run */ }
  }
  for (const id of leads) {
    // keep the name + number for outreach; only mark it, never delete it
    try { await patch(env, "baraat_leads", { id: `eq.${id}`, status: "eq.previewed" }, { status: "expired" }); } catch { /* next run */ }
  }
  return { purged };
}

/** Delete one expired draft right away (someone opened an expired link). */
export async function purgeDraft(env, draft) {
  await deleteObjects(env, DRAFT_BUCKET, PHOTO_SLOTS.map((s) => `${draft.id}/${s}`));
  await deleteObjects(env, SITE_BUCKET, mediaPaths(draft.details));
  await remove(env, "baraat_drafts", { id: `eq.${draft.id}`, status: "in.(draft,unpaid)" });
  if (draft.lead_id) await patch(env, "baraat_leads", { id: `eq.${draft.lead_id}`, status: "eq.previewed" }, { status: "expired" });
}

/** /api/health?deep=1 */
export async function baraatPing(env) {
  const started = Date.now();
  const res = await call(env, "/rest/v1/baraat_sites?select=id&limit=1", { method: "HEAD", raw: true });
  return { ok: res.ok, status: res.status, ms: Date.now() - started };
}

// ---------------------------------------------------------------------------
// admin dashboard
// ---------------------------------------------------------------------------
export async function adminLists(env) {
  const [leads, drafts, sites] = await Promise.all([
    rows(env, "baraat_leads", { select: "*", order: "created_at.desc", limit: "1000" }),
    rows(env, "baraat_drafts", { select: "id,lead_id,details,photos,status,expires_at,payment_id,paid_at,site_slug,created_at", order: "created_at.desc", limit: "1000" }),
    rows(env, "baraat_sites", { select: "*", order: "created_at.desc", limit: "1000" }),
  ]);
  return { leads: leads || [], drafts: drafts || [], sites: sites || [] };
}

export { getDraftById };

export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MEDIA_COLUMN = { hero: "hero_video_url", hero720: "hero_video_720_url", poster: "hero_poster_url" };

function isMp4(u) {
  return u.length > 12 && String.fromCharCode(...u.slice(4, 8)) === "ftyp";
}

function checkMedia(kind, bytes) {
  if (!MEDIA_COLUMN[kind]) throw new BaraatError("Unknown media type.");
  const u = new Uint8Array(bytes);
  if (kind === "poster") {
    const type = sniffImage(u);
    if (!type) throw new BaraatError("The poster must be a JPG, PNG or WebP image.");
    if (u.length > MAX_PHOTO_BYTES) throw new BaraatError("The poster must be under 5 MB.", 413);
    return { u, type, ext: type.split("/")[1].replace("jpeg", "jpg") };
  }
  if (!isMp4(u)) throw new BaraatError("The video must be an MP4 file.");
  if (u.length > MAX_VIDEO_BYTES) throw new BaraatError("The video must be under 50 MB.", 413);
  return { u, type: "video/mp4", ext: "mp4" };
}

/** Find what the admin is editing: a paid site (by slug) or a draft (by id). */
async function target(env, { slug, draftId }) {
  if (slug) {
    const site = await siteBySlug(env, String(slug));
    if (!site) throw new BaraatError("No Baraat website with that address.", 404);
    return { site };
  }
  const draft = await getDraftById(env, draftId);
  if (!draft) throw new BaraatError("This preview has already been deleted.", 404);
  if (draft.status === "published" && draft.site_slug) return target(env, { slug: draft.site_slug });
  return { draft };
}

/** Upload the couple's hero video / 720p copy / poster to a site or an unpaid preview. */
export async function setMedia(env, ref, kind, bytes) {
  const { u, type, ext } = checkMedia(kind, bytes);
  const t = await target(env, ref);
  if (t.site) {
    const path = `${t.site.slug}/media/${kind}-${Date.now()}.${ext}`;
    await putObject(env, SITE_BUCKET, path, u, type);
    const url = publicUrl(env, path);
    await patch(env, "baraat_sites", { id: `eq.${t.site.id}` }, { [MEDIA_COLUMN[kind]]: url });
    return { slug: t.site.slug, kind, url };
  }
  const path = `drafts/${t.draft.id}/${kind}-${Date.now()}.${ext}`;
  await putObject(env, SITE_BUCKET, path, u, type);
  const url = publicUrl(env, path);
  const media = { ...((t.draft.details && t.draft.details.media) || {}) };
  media[kind] = url;
  media.paths = [...(media.paths || []), path];
  await patch(env, "baraat_drafts", { id: `eq.${t.draft.id}` }, { details: { ...t.draft.details, media } });
  return { draftId: t.draft.id, kind, url };
}

/** Back to the sample Ram & Sita video (site files stay in storage). */
export async function clearMedia(env, ref) {
  const t = await target(env, ref);
  if (t.site) {
    await patch(env, "baraat_sites", { id: `eq.${t.site.id}` }, { hero_video_url: null, hero_video_720_url: null, hero_poster_url: null });
    return { slug: t.site.slug };
  }
  const paths = mediaPaths(t.draft.details);
  const { media: _m, ...details } = t.draft.details || {};
  await patch(env, "baraat_drafts", { id: `eq.${t.draft.id}` }, { details });
  try { await deleteObjects(env, SITE_BUCKET, paths); } catch { /* purge cleans up */ }
  return { draftId: t.draft.id };
}

// old names kept for the dashboard routes
export const setSiteMedia = (env, slug, kind, bytes) => setMedia(env, { slug }, kind, bytes);
export const clearSiteMedia = (env, slug) => clearMedia(env, { slug });

/** Admin edit of the couple's details (names, number, date, venue, story). */
export async function updateDetails(env, ref, input) {
  const t = await target(env, ref);
  const old = (t.site ? t.site.details : t.draft.details) || {};
  const details = normalizeDetails({ ...old, ...input });
  delete details.tags;
  const leadId = t.site ? t.site.lead_id : t.draft.lead_id;
  if (leadId) {
    try {
      await patch(env, "baraat_leads", { id: `eq.${leadId}` }, { groom_name: details.groom, bride_name: details.bride, whatsapp: details.whatsapp, wedding_date: details.date });
    } catch (e) {
      if (e.upstream === 409) throw new BaraatError("Another couple already uses that WhatsApp number.", 409);
      throw e;
    }
  }
  if (t.site) {
    await patch(env, "baraat_sites", { id: `eq.${t.site.id}` }, { details });
    return { slug: t.site.slug, details };
  }
  const media = old.media;
  await patch(env, "baraat_drafts", { id: `eq.${t.draft.id}` }, { details: media ? { ...details, media } : details });
  return { draftId: t.draft.id, details };
}

/** Admin replaces one photo. */
export async function adminSetPhoto(env, ref, slot, bytes) {
  if (!PHOTO_SLOTS.includes(slot)) throw new BaraatError("Unknown photo slot.");
  const u = new Uint8Array(bytes);
  if (u.length > MAX_PHOTO_BYTES) throw new BaraatError("Each photo must be under 5 MB.", 413);
  const type = sniffImage(u);
  if (!type) throw new BaraatError("Photos must be JPG, PNG or WebP.");
  const t = await target(env, ref);
  const ver = Date.now();
  if (t.site) {
    const path = `${t.site.slug}/${slot}-${ver}.${type.split("/")[1].replace("jpeg", "jpg")}`;
    await putObject(env, SITE_BUCKET, path, u, type);
    const photos = { ...(t.site.photos || {}), [slot]: publicUrl(env, path) };
    await patch(env, "baraat_sites", { id: `eq.${t.site.id}` }, { photos });
    return { slug: t.site.slug, slot, url: photos[slot] };
  }
  await putObject(env, DRAFT_BUCKET, `${t.draft.id}/${slot}`, u, type);
  await patch(env, "baraat_drafts", { id: `eq.${t.draft.id}` }, { photos: { ...(t.draft.photos || {}), [slot]: ver } });
  return { draftId: t.draft.id, slot, ver };
}

/** Admin removes an optional photo (the first groom and bride photos must stay). */
export async function adminRemovePhoto(env, ref, slot) {
  if (!PHOTO_SLOTS.includes(slot)) throw new BaraatError("Unknown photo slot.");
  if (REQUIRED_SLOTS.includes(slot)) throw new BaraatError("The first groom and bride photos can be replaced but not removed.");
  const t = await target(env, ref);
  if (t.site) {
    const { [slot]: _gone, ...photos } = t.site.photos || {};
    await patch(env, "baraat_sites", { id: `eq.${t.site.id}` }, { photos });
    return { slug: t.site.slug };
  }
  const { [slot]: _gone, ...photos } = t.draft.photos || {};
  await patch(env, "baraat_drafts", { id: `eq.${t.draft.id}` }, { photos });
  try { await deleteObjects(env, DRAFT_BUCKET, [`${t.draft.id}/${slot}`]); } catch { /* purge cleans up */ }
  return { draftId: t.draft.id };
}

/** Admin switches a paid site off / on (switched-off sites answer 404). */
export async function setSiteActive(env, slug, active) {
  const t = await target(env, { slug });
  await patch(env, "baraat_sites", { id: `eq.${t.site.id}` }, { active: !!active });
  return { slug: t.site.slug, active: !!active };
}
