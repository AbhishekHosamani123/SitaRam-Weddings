/**
 * Legacy-framer (ram-mandir) couple-page build engine for Cloudflare Workers.
 *
 * Pure string-transform port of tools/build.js (buildLegacyCouplePage and its
 * rule helpers). No fs/path — template sources are passed in by the caller,
 * which fetches them from the ASSETS binding.
 */

import SYNC from "../../lib/legacy-sync.js";

export const SITE_SUBDIR_ID = "1Jnwf2uoy3TohI0oOnOtPi";
export const PAGE_BUNDLE = "VR998DU3WSRaZIpYrcWhMoQxMWGXSrJFDK6jx2eUMjE.DKHZzuKc.v3.mjs";
export const MAIN_BUNDLE = "script_main.BNALTGIK.v3.mjs";
const RSVP_EVENTS = "eventOptions:[`Mehendi`,`Sangeet`,`Wedding Ceremony`,`Reception`]";

export function safeSlug(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "couple";
}

function applyRules(src, rules) {
  let out = src;
  for (const [from, to] of rules) {
    if (from === to) continue;
    out = out.split(from).join(to);
  }
  return out;
}

export function normalizeFramerText(source) {
  return source.replaceAll("â€”", "—").replaceAll("â€™", "’");
}

function deferImageLoading(html) {
  return html.replace(/<img\b[^>]*>/gi, (tag) =>
    /\sloading\s*=/.test(tag) ? tag : tag.replace(/<img\b/i, '$& loading="lazy"')
  );
}

// The Ram Mandir hero artwork is the page's Largest Contentful Paint, but it is
// rendered by the Framer runtime after hydration, so the browser only starts
// downloading it seconds after the HTML arrived. A high-priority preload (with
// the exact srcset/sizes of the <img>, so the same candidate is chosen) starts
// it immediately. Only added when the image is present in this page.
const HERO_IMAGE_ID = "ELVgHUKqtqAl9gf1nwbYhSeTg";
function preloadHeroImage(html) {
  if (html.includes('data-srw-hero-preload')) return html;
  const tag = (html.match(new RegExp("<img\\s[^>]*" + HERO_IMAGE_ID + "[^>]*>", "i")) || [])[0];
  if (!tag) return html;
  const srcset = (tag.match(/\ssrcset="([^"]*)"/) || [])[1];
  const sizes = (tag.match(/\ssizes="([^"]*)"/) || [])[1];
  const src = (tag.match(/\ssrc="([^"]*)"/) || [])[1];
  if (!srcset && !src) return html;
  const link = `<link rel="preload" as="image" fetchpriority="high" data-srw-hero-preload` +
    (srcset ? ` imagesrcset="${srcset}"` + (sizes ? ` imagesizes="${sizes}"` : "") : ` href="${src}"`) + ">";
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => h + link) : html;
}

// `kind` is "html" (server markup) or "js" (Framer page bundle): values are
// escaped for that target so both render exactly the same text.
function applyNames(src, c, kind = "html") {
  let out = src;
  const esc = kind === "html" ? SYNC.htmlText : SYNC.jsText;
  const b = esc(c.bride.firstName), g = esc(c.groom.firstName);
  out = out.split("`Sita`").join("`" + b + "`").split(">Sita<").join(">" + b + "<");
  out = out.split("`Ram`").join("`" + g + "`").split(">Ram<").join(">" + g + "<");
  return out;
}

function applyLayerNames(src, c, kind = "html") {
  let out = src;
  const esc = kind === "html" ? SYNC.htmlText : SYNC.jsText;
  for (const dash of [" — ", "â€” "]) {
    out = out.split(dash + "Sita").join(dash + esc(c.bride.firstName));
    out = out.split(dash + "Ram").join(dash + esc(c.groom.firstName));
  }
  return out;
}

// ---------------------------------------------------------------------------
// legacy token rules (non-card content)
// ---------------------------------------------------------------------------
function metaRules(c, siteUrl) {
  const r = [];
  const desc = c.metaDescription || `Join us to celebrate the wedding of ${c.bride.firstName} & ${c.groom.firstName}.`;
  r.push(["A beautifully crafted wedding invitation inspired by the divine beauty of Ram Mandir. 🪷✨", desc]);
  r.push(["Ram Mandir | A Divine Wedding Theme", c.title]);
  r.push(["https://rammandir.framer.website", `${siteUrl}/${c.slug}`]);
  return r;
}

function commonRules(c) {
  const r = [];
  const main = (c.events || [])[0] || {};
  const wa = c.whatsapp || {};
  const inv = c.invitation || {};

  if (main.venueName) r.push(["Venue Name", main.venueName]);
  if (main.venueAddress) {
    r.push(["Full street address, city, state, ZIP", main.venueAddress]);
    r.push(["Full street address", main.venueAddress]);
  }
  // coordinates also land in numeric JS literals — accept plain numbers only
  const isCoord = (v) => /^-?\d{1,3}(?:\.\d+)?$/.test(String(v || "").trim());
  if (isCoord(main.lat) && isCoord(main.lng)) {
    r.push([`19.2183%2C%2072.9781`, `${main.lat}%2C%20${main.lng}`]);
    r.push(["19.2183, 72.9781", `${main.lat}, ${main.lng}`]);
    r.push(["19.0760, 72.8777", `${main.lat}, ${main.lng}`]);
    r.push(["19.2183", main.lat]);
    r.push(["19.0760", main.lat]);
    r.push(["72.9781", main.lng]);
    r.push(["72.8777", main.lng]);
  }
  if (main.venueName && wa.display) {
    const block = "M10\ngeomatrix\nsilver crest kamote \n9819200906";
    r.push([block, `${main.venueName}\n${wa.display}`]);
  }

  if (wa.display) r.push(["9819200906", wa.display]);
  if (wa.intl) r.push(["919819200906", wa.intl]);

  if (inv.intro) {
    r.push(["Cordially request the honor of your presence at the wedding celebration of", inv.intro]);
    r.push(["Cordially request the honor of your", inv.intro]);
    r.push(["presence at the wedding celebration of", ""]);
  }
  if (inv.closing) r.push(["Looking forward to see you", inv.closing]);
  if (inv.hashtag) r.push([`the hashtag - #abkan`, `the hashtag - #${inv.hashtag}`]);

  r.push(["2026-09-28T00:00:00.000Z", c.countdownTarget || "2026-09-28T00:00:00.000Z"]);

  const ttk = {};
  for (const t of (c.thingsToKnow || [])) ttk[t.key] = t.text;
  if (ttk.weather) r.push(["It will be mostly sunny with temperature reaching up to 28 degrees at the venue", ttk.weather]);
  if (ttk.staff) r.push(["We recommend the nearby hotel called Bhola Bhawan near the venue for the staff members", ttk.staff]);
  if (ttk.parking) r.push(["Valet parking for all our guests will be available at the venue", ttk.parking]);

  return r;
}

// Ram Mandir customer-photo positions ONLY — matching the original
// rammandir.framer.website. Everything else in the template (sun, sky,
// clouds, mountains, mandala, pillars) is decorative artwork and must
// never be substituted, so those tokens are deliberately absent here:
//   hero      → the big couple photo card (photo frame in the location
//               & countdown section, frame token fXdV…)
//   portrait  → photo inside the framed message card (Meet the Couple)
//   bridePhoto/groomPhoto → kept for data-compat; the Ram Mandir design
//               has no individual bride/groom frames, so no tokens.
const IMG_SLOTS = {
  // big couple photo card: desktop file + the smaller file phones/tablets use
  hero: ["fXdVaVM1Iocp7HSsFNQd7A9zHrw.webp", "cuJqbfW35i2RRVw2Q3Vaix9WO8I.webp"],
  bridePhoto: [],
  groomPhoto: [],
  // nGPy0RPG… is the decorative frame behind the "Meet the couple" paragraph,
  // not a photo: replacing it hides the paragraph, so it has no photo slot.
  portrait: [],
};

const GALLERY_TOKENS = [
  "photo-1506744038136-46273834b3fb.jpg",
  "photo-1470071459604-3b5ec3a7fe05.jpg",
  "photo-1469474968028-56623f02e42e.jpg",
  "photo-1447752875215-b2761acb3c5d.jpg",
  "photo-1433086966358-54859d0ed716.jpg",
];

function imageRules(c) {
  const r = [];
  const imgs = c.images || {};
  for (const [slot, files] of Object.entries(IMG_SLOTS)) {
    const url = imgs[slot];
    if (!url) continue;
    const rel = /^https?:\/\//.test(url) ? url : url.replace(/^\/mirror\/framerusercontent\.com\/images\//, "");
    for (const f of files) r.push([f, rel]);
  }
  // The photo ring around "Almost time to celebrate" has 5 frames (each shown
  // twice). Fill them from the gallery first, then any other photo the couple
  // uploaded, repeating as needed so no stock photo is left in the ring.
  const ring = [
    ...(c.gallery || []),
    imgs.bridePhoto, imgs.groomPhoto, imgs.hero,
  ].filter((g, i, all) => g && all.indexOf(g) === i);
  if (ring.length) {
    GALLERY_TOKENS.forEach((token, i) => {
      const g = ring[i % ring.length];
      const rel = /^https?:\/\//.test(g) ? g : g.replace(/^\/mirror\/framerusercontent\.com\/images\//, "");
      r.push([token, rel]);
    });
  }
  return r;
}

function rsvpRules(c) {
  const events = (c.events || []).slice(0, 6).map((e) => e.name).filter(Boolean);
  if (!events.length) return [];
  const safe = events.map((n) => "`" + SYNC.jsText(n) + "`").join(",");
  // third element: replacement is already JS source, don't escape it again
  return [[RSVP_EVENTS, "eventOptions:[" + safe + "]", true]];
}

// ---------------------------------------------------------------------------
// legacy per-couple page build
// ---------------------------------------------------------------------------
export function buildLegacyCouplePage(couple, templateHtml, pageBundleSrc, mainBundleSrc, opts = {}) {
  const c = { ...couple, slug: safeSlug(couple.slug) };
  const siteUrl = opts.siteUrl || "https://sita.ramweddings.workers.dev";
  const warnings = [];

  const rules = [...metaRules(c, siteUrl), ...commonRules(c), ...imageRules(c)];

  // Image tokens are substituted by filename only, so any absolute value
  // (data: URL from saved drafts/live previews, or an https:// storage URL)
  // ends up wrapped in the token's mirror-path prefix and Framer query
  // suffix. Strip the prefix for absolute values and drop query strings
  // glued onto inline data URLs (relative mirror paths stay untouched —
  // their query params are harmless).
  const fixSubstitutedImages = (s) => String(s)
    .replace(/\/mirror\/(?:framerusercontent\.com\/images|images\.unsplash\.com)\/(?=(?:data:image|https?:\/\/))/g, "")
    .replace(/(data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+)\?[A-Za-z0-9;&=]*/g, "$1");

  // Every text change must land identically in the HTML and the page bundle,
  // otherwise React's hydration fails and the page renders broken (see
  // lib/legacy-sync.js).
  // The "Meet the Bride & Groom" paragraph stays exactly as in the original
  // template; customer story text is never substituted into it.
  const story = "";
  const brideParents = (c.bride || {}).parents;
  const groomParents = (c.groom || {}).parents;

  // 1) HTML: base rules → event slots → names/parents/layers → story
  let html = applyRules(templateHtml, SYNC.escapeRules(rules, "html"));
  html = SYNC.applyEventSlotsHtml(html, c.events);
  html = applyNames(html, c, "html");
  html = applyLayerNames(html, c, "html");
  html = SYNC.applyParents(html, groomParents, brideParents, "html");
  html = SYNC.applyStoryHtml(html, story);
  html = fixSubstitutedImages(html);

  // 2) page bundle — same values, escaped for JS
  let pageBundle = applyRules(pageBundleSrc, SYNC.escapeRules([...metaRules(c, siteUrl), ...rules, ...rsvpRules(c)], "js"));
  pageBundle = SYNC.applyEventSlotsBundle(pageBundle, templateHtml, c.events);
  pageBundle = applyNames(pageBundle, c, "js");
  pageBundle = applyLayerNames(pageBundle, c, "js");
  pageBundle = SYNC.applyParents(pageBundle, groomParents, brideParents, "js");
  pageBundle = fixSubstitutedImages(pageBundle);
  pageBundle = SYNC.applyStoryBundle(pageBundle, story);
  pageBundle = normalizeFramerText(pageBundle);

  // 3) sharing script + per-couple event config
  const eventsJson = JSON.stringify((c.events || []).slice(0, 6).map((e) => ({
    name: e.name, day: e.day, time: e.time, dateLabel: e.dateLabel,
    city: e.city, note: e.note, venueName: e.venueName, venueAddress: e.venueAddress,
    lat: e.lat, lng: e.lng,
  }))).replace(/</g, "\\u003c");
  const closingJson = JSON.stringify(String((c.invitation || {}).closing || "")).replace(/</g, "\\u003c");
  const inline = `<script>window.__WEDDING_EVENTS__=${eventsJson};window.__WEDDING_CLOSING__=${closingJson};</script>
<script src="/mirror/framerusercontent.com/js/wedding-events-v11.js?v=11"></script>`;
  html = html.replace("</body>", inline + "\n</body>");

  let htmlOut = html;
  let bundles = null;

  if (!opts.rootOnly) {
    // 4) per-slug bundle copies + bootloader + title pin
    const pageBundleName = `${c.slug}-page.mjs`;
    const mainBundleName = `${c.slug}-main.mjs`;
    bundles = {
      pageName: pageBundleName,
      mainName: mainBundleName,
      page: pageBundle,
      main: mainBundleSrc.split(PAGE_BUNDLE).join(pageBundleName),
    };
    htmlOut = htmlOut.split(MAIN_BUNDLE).join(mainBundleName);
    // preload the couple's own page bundle, not the template's (else both are downloaded)
    htmlOut = htmlOut.split(PAGE_BUNDLE).join(pageBundleName);

    const escaped = String(c.title || "").replace(/</g, "\\u003c").replace(/"/g, '\\"');
    htmlOut = htmlOut.replace("</body>", `<script>(()=>{const t=${JSON.stringify(escaped)};const set=()=>{document.title=t;const tt=document.querySelector("title");if(tt&&tt.textContent!==t)tt.textContent=t};[0,500,1500,3000,5000,8000].forEach(d=>setTimeout(set,d));window.addEventListener("load",set)})()</script></body>`);
  }

  return { html: preloadHeroImage(deferImageLoading(htmlOut)), c, warnings, bundles };
}
