#!/usr/bin/env node
/**
 * Wedding-site static generator (multi-couple, multi-template).
 *
 * Templates live in templates/<id>/ (index.html + template.json) and are
 * auto-discovered. Two build engines:
 *
 *   • "legacy-framer"  — the original Ram Mandir Framer template, patched with
 *     string-replacement rules + the six timeline-card slot engine + the
 *     shared post-hydration script (wedding-events.js).
 *   • "placeholder"    — self-contained {{TOKEN}} templates (Ayodhya, Meenaya,
 *     Laavan, …). Clean token replacement; events/gallery injected as JSON.
 *
 * Outputs:
 *   - public/index.html               demo homepage (from the demo couple)
 *   - public/<slug>/index.html        one personalised page per active couple
 *   - public/couples/index.html       showcase listing
 *   - public/templates/index.html     public template gallery
 *   - public/templates/<id>/          live demo of every template (sample data)
 *
 * Each couple may set "template" in data/couples.json; missing → "ram-mandir".
 *
 * Run: node tools/build.js
 */
const fs = require("fs");
const path = require("path");
const SYNC = require("../lib/legacy-sync");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const TEMPLATES_DIR = path.join(ROOT, "templates");
const TOOLS_DIR = path.join(ROOT, "tools");
const IMG_DIR = path.join(PUBLIC, "mirror", "framerusercontent.com", "images");
const SITES_DIR = path.join(PUBLIC, "mirror", "framerusercontent.com", "sites", "1Jnwf2uoy3TohI0oOnOtPi");
const EVENTS_JS = path.join(PUBLIC, "mirror", "framerusercontent.com", "js", "wedding-events.js");
const PAGE_BUNDLE = "VR998DU3WSRaZIpYrcWhMoQxMWGXSrJFDK6jx2eUMjE.DKHZzuKc.v3.mjs";
const MAIN_BUNDLE = "script_main.BNALTGIK.v3.mjs";
// Public origin used for canonical URLs, sitemap, Open Graph and structured
// data. Override at build time when the site moves to its own domain:
//   SITE_URL=https://www.example.com npm run build
const SITE_URL = String(process.env.SITE_URL || "https://sita.ramweddings.workers.dev").replace(/\/+$/, "");
const BRAND = "SitaRam Weddings";
const WHATSAPP = "+91-84314-06956";
const DEFAULT_TEMPLATE = "ram-mandir";
const LANDING_SRC = path.join(TOOLS_DIR, "landing.html");
const BUILDER_SRC = path.join(TOOLS_DIR, "builder.html");

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function read(p) { return fs.readFileSync(p, "utf8"); }
function write(p, s) {
  if (/\.html$/i.test(p) && typeof s === "string") s = applySocial(applyFavicon(s), pageUrlFor(p));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, s);
}

// One site icon (public/favicon.ico, favicon-32.png, apple-touch-icon.png) on
// every page: drops whatever icon tags a template carried and adds ours.
const FAVICON_TAGS =
  '<link rel="icon" href="/favicon.ico" sizes="any">' +
  '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">' +
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">';
function applyFavicon(html) {
  if (!/<head[\s>]/i.test(html)) return html;
  const out = html.replace(/<link\b[^>]*\brel=["']?(?:shortcut icon|icon|apple-touch-icon)["']?[^>]*>\s*/gi, "");
  return out.replace(/<head\b[^>]*>/i, (m) => m + FAVICON_TAGS);
}
// Social preview (WhatsApp / Facebook / X / LinkedIn): one absolute 1200x630
// JPG on every page — relative or WebP og:images are ignored by WhatsApp.
// Couple websites get their own hero photo instead (worker.mjs setSocialImage).
const OG_IMAGE = "/og-image.jpg";
function pageUrlFor(p) {
  const rel = path.relative(PUBLIC, p).split(path.sep).join("/");
  if (rel.startsWith("..")) return SITE_URL + "/";
  return SITE_URL + "/" + rel.replace(/(^|\/)index\.html$/, "$1");
}
function metaContent(html, key) {
  const re = new RegExp(`<meta\\b(?=[^>]*\\b(?:property|name)=["']${key.replace(/[.:]/g, "\\$&")}["'])[^>]*>`, "i");
  const tag = (html.match(re) || [])[0];
  const m = tag && tag.match(/\bcontent=["']([^"']*)["']/i);
  return m ? m[1] : "";
}
function applySocial(html, pageUrl) {
  if (!/<head[\s>]/i.test(html)) return html;
  const esc = (v) => String(v).replace(/&(?!(?:[a-z]+|#\d+);)/gi, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const title = metaContent(html, "og:title") || ((html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || "SitaRam Weddings").trim();
  const desc = metaContent(html, "og:description") || metaContent(html, "description") ||
    "Animated wedding invitation websites for Indian weddings — one beautiful link for events, venue map, photos and RSVP.";
  // drop every image tag (and the ones we re-add) so each appears exactly once
  const drop = /<meta\b(?=[^>]*\b(?:property|name)=["'](?:og:image(?::[a-z_]+)?|twitter:image(?::alt)?|twitter:card|og:site_name|og:url|og:title|og:description|og:type)["'])[^>]*>\s*/gi;
  const ogUrl = metaContent(html, "og:url") || pageUrl;
  const type = metaContent(html, "og:type") || "website";
  const tags =
    `<meta property="og:site_name" content="SitaRam Weddings">` +
    `<meta property="og:type" content="${esc(type)}">` +
    `<meta property="og:url" content="${esc(ogUrl)}">` +
    `<meta property="og:title" content="${esc(title)}">` +
    `<meta property="og:description" content="${esc(desc)}">` +
    `<meta property="og:image" content="${SITE_URL}${OG_IMAGE}">` +
    `<meta property="og:image:secure_url" content="${SITE_URL}${OG_IMAGE}">` +
    `<meta property="og:image:type" content="image/jpeg">` +
    `<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">` +
    `<meta property="og:image:alt" content="SitaRam Weddings — illustrated bride and groom, wedding invitation websites">` +
    `<meta name="twitter:card" content="summary_large_image">` +
    `<meta name="twitter:image" content="${SITE_URL}${OG_IMAGE}">`;
  return html.replace(drop, "").replace(/<head\b[^>]*>/i, (m) => m + tags);
}
// source pages the build serves as-is (not generated): keep their icon in step too
const FAVICON_SOURCE_PAGES = [
  path.join(__dirname, "..", "public", "engine", "ram-mandir-template.html"),
  path.join(__dirname, "..", "public", "templates", "baraat", "index.html"),
];

function safeSlug(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "couple";
}

function applyRules(src, rules) {
  let out = src;
  const missing = [];
  for (const [from, to] of rules) {
    if (from === to) continue;
    if (!out.includes(from)) { missing.push(from); continue; }
    out = out.split(from).join(to);
  }
  return { out, missing };
}

function htmlEsc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function jsonForScript(v) {
  return JSON.stringify(v).replace(/</g, "\\u003c");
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

function normalizeFramerText(source) {
  return source.replaceAll("â€”", "—").replaceAll("â€™", "’");
}

function nextDemoWeddingDate(now = new Date()) {
  const date = new Date(now.getTime() + 115 * 864e5);
  date.setUTCHours(12, 30, 0, 0);
  date.setUTCDate(date.getUTCDate() + ((6 - date.getUTCDay() + 7) % 7));
  return date;
}

function formatDemoDate(date) {
  const day = date.getUTCDate();
  const suffix = day % 100 >= 11 && day % 100 <= 13
    ? "th"
    : ({ 1: "st", 2: "nd", 3: "rd" }[day % 10] || "th");
  const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(date);
  return `${day}${suffix} ${month} ${date.getUTCFullYear()}`;
}

function demoEventDate(weddingDate, offsetDays) {
  const date = new Date(weddingDate);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return {
    day: new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(date),
    dateLabel: formatDemoDate(date),
  };
}

// ---------------------------------------------------------------------------
// template registry (auto-discovered from templates/*/template.json)
// ---------------------------------------------------------------------------
function discoverTemplates() {
  const list = [];
  if (!fs.existsSync(TEMPLATES_DIR)) return list;
  for (const name of fs.readdirSync(TEMPLATES_DIR)) {
    const dir = path.join(TEMPLATES_DIR, name);
    const metaPath = path.join(dir, "template.json");
    const htmlPath = path.join(dir, "index.html");
    if (!fs.existsSync(metaPath) || !fs.existsSync(htmlPath)) continue;
    let meta;
    try { meta = JSON.parse(read(metaPath)); } catch (e) { continue; }
    if (meta.disabled) continue; // hidden for now (still on disk)
    list.push({
      id: meta.id || name,
      name: meta.name || name,
      category: meta.category || "",
      tagline: meta.tagline || "",
      accent: meta.accent || "#b3541e",
      colors: Array.isArray(meta.colors) ? meta.colors : ["#7b2d26", "#d9a441"],
      engine: meta.engine === "legacy-framer" ? "legacy-framer" : "placeholder",
      order: Number(meta.order) || 99,
      dir,
      htmlPath,
    });
  }
  list.sort((a, b) => (a.order - b.order) || a.id.localeCompare(b.id));
  return list;
}

// ---------------------------------------------------------------------------
// legacy-framer engine (ram-mandir) — unchanged behaviour, new template path
// ---------------------------------------------------------------------------
const TEMPLATE = path.join(TEMPLATES_DIR, "ram-mandir", "index.html");

// `kind` is "html" (server markup) or "js" (Framer page bundle): values are
// escaped for that target so both render exactly the same text.
function applyNames(src, c, kind = "html") {
  let out = src;
  const b = kind === "html" ? SYNC.htmlText(c.bride.firstName) : SYNC.jsText(c.bride.firstName);
  const g = kind === "html" ? SYNC.htmlText(c.groom.firstName) : SYNC.jsText(c.groom.firstName);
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
// event slot engine (legacy-framer only)
// ---------------------------------------------------------------------------
/**
 * Fill the six timeline-card slots with the couple's events (slot 1..N).
 * Cards beyond N are hidden before Framer hydration. Returns the updated HTML.
 * The page bundle gets the same text via SYNC.applyEventSlotsBundle.
 */
function applyEventSlots(html, events) {
  return SYNC.applyEventSlotsHtml(html, events);
}

// ---------------------------------------------------------------------------
// legacy token rules (non-card content)
// ---------------------------------------------------------------------------
function metaRules(c) {
  const r = [];
  const desc = c.metaDescription || `Join us to celebrate the wedding of ${c.bride.firstName} & ${c.groom.firstName}.`;
  r.push(["A beautifully crafted wedding invitation inspired by the divine beauty of Ram Mandir. 🪷✨", desc]);
  r.push(["Ram Mandir | A Divine Wedding Theme", c.title]);
  r.push(["https://rammandir.framer.website", `${SITE_URL}/${c.slug}`]);
  return r;
}

function commonRules(c) {
  const r = [];
  const main = (c.events || [])[0] || {};
  const wa = c.whatsapp || {};
  const inv = c.invitation || {};

  // -- venue / map (main event drives the map card) --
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

  // -- whatsapp --
  if (wa.display) r.push(["9819200906", wa.display]);
  if (wa.intl) r.push(["919819200906", wa.intl]);

  // -- invitation texts --
  // NOTE: in the Ram Mandir template the invitation line is split across two
  // <p> elements ("…the honor of your" / "presence at the wedding celebration of"),
  // so the single-string patch below never matches. Patch each half separately.
  if (inv.intro) {
    r.push(["Cordially request the honor of your presence at the wedding celebration of", inv.intro]);
    r.push(["Cordially request the honor of your", inv.intro]);
    r.push(["presence at the wedding celebration of", ""]);
  }
  if (inv.closing) r.push(["Looking forward to see you", inv.closing]);
  if (inv.hashtag) r.push([`the hashtag - #abkan`, `the hashtag - #${inv.hashtag}`]);

  // -- countdown --
  r.push(["2026-09-28T00:00:00.000Z", c.countdownTarget || "2026-09-28T00:00:00.000Z"]);

  // -- things to know --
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

// RSVP dropdown options live in the page bundle (3 identical occurrences)
const RSVP_EVENTS = "eventOptions:[`Mehendi`,`Sangeet`,`Wedding Ceremony`,`Reception`]";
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
function buildLegacyCouplePage(couple, templateHtml, pageBundleSrc, mainBundleSrc, opts = {}) {
  const c = { ...couple, slug: safeSlug(couple.slug) };
  const warnings = [];

  const rules = [...metaRules(c), ...commonRules(c), ...imageRules(c)];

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
  let html = applyRules(templateHtml, SYNC.escapeRules(rules, "html")).out;
  html = applyEventSlots(html, c.events);
  html = applyNames(html, c, "html");
  html = applyLayerNames(html, c, "html");
  html = SYNC.applyParents(html, groomParents, brideParents, "html");
  html = SYNC.applyStoryHtml(html, story);
  html = fixSubstitutedImages(html);
  // 2) page bundle — same values, escaped for JS
  let pageBundle = applyRules(pageBundleSrc, SYNC.escapeRules([...metaRules(c), ...rules, ...rsvpRules(c)], "js")).out;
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
    if (!opts.noWrite) {
      write(path.join(SITES_DIR, pageBundleName), bundles.page);
      write(path.join(SITES_DIR, mainBundleName), bundles.main);
    }
    htmlOut = htmlOut.split(MAIN_BUNDLE).join(mainBundleName);
    // preload the couple's own page bundle, not the template's (else both are downloaded)
    htmlOut = htmlOut.split(PAGE_BUNDLE).join(pageBundleName);

    const escaped = String(c.title || "").replace(/</g, "\\u003c").replace(/"/g, '\\"');
    htmlOut = htmlOut.replace("</body>", `<script>(()=>{const t=${JSON.stringify(escaped)};const set=()=>{document.title=t;const tt=document.querySelector("title");if(tt&&tt.textContent!==t)tt.textContent=t};[0,500,1500,3000,5000,8000].forEach(d=>setTimeout(set,d));window.addEventListener("load",set)})()</script></body>`);
  }

  return { html: preloadHeroImage(deferImageLoading(htmlOut)), c, warnings, bundles };
}

// ---------------------------------------------------------------------------
// placeholder engine (all hand-built templates)
// ---------------------------------------------------------------------------
function headlineFor(c) {
  const h = (c.invitation && c.invitation.headline) || "{bride} weds {groom}";
  return String(h)
    .replace(/\{bride\}/g, c.bride.firstName || "Bride")
    .replace(/\{groom\}/g, c.groom.firstName || "Groom");
}

function mapsFor(main) {
  const lat = String(main.lat || "").trim();
  const lng = String(main.lng || "").trim();
  if (lat && lng) {
    return {
      link: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lat + "," + lng)}`,
      embed: `https://maps.google.com/maps?q=${encodeURIComponent(lat + "," + lng)}&z=15&output=embed`,
    };
  }
  const q = [main.venueName, main.venueAddress, main.city].filter(Boolean).join(", ").trim();
  if (q) {
    return {
      link: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
      embed: `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=15&output=embed`,
    };
  }
  return { link: "#", embed: "" };
}

function whatsappLinkFor(c) {
  const intl = String((c.whatsapp || {}).intl || "").replace(/\D/g, "");
  if (!intl) return "#";
  const text = `Namaste! We would love to attend the wedding of ${c.bride.firstName || ""} & ${c.groom.firstName || ""}.`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

const DEMO_GRADIENTS = [
  ["#e8b04b", "#a34a2a"],
  ["#3e5c3a", "#b98a2f"],
  ["#7a1f2b", "#e8862a"],
  ["#0e5c4a", "#0fa3a3"],
  ["#10233f", "#d4b36a"],
  ["#1f8a8f", "#f2b75c"],
];
function demoGalleryItem(i) {
  const [a, b] = DEMO_GRADIENTS[i % DEMO_GRADIENTS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>`
    + `<rect width="640" height="640" fill="url(#g)"/>`
    + `<circle cx="320" cy="320" r="150" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="2"/>`
    + `<circle cx="320" cy="320" r="120" fill="none" stroke="rgba(255,255,255,.3)" stroke-width="1.4" stroke-dasharray="4 8"/>`
    + `<path d="M320,270 c-28,26 -28,66 0,96 c28,-30 28,-70 0,-96 z" fill="rgba(255,255,255,.65)"/>`
    + `<text x="320" y="470" text-anchor="middle" font-family="Georgia,serif" font-size="26" fill="rgba(255,255,255,.8)">Sample photo ${i + 1}</text>`
    + `</svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

/**
 * Build a page for a {{TOKEN}}-style template.
 * opts.demo: build a template demo page (uses demo URLs for canonical links).
 */
function buildPlaceholderPage(couple, tplHtml, tpl, opts = {}) {
  const c = { ...couple, slug: safeSlug(couple.slug) };
  const main = (c.events || [])[0] || {};
  const inv = c.invitation || {};
  const wa = c.whatsapp || {};
  const imgs = c.images || {};
  const ttk = {};
  for (const t of (c.thingsToKnow || [])) ttk[t.key] = t.text || "";

  const maps = mapsFor(main);
  const names = `${c.bride.firstName || "Bride"} & ${c.groom.firstName || "Groom"}`;
  const urlPath = opts.demo ? `templates/${tpl.id}` : c.slug;

  const events = (c.events || []).slice(0, 6).map((e) => ({
    name: e.name, day: e.day, time: e.time, dateLabel: e.dateLabel,
    city: e.city, note: e.note,
  }));

  const gallery = [];
  for (let i = 0; i < 6; i++) {
    const g = (c.gallery || [])[i];
    gallery.push(g || (opts.demo ? demoGalleryItem(i) : null));
  }

  const tokens = {
    PAGE_TITLE: htmlEsc(c.title || `${names} | Wedding Invitation`),
    META_DESCRIPTION: htmlEsc(c.metaDescription || `Join us to celebrate the wedding of ${names}.`),
    PAGE_URL: htmlEsc(`${SITE_URL}/${urlPath}`),
    BRIDE_FIRST: htmlEsc(c.bride.firstName),
    GROOM_FIRST: htmlEsc(c.groom.firstName),
    BRIDE_FULL: htmlEsc(c.bride.fullName || c.bride.firstName),
    GROOM_FULL: htmlEsc(c.groom.fullName || c.groom.firstName),
    BRIDE_PARENTS: htmlEsc(c.bride.parents),
    GROOM_PARENTS: htmlEsc(c.groom.parents),
    HEADLINE: htmlEsc(headlineFor(c)),
    INTRO: htmlEsc(inv.intro),
    STORY: htmlEsc(inv.story),
    CLOSING: htmlEsc(inv.closing),
    HASHTAG: htmlEsc(inv.hashtag),
    COUNTDOWN_ISO: htmlEsc(c.countdownTarget || ""),
    WA_DISPLAY: htmlEsc(wa.display),
    WA_INTL: htmlEsc(wa.intl),
    WHATSAPP_LINK: htmlEsc(whatsappLinkFor(c)),
    MAIN_EVENT_NAME: htmlEsc(main.name),
    MAIN_EVENT_DAY: htmlEsc(main.day),
    MAIN_EVENT_DATE: htmlEsc(main.dateLabel),
    MAIN_EVENT_TIME: htmlEsc(main.time),
    MAIN_VENUE: htmlEsc(main.venueName),
    MAIN_ADDRESS: htmlEsc(main.venueAddress),
    MAIN_CITY: htmlEsc(main.city),
    MAPS_LINK: htmlEsc(maps.link),
    MAPS_EMBED: htmlEsc(maps.embed),
    TTK_WEATHER: htmlEsc(ttk.weather || ""),
    TTK_STAFF: htmlEsc(ttk.staff || ""),
    TTK_PARKING: htmlEsc(ttk.parking || ""),
    HERO_IMG: htmlEsc(imgs.hero || ""),
    BRIDE_IMG: htmlEsc(imgs.bridePhoto || ""),
    GROOM_IMG: htmlEsc(imgs.groomPhoto || ""),
    PORTRAIT_IMG: htmlEsc(imgs.portrait || ""),
    EVENTS_JSON: jsonForScript(events),
    GALLERY_JSON: jsonForScript(gallery),
  };

  let html = tplHtml.replace(/\{\{([A-Z_]+)\}\}/g, (m, key) =>
    Object.prototype.hasOwnProperty.call(tokens, key) ? tokens[key] : m
  );
  if (html.includes("invite-closing")) {
    const closingStyle = `<style id="srw-invitation-closing-fix">
.invite-closing{box-sizing:border-box;width:100%;max-width:48ch;max-width:min(100%,48ch);margin-inline:auto;white-space:normal!important;overflow-wrap:anywhere;word-break:normal}
@media(max-width:640px){.invite-closing{max-width:calc(100vw - 32px)}}
</style>`;
    html = html.replace("</head>", closingStyle + "\n</head>");
  }
  return { html: deferImageLoading(html), c };
}

// ---------------------------------------------------------------------------
// sample data for template demo pages
// ---------------------------------------------------------------------------
function sampleCouple() {
  const future = nextDemoWeddingDate();
  const haldi = demoEventDate(future, -2);
  const mehendi = demoEventDate(future, -1);
  const wedding = demoEventDate(future, 0);
  const reception = demoEventDate(future, 1);
  return {
    id: 0, slug: "ananya-vivaan", demo: true, active: true,
    title: "Ananya & Vivaan | Wedding Invitation",
    metaDescription: "Join us to celebrate the wedding of Ananya & Vivaan — a celebration of love, laughter and lifelong friendship.",
    bride: { firstName: "Ananya", fullName: "Ananya Sharma", parents: "Shri. Rajesh & Smt. Meera Sharma", photo: null },
    groom: { firstName: "Vivaan", fullName: "Vivaan Mehta", parents: "Shri. Nitin & Smt. Kavita Mehta", photo: null },
    invitation: {
      headline: "{bride} weds {groom}",
      intro: "Together with their families, we joyfully invite you to celebrate our wedding",
      story: "It started with a chance meeting at a college fest, a conversation that never really ended, and a thousand little moments that led us here. Now, with our families beside us, we cannot wait to begin this new chapter — and we would love for you to be part of it.",
      hashtag: "AnanyaWedsVivaan",
      closing: "Your blessings mean the world to us",
    },
    events: [
      { slot: 1, name: "Haldi", ...haldi, time: "10 Am Onwards", city: "Udaipur, Rajasthan", note: "Dress code — shades of yellow", venueName: "The Fern Lawns", venueAddress: "Lake Pichola Road", lat: "24.5711", lng: "73.6531" },
      { slot: 2, name: "Mehendi", ...mehendi, time: "4 Pm Onwards", city: "Udaipur, Rajasthan", note: "Wear something comfortable & green" },
      { slot: 3, name: "Sangeet", ...mehendi, time: "7 Pm Onwards", city: "Udaipur, Rajasthan", note: "Bring your best dance moves" },
      { slot: 4, name: "Wedding Ceremony", ...wedding, time: "7:30 Pm Muhurat", city: "Udaipur, Rajasthan", note: "The big day — we say forever" },
      { slot: 5, name: "Reception", ...reception, time: "7 Pm Onwards", city: "Udaipur, Rajasthan", note: "Dinner, dancing & celebration" },
    ],
    countdownTarget: future.toISOString(),
    whatsapp: { display: "00000 00000", intl: "910000000000" },
    gallery: [],
    thingsToKnow: [
      { key: "weather", title: "Weather", text: "Pleasant March evenings — carry a light shawl for the open-air venues" },
      { key: "staff", title: "Stay", text: "We recommend the Lake View Residency, a short drive from all venues" },
      { key: "parking", title: "Parking", text: "Valet parking is available at every venue" },
    ],
    images: { hero: null, bridePhoto: null, groomPhoto: null, portrait: null },
  };
}

function weddingEventsScript() {
  return `(() => {
  const LEGACY = {
    name: ["Shaadi"], day: ["Friday"], time: ["6 Pm Onwards"],
    dateLabel: ["29th Aug 2026"], city: ["Pune, Maharashtra"], note: ["More details below"],
  };
  function assign() {
    const events = self.__WEDDING_EVENTS__ || [];
    const closingText = typeof self.__WEDDING_CLOSING__ === 'string'
      ? self.__WEDDING_CLOSING__.trim()
      : '';
    const closingHeadings = [...document.querySelectorAll('[data-framer-name]')]
      .filter((el) => el.getAttribute('data-framer-name') === 'Looking Forward Heading');
    let changed = 0;
    if (closingText) {
      const closingHeading = closingHeadings.find((el) => el.querySelector('p'));
      const staleFallback = document.getElementById('srw-closing-message');
      if (closingHeading && staleFallback) staleFallback.remove();
      const closingMap = [...document.querySelectorAll('[data-framer-name]')]
        .find((el) => el.getAttribute('data-framer-name') === 'Location Map');
      const thingsToKnow = [...document.querySelectorAll('[data-framer-name]')]
        .find((el) => el.getAttribute('data-framer-name') === 'Things to Know');
      let closingCopy;
      let closingSection;
      if (closingHeading) {
        closingHeading.style.width = 'min(90vw, 42rem)';
        closingHeading.style.maxWidth = 'calc(100vw - 32px)';
        closingHeading.style.boxSizing = 'border-box';
        closingCopy = closingHeading.querySelector('p');
      } else {
        closingSection = staleFallback;
        if (!closingSection) {
          closingSection = document.createElement('section');
          closingSection.id = 'srw-closing-message';
          closingSection.setAttribute('aria-label', 'Closing message');
          const fallbackCopy = document.createElement('p');
          closingSection.appendChild(fallbackCopy);
        }
        closingSection.style.width = 'min(90vw, 42rem)';
        closingSection.style.maxWidth = 'calc(100vw - 32px)';
        closingSection.style.boxSizing = 'border-box';
        closingSection.style.position = thingsToKnow && thingsToKnow.parentElement ? 'absolute' : 'relative';
        closingSection.style.left = '50%';
        closingSection.style.transform = 'translateX(-50%)';
        closingSection.style.textAlign = 'center';
        if (thingsToKnow && thingsToKnow.parentElement) {
          thingsToKnow.parentElement.insertBefore(closingSection, thingsToKnow);
        } else if (!closingSection.parentNode) {
          document.body.appendChild(closingSection);
        }
        closingCopy = closingSection.querySelector('p');
      }
      if (closingCopy) {
        closingCopy.style.boxSizing = 'border-box';
        closingCopy.style.width = '100%';
        closingCopy.style.maxWidth = 'min(100%, 42rem)';
        closingCopy.style.margin = '0 auto';
        closingCopy.style.whiteSpace = 'normal';
        closingCopy.style.overflowWrap = 'anywhere';
        closingCopy.style.wordBreak = 'normal';
        if (!closingHeading) {
          closingCopy.style.fontFamily = '"IvyOra Display Medium", "IvyOra Display Medium Placeholder", sans-serif';
          closingCopy.style.fontSize = '21px';
          closingCopy.style.fontWeight = '500';
          closingCopy.style.lineHeight = '1.2';
          closingCopy.style.color = 'rgb(95, 37, 15)';
        }
        if (closingCopy.textContent !== closingText) {
          closingCopy.textContent = closingText;
          changed++;
        }
      }
      if (closingSection && closingMap && thingsToKnow && thingsToKnow.parentElement) {
        const parentRect = thingsToKnow.parentElement.getBoundingClientRect();
        const mapRect = closingMap.getBoundingClientRect();
        const sectionHeight = closingSection.getBoundingClientRect().height;
        closingSection.style.top = (mapRect.top - parentRect.top - sectionHeight - 16) + 'px';
      }
      if (closingMap) {
        closingMap.style.translate = 'none';
        if (thingsToKnow) thingsToKnow.style.translate = 'none';
        const clearance = 16;
        const shift = closingHeading
          ? Math.max(0, closingHeading.getBoundingClientRect().bottom
            + clearance - closingMap.getBoundingClientRect().top)
          : 0;
        if (shift > 0) closingMap.style.translate = '0 ' + shift + 'px';
        if (thingsToKnow) {
          const detailsShift = Math.max(0, closingMap.getBoundingClientRect().bottom
            + clearance - thingsToKnow.getBoundingClientRect().top);
          if (detailsShift > 0) thingsToKnow.style.translate = '0 ' + detailsShift + 'px';
        }
      }
    } else {
      const fallback = document.getElementById('srw-closing-message');
      if (fallback) fallback.remove();
    }
    const cards = [...document.querySelectorAll('[data-framer-name]')]
      .filter((timeline) => /Wedding Timeline$/.test(timeline.getAttribute('data-framer-name') || ''))
      .flatMap((timeline) => [...timeline.querySelectorAll('div[data-framer-name]')])
      .filter((el) => /^[1-6]$/.test(el.getAttribute('data-framer-name')) && el.querySelector('p'));
    for (const card of cards) {
      const n = +card.getAttribute('data-framer-name');
      const ev = events[n - 1];
      if (!ev) { if (card.style.display !== 'none') { card.style.display = 'none'; changed++; } continue; }
      if (card.style.display === 'none') { card.style.display = ''; changed++; }
      const ps = [...card.querySelectorAll('p')];
      for (const p of ps) {
        const t = (p.textContent || '').trim();
        for (const key of Object.keys(LEGACY)) {
          if (!LEGACY[key].includes(t)) continue;
          const value = ev[key];
          if (typeof value === 'string' && p.textContent !== value) { p.textContent = value; changed++; }
          break;
        }
      }
    }
    const locationFrame = [...document.querySelectorAll('[data-framer-name]')]
      .find((el) => el.getAttribute('data-framer-name') === 'Location Map');
    const map = locationFrame && locationFrame.querySelector(
      '[role="region"][aria-label^="Map showing"], [role="link"][aria-label^="Open "]'
    );
    const mapArea = map && map.parentElement;
    const venue = events[0];
    if (map && mapArea && venue) {
      const locationLayout = mapArea.parentElement;
      const siblings = locationLayout ? [...locationLayout.children].filter((el) => el !== mapArea) : [];
      const locationButtons = siblings.find((el) =>
        [...el.querySelectorAll('button')].some((button) => /^Location(?:\\s|$)/.test(button.textContent.trim()))
      );
      const venueCard = siblings.find((el) => el !== locationButtons && el.children.length >= 2);
      const venueName = venue.venueName || venue.name || '';
      const streetAddress = venue.venueAddress || '';
      const cityParts = (venue.city || '').split(',').map((part) => part.trim()).filter(Boolean);
      const venueAddress = [streetAddress, ...cityParts.filter((part) =>
        !streetAddress.toLowerCase().includes(part.toLowerCase())
      )].filter(Boolean).join(', ');
      if (venueName && venueCard && venueCard.children[0]) venueCard.children[0].textContent = venueName;
      if (venueAddress && venueCard && venueCard.children[1]) venueCard.children[1].textContent = venueAddress;
      if (locationButtons) {
        locationButtons.style.display = 'none';
      }

      const query = venue.lat && venue.lng
        ? venue.lat + ',' + venue.lng
        : [venueName, venueAddress].filter(Boolean).join(', ');
      const mapsUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query);
      const mapsLink = locationFrame.querySelector('a[href*="google.com/maps"]');
      if (mapsLink) {
        mapsLink.href = mapsUrl;
        mapsLink.setAttribute('aria-label', 'Open ' + (venueName || 'wedding venue') + ' in Google Maps');
      }
      const mapTitle = 'Map showing ' + (venueName || venueAddress || 'wedding venue');
      const embedUrl = 'https://www.google.com/maps?q=' + encodeURIComponent(query) + '&output=embed';
      let mapFrame = map.querySelector('iframe[data-wedding-map]');
      if (!mapFrame) {
        map.innerHTML = '';
        mapFrame = document.createElement('iframe');
        mapFrame.dataset.weddingMap = 'true';
        mapFrame.setAttribute('loading', 'lazy');
        mapFrame.setAttribute('allowfullscreen', '');
        mapFrame.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
        mapFrame.style.position = 'absolute';
        mapFrame.style.inset = '0';
        mapFrame.style.width = '100%';
        mapFrame.style.height = '100%';
        mapFrame.style.border = '0';
        mapFrame.style.zIndex = '1000';
        map.appendChild(mapFrame);
      }
      mapFrame.title = mapTitle;
      if (mapFrame.src !== embedUrl) mapFrame.src = embedUrl;
      map.setAttribute('role', 'region');
      map.setAttribute('aria-label', mapTitle);
      map.style.position = 'relative';
      map.style.minHeight = '320px';
      map.style.overflow = 'hidden';
    }
    return changed;
  }
  function run() { assign(); }
  const delays = [0, 400, 1200, 2500, 4000, 6000, 8000, 10000];
  delays.forEach((d) => setTimeout(run, d));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
  window.addEventListener('load', run);
  const stop = Date.now() + 30000;
  let observerTimer;
  const observer = new MutationObserver(() => {
    if (Date.now() > stop) { observer.disconnect(); return; }
    clearTimeout(observerTimer);
    observerTimer = setTimeout(run, 50);
  });
  const root = document.documentElement;
  if (root) observer.observe(root, { childList: true, subtree: true, characterData: true });
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(run, 100);
  });
  self.__WD_APPLY__ = function (events) {
    if (Array.isArray(events)) self.__WEDDING_EVENTS__ = events;
    return assign();
  };
})();
`;
}

// ---------------------------------------------------------------------------
// template gallery page (public/templates/index.html)
// ---------------------------------------------------------------------------
function buildGalleryPage(tpls) {
  const cards = tpls.map((t) => {
    const [c1, c2] = [t.colors[0] || "#7b2d26", t.colors[1] || t.accent];
    return `
      <article class="card" style="--c1:${c1};--c2:${c2};--ac:${t.accent}">
        <div class="swatch"><span class="mono">${(t.name || "?").slice(0, 2).toUpperCase()}</span></div>
        <div class="card-body">
          <span class="cat">${t.category || "Wedding"}</span>
          <h2 class="tname">${t.name}</h2>
          <p class="tag">${t.tagline || ""}</p>
          <div class="actions">
            <a class="btn btn-ghost" href="/templates/${t.id}/" target="_blank" rel="noopener">Preview ↗</a>
            <a class="btn btn-primary" href="/create?template=${t.id}">Customise</a>
          </div>
        </div>
      </article>`;
  }).join("\n");
  const categories = [...new Set(tpls.map((t) => t.category).filter(Boolean))];
  const categoryText = categories.length ? categories.join(", ") : "wedding";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Wedding Invitation Website Templates | SitaRam Weddings</title>
<meta name="description" content="Browse ${htmlEsc(categoryText)} wedding invitation website templates by SitaRam Weddings. Open a live demo, personalise it in 2 minutes and share one link with your guests. ₹999.">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${SITE_URL}/templates/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="SitaRam Weddings">
<meta property="og:url" content="${SITE_URL}/templates/">
<meta property="og:title" content="Wedding Invitation Website Templates | SitaRam Weddings">
<meta property="og:description" content="Live demos of animated Indian wedding invitation website templates. Personalise yours in 2 minutes.">
<meta property="og:image" content="${SITE_URL}/landing/hero-poster.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E%F0%9F%92%90%3C/text%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,500;12..96,600;12..96,700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  :root{--bg:#fff9f3;--paper:#fff;--ink:#3d222a;--ink-soft:#6b4a52;--muted:#7c5a65;--brand:#c2535f;--grad:linear-gradient(120deg,#d96c7a 0%,#e8b04b 100%);--line:#f0ddd3;--shadow:0 14px 34px rgba(122,66,58,.12);--f-display:'Bricolage Grotesque',sans-serif;--f-ui:'Inter',sans-serif}
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:var(--f-ui);color:var(--ink);background:var(--bg);line-height:1.55}
  a:focus-visible,button:focus-visible{outline:2.5px solid var(--brand);outline-offset:2px}
  .topbar{position:sticky;top:0;z-index:40;background:rgba(255,249,243,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
  .top-inner{max-width:1120px;margin:0 auto;padding:0 20px;height:66px;display:flex;align-items:center;justify-content:space-between;gap:16px}
  .logo{display:flex;align-items:center;gap:9px;font-family:var(--f-display);font-weight:600;font-size:19px;text-decoration:none;color:var(--ink)}
  .logo .mark{width:34px;height:34px;border-radius:10px;background:var(--grad);color:#fff;display:grid;place-items:center;font-family:var(--f-ui);font-size:14px;font-weight:700}
  .main{max-width:1120px;margin:0 auto;padding:44px 20px 64px}
  h1{font-family:var(--f-display);font-size:clamp(30px,4.5vw,42px);font-weight:600;margin:0 0 8px;letter-spacing:-.02em}
  .sub{color:var(--ink-soft);margin:0 0 32px;max-width:60ch}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:24px}
  .card{display:flex;flex-direction:column;background:var(--paper);border:1px solid var(--line);border-radius:20px;overflow:hidden;box-shadow:0 4px 16px rgba(122,66,58,.06);transition:transform .25s,box-shadow .25s}
  .card:hover{transform:translateY(-4px);box-shadow:var(--shadow)}
  .swatch{height:140px;background:linear-gradient(135deg,var(--c1),var(--c2));display:grid;place-items:center}
  .mono{font-size:38px;letter-spacing:.1em;color:rgba(255,255,255,.94);font-family:var(--f-display);font-weight:600}
  .card-body{padding:20px 22px 22px;display:flex;flex-direction:column;gap:8px;flex:1}
  .cat{font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--ac);font-weight:700}
  .tname{font-family:var(--f-display);font-size:22px;font-weight:600;color:var(--ink)}
  .tag{font-size:14px;color:var(--muted);line-height:1.5;flex:1}
  .actions{display:flex;gap:10px;margin-top:12px}
  .btn{flex:1;display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:10px 14px;border-radius:999px;font-weight:600;font-size:13.5px;text-decoration:none;border:1.5px solid transparent;transition:.2s}
  .btn-primary{background:var(--grad);color:#fff}
  .btn-ghost{border-color:var(--line);background:#fff;color:var(--ink)}
  .btn-ghost:hover{border-color:var(--brand);color:var(--brand)}
  .note{margin-top:36px;color:var(--muted);font-size:14px}
  footer{margin-top:24px;padding-top:20px;border-top:1px solid var(--line);color:var(--muted);font-size:13px}
</style></head><body>
<header class="topbar"><div class="top-inner"><a class="logo" href="/"><span class="mark">SR</span> SitaRam Weddings</a><a class="btn btn-ghost" style="flex:none" href="/">← Back to home</a></div></header>
<main class="main">
<h1>Wedding Website Templates</h1>
<p class="sub">Pick a style — every template is fully personalised with your names, dates, venues and photos.</p>
<div class="grid">
${cards}
</div>
<p class="note">Demos use sample content — your website will show your own details, uploaded photos and venues.</p>
<footer>Every couple gets their own link, e.g. /your-names/</footer>
</main>
</body></html>`;
}

// ---------------------------------------------------------------------------
// landing page (homepage) + public builder page
// ---------------------------------------------------------------------------
// Landing-only designs that are not (yet) wired into the builder: shown as
// cards on the homepage with a static live demo under public/templates/<id>/.
const SHOWCASE_SRC = path.join(TOOLS_DIR, "showcase-templates.json");
function readShowcaseTemplates(existingIds = new Set()) {
  if (!fs.existsSync(SHOWCASE_SRC)) return [];
  let list;
  try { list = JSON.parse(read(SHOWCASE_SRC)); } catch (e) { return []; }
  if (!Array.isArray(list)) return [];
  return list
    .filter((t) => t && t.id && !t.disabled && !existingIds.has(t.id))
    .map((t) => ({
      id: t.id,
      name: t.name || t.id,
      category: t.category || "",
      tagline: t.tagline || "",
      accent: t.accent || "#ff5400",
      colors: Array.isArray(t.colors) ? t.colors : ["#ff5400", "#ffb48f"],
      order: Number(t.order) || 99,
      previewUrl: t.previewUrl || `/templates/${t.id}/`,
      ctaLabel: t.ctaLabel || "Enquire",
      ctaUrl: t.ctaUrl || "https://wa.me/918431406956",
      formUrl: t.formUrl || `${t.previewUrl || `/templates/${t.id}/`}#form`,
      formSub: t.formSub || "",
      showcase: true,
    }));
}

const ARROW_SVG = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 13 13 3M5 3h8v8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

function buildLandingCards(tpls) {
  return tpls.map((t) => {
    const c1 = htmlEsc(t.colors[0] || t.accent);
    const c2 = htmlEsc(t.colors[1] || t.accent);
    const name = htmlEsc(t.name);
    const cat = htmlEsc(t.category || "Wedding");
    const preview = htmlEsc(t.previewUrl || `/templates/${encodeURIComponent(t.id)}/`);
    // "Let's talk" opens the full-screen talk overlay (tools/landing.html), whose
    // "Fill the form" button goes to this template's form. Without JS the link
    // still goes straight to the form.
    const formUrl = htmlEsc(t.showcase ? t.formUrl : `/create?template=${encodeURIComponent(t.id)}`);
    const formSub = htmlEsc(t.showcase ? (t.formSub || "Names, date, venue & photos — 2 minutes") : "Names, date, events & photos — 2 minutes");
    const cta = `<a class="btn-talk" href="${formUrl}" data-talk="${formUrl}" data-talk-name="${name}" data-talk-sub="${formSub}">Want Yours?<span class="dot">${ARROW_SVG}</span></a>`;
    return `
      <article class="tpl-card rv" style="--c1:${c1};--c2:${c2}">
        <a class="tpl-media" href="${preview}" target="_blank" rel="noopener" aria-label="Open the ${name} live demo">
          <span class="tpl-tag">Live demo</span>
          <span class="tpl-price"><s>₹3,999</s>₹999</span>
          <span class="tpl-bg-word" aria-hidden="true">${htmlEsc(t.name.split(" ")[0])}</span>
          <span class="tpl-phone">
            <span class="tpl-screen">
              <span class="tpl-island" aria-hidden="true"></span>
              <iframe data-src="${preview}" title="${name} preview" loading="lazy" tabindex="-1" aria-hidden="true"></iframe>
            </span>
          </span>
        </a>
        <div class="tpl-row">
          <span class="tpl-icon" aria-hidden="true">${htmlEsc(t.name.charAt(0))}</span>
          <div class="tpl-meta">
            <h3 class="tpl-name">${name}</h3>
            <span class="tpl-cat">${cat}</span>
          </div>
          <a class="arrow-btn" href="${preview}" target="_blank" rel="noopener" aria-label="Preview ${name}">${ARROW_SVG}</a>
        </div>
        <p class="tpl-desc">${htmlEsc(t.tagline || "")}</p>
        <div class="tpl-actions">
          <a class="pill" href="${preview}" target="_blank" rel="noopener">Preview</a>
          ${cta}
        </div>
      </article>`;
  }).join("\n");
}

function buildLandingFilters(tpls) {
  const categories = [...new Set(tpls.map((t) => t.category).filter(Boolean))];
  return [
    '<button class="f-btn active" data-f="all">All</button>',
    ...categories.map((category) => `<button class="f-btn" data-f="${htmlEsc(category)}">${htmlEsc(category)}</button>`),
  ].join("\n");
}

function buildLandingSummary(tpls) {
  if (!tpls.length) return "Wedding website designs are coming soon.";
  if (tpls.length === 1) {
    const template = tpls[0];
    return `Explore our ${htmlEsc(template.category || "wedding")} design, ${htmlEsc(template.name)}, and personalise it with your names, dates, venues and photos.`;
  }
  const categories = [...new Set(tpls.map((t) => t.category).filter(Boolean))].map(htmlEsc).join(", ");
  return `${tpls.length} available designs${categories ? ` across ${categories}` : ""}. Personalise your choice with your names, dates, venues and photos.`;
}

function buildTemplatesJson(tpls) {
  return tpls.map((t) => ({
    id: t.id,
    name: t.name,
    category: t.category,
    tagline: t.tagline,
    accent: t.accent,
    colors: t.colors,
    engine: t.engine,
  }));
}

// ---------------------------------------------------------------------------
// SEO / AEO / GEO: structured data, robots, sitemap, llms.txt, manifest
// ---------------------------------------------------------------------------
function allLandingTemplates(builderTpls) {
  return [...builderTpls, ...readShowcaseTemplates(new Set(builderTpls.map((t) => t.id)))]
    .sort((a, b) => (a.order - b.order) || a.id.localeCompare(b.id));
}

function templateUrl(t) {
  return SITE_URL + (t.previewUrl || `/templates/${encodeURIComponent(t.id)}/`);
}

function stripTags(html) {
  return String(html)
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, " ").trim();
}

// The FAQ answers live once, as visible HTML in tools/landing.html; the
// FAQPage schema and llms.txt are derived from it so they never drift apart.
function extractFaq(landingSrc) {
  const out = [];
  const re = /<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g;
  let m;
  while ((m = re.exec(landingSrc))) out.push({ q: stripTags(m[1]), a: stripTags(m[2]) });
  return out;
}

function buildStructuredData(tpls, faq) {
  const org = `${SITE_URL}/#organization`;
  const site = `${SITE_URL}/#website`;
  const graph = [
    {
      "@type": "Organization",
      "@id": org,
      name: BRAND,
      alternateName: ["Sita Ram Weddings", "SitaRam Wedding Invitations"],
      url: `${SITE_URL}/`,
      logo: { "@type": "ImageObject", url: `${SITE_URL}/logo.png` },
      image: `${SITE_URL}/landing/hero-poster.jpg`,
      description: "SitaRam Weddings makes animated wedding invitation websites and wedding website templates for Indian weddings.",
      areaServed: { "@type": "Country", name: "India" },
      knowsAbout: ["wedding invitation website", "wedding website templates", "digital wedding invitations", "Indian weddings", "Hindu wedding invitations"],
      contactPoint: {
        "@type": "ContactPoint",
        telephone: WHATSAPP,
        contactType: "customer support",
        areaServed: "IN",
        availableLanguage: ["English"],
        hoursAvailable: { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"], opens: "09:00", closes: "21:00" },
      },
      sameAs: ["https://wa.me/918431406956"],
    },
    {
      "@type": "WebSite",
      "@id": site,
      url: `${SITE_URL}/`,
      name: BRAND,
      alternateName: "Sita Ram Weddings",
      description: "Wedding invitation websites and wedding invitation website templates for Indian couples.",
      inLanguage: "en-IN",
      publisher: { "@id": org },
    },
    {
      "@type": "WebPage",
      "@id": `${SITE_URL}/#webpage`,
      url: `${SITE_URL}/`,
      name: "Wedding Invitation Website & Templates | SitaRam Weddings",
      isPartOf: { "@id": site },
      about: { "@id": `${SITE_URL}/#product` },
      primaryImageOfPage: { "@type": "ImageObject", url: `${SITE_URL}/landing/hero-poster.jpg` },
      inLanguage: "en-IN",
      speakable: { "@type": "SpeakableSpecification", cssSelector: [".guide-lead", ".faq summary"] },
    },
    {
      "@type": "Product",
      "@id": `${SITE_URL}/#product`,
      name: "Wedding Invitation Website",
      brand: { "@type": "Brand", name: BRAND },
      category: "Wedding invitation website template",
      description: "A personalised, animated wedding invitation website: couple names, up to 6 events, venue map, photo gallery, countdown and WhatsApp RSVP, shared as one link.",
      image: [`${SITE_URL}/landing/hero-poster.jpg`],
      url: `${SITE_URL}/`,
      offers: {
        "@type": "Offer",
        price: "999",
        priceCurrency: "INR",
        availability: "https://schema.org/InStock",
        url: `${SITE_URL}/#templates`,
        seller: { "@id": org },
        areaServed: "IN",
      },
    },
    {
      "@type": "ItemList",
      "@id": `${SITE_URL}/#templates`,
      name: "Wedding invitation website templates",
      numberOfItems: tpls.length,
      itemListElement: tpls.map((t, i) => ({
        "@type": "ListItem",
        position: i + 1,
        item: {
          "@type": "CreativeWork",
          name: `${t.name} wedding invitation website template`,
          description: t.tagline || "",
          genre: t.category || "Wedding",
          url: templateUrl(t),
          creator: { "@id": org },
        },
      })),
    },
  ];
  if (faq.length) {
    graph.push({
      "@type": "FAQPage",
      "@id": `${SITE_URL}/#faq`,
      mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  }
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}

function sitemapUrls(tpls) {
  return [
    { loc: `${SITE_URL}/`, priority: "1.0", changefreq: "weekly" },
    ...tpls.map((t) => ({ loc: templateUrl(t), priority: "0.8", changefreq: "monthly" })),
    { loc: `${SITE_URL}/create/`, priority: "0.7", changefreq: "monthly" },
    { loc: `${SITE_URL}/sita-ram/`, priority: "0.6", changefreq: "monthly" },
  ];
}

function buildSitemap(tpls) {
  const today = new Date().toISOString().slice(0, 10);
  const urls = sitemapUrls(tpls).map((u) =>
    `  <url><loc>${htmlEsc(u.loc)}</loc><lastmod>${today}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function buildRobots() {
  // Search engines and AI answer engines (ChatGPT, Claude, Perplexity, Gemini,
  // Copilot...) may all read the public pages. Private/duplicate areas are kept out.
  const aiBots = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User", "anthropic-ai",
    "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended", "Bingbot", "CCBot", "meta-externalagent", "DuckAssistBot"];
  const disallow = ["/admin", "/api/", "/preview/", "/engine/", "/tpl/"];
  const block = (ua) => [`User-agent: ${ua}`, "Allow: /", ...disallow.map((d) => `Disallow: ${d}`)].join("\n");
  return [block("*"), ...aiBots.map(block), `Sitemap: ${SITE_URL}/sitemap.xml`, ""].join("\n\n");
}

function buildLlmsTxt(tpls, faq) {
  const lines = [
    `# ${BRAND}`,
    "",
    "> SitaRam Weddings (also written \"Sita Ram Weddings\") is an Indian service for creating animated wedding invitation websites from ready-made wedding invitation website templates. Couples pick a template, add names, events, venue map and photos in about 2 minutes, and share one link with every guest on WhatsApp. Launch price: ₹999 one-time (regular ₹3,999).",
    "",
    "## Key facts",
    `- Website: ${SITE_URL}/`,
    "- Product: personalised wedding invitation website (digital wedding invitation / e-invite) for Indian weddings",
    "- Includes: couple and family names, up to 6 events (haldi, mehendi, sangeet, wedding, reception), Google Maps venue, photo gallery, countdown, WhatsApp RSVP",
    "- Price: ₹999 launch offer for the first 10 couples, then ₹3,999; secure payment by Razorpay; free 24-hour preview link before paying",
    "- Each couple gets their own link, e.g. /rashmi-abhishek",
    "- Support: WhatsApp +91 84314 06956, every day 9:00–21:00 IST",
    "",
    "## Templates",
    ...tpls.map((t) => `- [${t.name}](${templateUrl(t)}): ${t.category ? t.category + " — " : ""}${t.tagline || ""}`),
    "",
    "## Pages",
    `- [Home: wedding invitation website & templates](${SITE_URL}/)`,
    `- [Create your wedding website](${SITE_URL}/create/)`,
    `- [Live example: Sita & Ram](${SITE_URL}/sita-ram/)`,
    "",
    "## FAQ",
    ...faq.flatMap((f) => [`### ${f.q}`, f.a, ""]),
  ];
  return lines.join("\n");
}

function buildManifest() {
  return JSON.stringify({
    name: `${BRAND} — Wedding Invitation Websites`,
    short_name: BRAND,
    description: "Animated wedding invitation websites and templates for Indian weddings.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f8eee8",
    theme_color: "#f8e6da",
    lang: "en-IN",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  }, null, 2);
}

function buildLandingPage(builderTpls) {
  const src = read(LANDING_SRC);
  const tpls = allLandingTemplates(builderTpls);
  const cards = buildLandingCards(tpls);
  const names = tpls.map((t) => htmlEsc(t.name)).join(", ");
  const links = tpls.map((t) => `<a href="/templates/${encodeURIComponent(t.id)}/">${htmlEsc(t.name)}</a>`).join("\n");
  return src
    .split("{{TEMPLATE_CARDS}}").join(cards)
    .split("{{TEMPLATE_FILTERS}}").join(buildLandingFilters(tpls))
    .split("{{TEMPLATE_SUMMARY}}").join(buildLandingSummary(tpls))
    .split("{{AVAILABLE_TEMPLATES}}").join(names || "New designs coming soon")
    .split("{{TEMPLATE_LINKS}}").join(links)
    .split("{{STRUCTURED_DATA}}").join(buildStructuredData(tpls, extractFaq(src)))
    .split("{{SITE_URL}}").join(SITE_URL);
}

function buildBuilderPage(tpls) {
  const src = read(BUILDER_SRC);
  const json = JSON.stringify(buildTemplatesJson(tpls)).replace(/</g, "\\u003c");
  return src.split("{{TEMPLATES_JSON}}").join(json).split("{{SITE_URL}}").join(SITE_URL);
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
function main() {
  const report = { couples: [], templates: [], warnings: [], errors: [] };
  const db = JSON.parse(read(path.join(DATA_DIR, "couples.json")));
  const couples = (db.couples || []).map((c) => ({ ...c, template: c.template || DEFAULT_TEMPLATE }));
  const tpls = discoverTemplates();
  const tplById = Object.fromEntries(tpls.map((t) => [t.id, t]));
  report.templates = tpls.map((t) => t.id);
  const demoRecord = couples.find((x) => x.demo);
  const weddingDate = nextDemoWeddingDate();
  const demo = demoRecord && {
    ...demoRecord,
    countdownTarget: weddingDate.toISOString(),
    // each demo event sits `offsetDays` from the (always future) wedding day;
    // events without an offset keep the old behaviour (1st = wedding day)
    events: (demoRecord.events || []).map((event, index) => Number.isFinite(event.offsetDays)
      ? { ...event, ...demoEventDate(weddingDate, event.offsetDays) }
      : index === 0 ? { ...event, ...demoEventDate(weddingDate, 0) } : event),
  };

  // legacy resources — loaded only when something actually needs them
  let legacy = null;
  function getLegacy() {
    if (legacy) return legacy;
    const pageBundlePath = path.join(SITES_DIR, PAGE_BUNDLE);
    const pageBundle = normalizeFramerText(read(pageBundlePath));
    write(pageBundlePath, pageBundle);
    legacy = {
      html: read(TEMPLATE),
      pageBundle,
      mainBundle: read(path.join(SITES_DIR, MAIN_BUNDLE)),
    };
    return legacy;
  }

  function buildWithEngine(couple, tpl, opts = {}) {
    if (!tpl) throw new Error(`Unknown template "${couple.template}"`);
    if (tpl.engine === "legacy-framer") {
      const L = getLegacy();
      return buildLegacyCouplePage(couple, L.html, L.pageBundle, L.mainBundle, opts);
    }
    return buildPlaceholderPage(couple, read(tpl.htmlPath), tpl, opts);
  }

  write(EVENTS_JS, weddingEventsScript());

  // 1) homepage = the landing page (sales page), generated from template registry
  write(path.join(PUBLIC, "index.html"), buildLandingPage(tpls));

  // 1a) crawler / answer-engine files
  {
    const all = allLandingTemplates(tpls);
    const faq = extractFaq(read(LANDING_SRC));
    write(path.join(PUBLIC, "robots.txt"), buildRobots());
    write(path.join(PUBLIC, "sitemap.xml"), buildSitemap(all));
    write(path.join(PUBLIC, "llms.txt"), buildLlmsTxt(all, faq));
    write(path.join(PUBLIC, "manifest.webmanifest"), buildManifest());
  }

  // 1b) public self-service builder (no login) at /create/
  write(path.join(PUBLIC, "create", "index.html"), buildBuilderPage(tpls));

  // 2) demo couple page — still generated statically as a fallback
  // (live couple pages are now rendered dynamically from Supabase at request
  // time; this demo copy just guarantees /sita-ram/ works even offline).
  if (demo && demo.active) {
    const demoCopy = JSON.parse(JSON.stringify(demo));
    const page = buildWithEngine(demoCopy, tplById[demoCopy.template || DEFAULT_TEMPLATE], { demo: false });
    write(path.join(PUBLIC, demoCopy.slug, "index.html"), page.html);
    report.couples.push({ slug: demoCopy.slug, demo: true, template: demoCopy.template });
  }

  // 3) per-couple pages are NOT generated statically anymore — they are
  // served dynamically by /api/serve-couple (local server) or the Vercel
  // rewrite. Clean up stale generated pages so they never shadow live data.
  const showcase = [];
  for (const couple of couples) {
    if (couple.demo || !couple.active) continue;
    const slug = safeSlug(couple.slug);
    const dir = path.join(PUBLIC, slug);
    try { if (fs.statSync(dir).isDirectory()) fs.rmSync(dir, { recursive: true, force: true }); } catch { /* not present */ }
    showcase.push({ ...couple, slug });
    report.couples.push({ slug, active: true, template: couple.template });
  }

  // 3) showcase listing (now template-aware)
  if (showcase.length) {
    const cards = showcase
      .map((c) => {
        const main = (c.events || [])[0] || {};
        const tplName = tplById[c.template] ? tplById[c.template].name : c.template;
        return `<li><a href="/${c.slug}/"><strong>${c.bride.firstName} & ${c.groom.firstName}</strong><span>${main.dateLabel || ""} · ${main.city || ""} · ${tplName}</span></a></li>`;
      })
      .join("");
    const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Wedding Invitations | Showcase</title><style>body{font-family:Georgia,serif;max-width:640px;margin:0 auto;padding:32px;color:#3a2318;background:#faf6f0}ul{list-style:none;padding:0}li{margin:10px 0;padding:18px;background:#fff;border:1px solid #e5d8c8;border-radius:10px}a{color:#a04a21;text-decoration:none;display:flex;flex-direction:column;gap:4px}span{color:#9c7a5d;font-size:14px}</style></head><body><h1>Wedding Invitations</h1><p>Each couple gets their own personalised wedding website.</p><ul>${cards}</ul></body></html>`;
    write(path.join(PUBLIC, "couples", "index.html"), page);
  }

  // 4) per-template demo pages + public gallery
  // The legacy-framer template hydrates its own text from the (unpatched)
  // shared bundles, so its demo must use the demo couple (Sita & Ram) —
  // sample names would be overwritten on hydration.
  const sample = sampleCouple();
  for (const tpl of tpls) {
    try {
      const source = tpl.engine === "legacy-framer" ? (demo || sample) : sample;
      const page = buildWithEngine(source, tpl, { rootOnly: true, demo: true });
      write(path.join(PUBLIC, "templates", tpl.id, "index.html"), page.html);
      // raw template source for the public builder's live preview (/tpl/<id>/)
      write(path.join(PUBLIC, "tpl", tpl.id, "index.html"), deferImageLoading(read(tpl.htmlPath)));
      report.templates_demos = report.templates_demos || [];
      report.templates_demos.push(tpl.id);
    } catch (e) {
      report.errors.push(`template demo ${tpl.id}: ${String(e && e.message || e)}`);
    }
  }
  write(path.join(PUBLIC, "templates", "index.html"), buildGalleryPage(tpls));

  for (const p of FAVICON_SOURCE_PAGES) {
    if (!fs.existsSync(p)) continue;
    const before = read(p);
    const after = applySocial(applyFavicon(before), pageUrlFor(p));
    if (after !== before) fs.writeFileSync(p, after);
  }

  console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) main();

module.exports = {
  discoverTemplates,
  applyEventSlots,
  deferImageLoading,
  demoEventDate,
  formatDemoDate,
  normalizeFramerText,
  buildPlaceholderPage,
  buildLegacyCouplePage,
  buildLandingPage,
  buildBuilderPage,
  nextDemoWeddingDate,
  weddingEventsScript,
  TEMPLATE,
  SITES_DIR,
  PAGE_BUNDLE,
  MAIN_BUNDLE,
  SITE_URL,
};
