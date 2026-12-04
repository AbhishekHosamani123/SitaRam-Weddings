import { Buffer } from "node:buffer";
/**
 * Preview drafts store photos as base64 data URLs. Substituted straight into
 * the Ram Mandir page they are repeated dozens of times (srcsets, breakpoints,
 * HTML + page bundle) and a preview page grows to 15+ MB, which makes it slow
 * and laggy. Instead the page references small image URLs:
 *
 *   /api/draft-image/<token>/<slot>-<hash>.jpg
 *
 * served by the draft-image route from the stored draft. The hash changes
 * whenever the photo changes, so the browser can cache each photo.
 *
 * ESM twin of lib/draft-images.js for the Cloudflare Worker.
 */

const SLOTS = ["hero", "bridePhoto", "groomPhoto", "portrait", "gallery1", "gallery2", "gallery3", "gallery4", "gallery5", "gallery6"];
const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp|gif|avif));base64,([A-Za-z0-9+/=]+)$/;

// tiny FNV-1a over the data URL: only used to bust the browser cache
function shortHash(s) {
  let h = 0x811c9dc5;
  const str = String(s);
  const step = Math.max(1, Math.floor(str.length / 4096));
  for (let i = 0; i < str.length; i += step) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h >>> 0).toString(16).padStart(8, "0") + str.length.toString(36);
}

/** Photo data URL for a slot ("hero", "gallery3", …) from a draft's couple data. */
function slotValue(couple, slot) {
  const imgs = (couple && couple.images) || {};
  if (imgs[slot]) return imgs[slot];
  const m = /^gallery([1-6])$/.exec(slot);
  if (m && Array.isArray(couple && couple.gallery)) return couple.gallery[Number(m[1]) - 1] || null;
  return null;
}

/**
 * Copy of the couple with every inline photo replaced by its draft-image URL.
 * `base` is e.g. "https://site/api/draft-image/<token>".
 */
function externalizeImages(couple, base) {
  const out = { ...couple, images: { ...(couple.images || {}) } };
  const urlFor = (slot, value) => `${base}/${slot}-${shortHash(value)}.jpg`;
  for (const slot of SLOTS) {
    const v = out.images[slot];
    if (typeof v === "string" && DATA_URL_RE.test(v)) out.images[slot] = urlFor(slot, v);
  }
  if (Array.isArray(couple.gallery)) {
    out.gallery = couple.gallery.map((g, i) =>
      typeof g === "string" && DATA_URL_RE.test(g) ? urlFor("gallery" + (i + 1), g) : g);
  }
  return out;
}

/** Parse "/api/draft-image/<token>/<slot>-<hash>.jpg" path parts. */
function parseImagePath(rest) {
  // rest = ["draft-image", token, file]
  const token = String(rest[1] || "");
  const m = /^([A-Za-z0-9]+?)(?:-[a-z0-9]+)?\.jpg$/.exec(String(rest[2] || ""));
  if (!/^[a-f0-9]{64}$/i.test(token) || !m || !SLOTS.includes(m[1])) return null;
  return { token, slot: m[1] };
}

/** { mime, bytes } for a slot of the draft, or null. */
function decodeSlot(couple, slot) {
  const v = slotValue(couple, slot);
  const m = typeof v === "string" ? DATA_URL_RE.exec(v) : null;
  if (!m) return null;
  return { mime: m[1], bytes: Buffer.from(m[2], "base64") };
}

/** { mime, bytes } for a stored photo data URL, or null. */
function decodeDataUrl(v) {
  const m = typeof v === "string" ? DATA_URL_RE.exec(v) : null;
  return m ? { mime: m[1], bytes: Buffer.from(m[2], "base64") } : null;
}

export { SLOTS, externalizeImages, parseImagePath, decodeSlot, decodeDataUrl, slotValue, shortHash };
