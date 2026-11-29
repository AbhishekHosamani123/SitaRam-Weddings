/**
 * Legacy-framer (ram-mandir) couple-page build engine for Cloudflare Workers.
 *
 * Pure string-transform port of tools/build.js (buildLegacyCouplePage and its
 * rule helpers). No fs/path — template sources are passed in by the caller,
 * which fetches them from the ASSETS binding.
 */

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

function applyNames(src, c) {
  let out = src;
  const b = c.bride.firstName, g = c.groom.firstName;
  out = out.split("`Sita`").join("`" + b + "`").split(">Sita<").join(">" + b + "<");
  out = out.split("`Ram`").join("`" + g + "`").split(">Ram<").join(">" + g + "<");
  return out;
}

function applyLayerNames(src, c) {
  let out = src;
  for (const dash of [" — ", "â€” "]) {
    out = out.split(dash + "Sita").join(dash + c.bride.firstName);
    out = out.split(dash + "Ram").join(dash + c.groom.firstName);
  }
  return out;
}

function applyParents(src, parents) {
  let out = src;
  if (!parents) return out;
  out = out.split("Shri. Rajmani Pathak &amp; Smt. Ambika Pathak").join(parents.replace(/&/g, "&amp;"));
  out = out.split("Shri. Rajmani Pathak & Smt. Ambika Pathak").join(parents);
  return out;
}

// ---------------------------------------------------------------------------
// event slot engine (legacy-framer only)
// ---------------------------------------------------------------------------
const CARD_NAME_RE = /<div class="framer-[a-z0-9]+" data-framer-name="([1-6])" style="will-change:transform/g;
const CARD_MAX_LEN = 7000;

function applyEventSlots(html, events) {
  const slots = (events || []).slice(0, 6);
  const found = [];
  const re = new RegExp(CARD_NAME_RE.source, "g");
  let m;
  while ((m = re.exec(html))) found.push({ slot: +m[1], start: m.index });

  for (let i = found.length - 1; i >= 0; i--) {
    const { slot, start } = found[i];
    const ev = slots[slot - 1];
    const end = Math.min(html.length, start + CARD_MAX_LEN);
    let seg = html.slice(start, end);

    if (!ev) {
      seg = seg.replace("style=\"will-change:transform", "style=\"display:none!important;will-change:transform");
    } else {
      const pairs = [
        ["Shaadi", ev.name || "Shaadi"],
        ["Friday", ev.day || "Friday"],
        ["6 Pm Onwards", ev.time || "6 Pm Onwards"],
        ["29th Aug 2026", ev.dateLabel || "29th Aug 2026"],
        ["Pune, Maharashtra", ev.city || "Pune, Maharashtra"],
        ["More details below", ev.note || "More details below"],
      ];
      for (const [from, to] of pairs) seg = seg.split(from).join(to);
    }
    html = html.slice(0, start) + seg + html.slice(end);
  }
  return html;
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
  if (main.lat && main.lng) {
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
  hero: ["fXdVaVM1Iocp7HSsFNQd7A9zHrw.webp"],
  bridePhoto: [],
  groomPhoto: [],
  portrait: ["nGPy0RPGbGwAd8w8op4XKveKWM.webp"],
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
  (c.gallery || []).forEach((g, i) => {
    const token = GALLERY_TOKENS[i];
    if (!g || !token) return;
    const rel = /^https?:\/\//.test(g) ? g : g.replace(/^\/mirror\/framerusercontent\.com\/images\//, "");
    r.push([token, rel]);
  });
  return r;
}

function rsvpRules(c) {
  const events = (c.events || []).slice(0, 6).map((e) => e.name).filter(Boolean);
  if (!events.length) return [];
  const safe = events.map((n) => "`" + String(n).replace(/`/g, "'") + "`").join(",");
  return [[RSVP_EVENTS, "eventOptions:[" + safe + "]"]];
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

  // 1) HTML: base rules → event slots → names/parents/layers
  let html = applyRules(templateHtml, rules);
  html = applyEventSlots(html, c.events);
  html = applyNames(html, c);
  html = applyLayerNames(html, c);
  html = applyParents(html, c.groom.parents);
  html = fixSubstitutedImages(html);

  // 2) page bundle
  let pageBundle = applyRules(pageBundleSrc, [...metaRules(c, siteUrl), ...rules, ...rsvpRules(c)]);
  pageBundle = applyNames(pageBundle, c);
  pageBundle = applyLayerNames(pageBundle, c);
  pageBundle = applyParents(pageBundle, c.groom.parents);
  pageBundle = fixSubstitutedImages(pageBundle);
  if (c.invitation && c.invitation.story && !opts.rootOnly) {
    const anchor = "Our hearts are full";
    const esc = anchor.replace(/[.*+?${}()|[\]\\]/g, "\\$&");
    const re = new RegExp("text:`[^`]*?" + esc + "[^`]*`", "g");
    pageBundle = pageBundle.replace(re, "text:`" + c.invitation.story + "`");
  }
  pageBundle = normalizeFramerText(pageBundle);

  // 3) sharing script + per-couple event config
  const eventsJson = JSON.stringify((c.events || []).slice(0, 6).map((e) => ({
    name: e.name, day: e.day, time: e.time, dateLabel: e.dateLabel,
    city: e.city, note: e.note, venueName: e.venueName, venueAddress: e.venueAddress,
    lat: e.lat, lng: e.lng,
  }))).replace(/</g, "\\u003c");
  const closingJson = JSON.stringify(String((c.invitation || {}).closing || "")).replace(/</g, "\\u003c");
  const inline = `<script>window.__WEDDING_EVENTS__=${eventsJson};window.__WEDDING_CLOSING__=${closingJson};</script>
<script src="/mirror/framerusercontent.com/js/wedding-events-v10.js?v=10"></script>`;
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

    const escaped = String(c.title || "").replace(/</g, "\\u003c").replace(/"/g, '\\"');
    htmlOut = htmlOut.replace("</body>", `<script>(()=>{const t=${JSON.stringify(escaped)};const set=()=>{document.title=t;const tt=document.querySelector("title");if(tt&&tt.textContent!==t)tt.textContent=t};[0,500,1500,3000,5000,8000].forEach(d=>setTimeout(set,d));window.addEventListener("load",set)})()</script></body>`);
  }

  return { html: deferImageLoading(htmlOut), c, warnings, bundles };
}
