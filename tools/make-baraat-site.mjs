#!/usr/bin/env node
/**
 * Build one couple's Baraat website from the Baraat template demo.
 *
 *   node tools/make-baraat-site.mjs tools/baraat-sites/<slug>.json
 *
 * Reads  public/templates/baraat/index.html   (the template — never modified)
 * Writes public/<slug>/index.html              (the couple's page)
 *
 * Put the couple's files next to it first:
 *   public/<slug>/photos/   groom-1/2, bride-1/2, frames-1..10 (.webp)
 *   public/<slug>/media/    hero.mp4, hero-720.mp4, hero-poster.jpg, og.jpg
 *                           (or hero-v2.mp4 ... when "mediaVersion": 2)
 *                           (hero video with their names on the signs:
 *                            tools/rename_signs.py)
 *
 * The template's shared CSS/JS/fonts are loaded from /templates/baraat/assets/,
 * so the couple's folder holds only their own photos and video. The worker
 * serves static files before looking up Supabase couples, so /<slug>/ is this page.
 * Every replacement must match, otherwise the script stops: a template change
 * can never ship a half-personalised page.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://sita.ramweddings.workers.dev";
const TEMPLATE = path.join(ROOT, "public/templates/baraat/index.html");

const cfgPath = process.argv[2];
if (!cfgPath) {
  console.error("usage: node tools/make-baraat-site.mjs tools/baraat-sites/<slug>.json");
  process.exit(1);
}
const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
const slug = cfg.slug;
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug || "")) throw new Error("bad slug: " + slug);
const outDir = path.join(ROOT, "public", slug);
const base = `/${slug}/`;
const url = SITE + base;

// ---------- values ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const [Y, M, D] = cfg.date.split("-").map(Number);
const dt = new Date(Date.UTC(Y, M - 1, D));
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const day = String(D).padStart(2, "0");
const monShort = MONTHS[M - 1].slice(0, 3);
const monthLong = MONTHS[M - 1];
const weekday = DAYS[dt.getUTCDay()];
const groom = cfg.groom.trim();
const bride = cfg.bride.trim();
const couple = `${groom} & ${bride}`;
const prettyDate = `${D} ${monthLong} ${Y}`;
const title = `${couple} | ${prettyDate}`;
const desc = `${groom} and ${bride} are getting married on ${weekday}, ${prettyDate} at ${cfg.venue.name}. Join us for the celebration!`;
const photo = (f) => `${base}photos/${f}`;
// bump "mediaVersion" in the JSON when the video / poster are re-made, so browsers
// and the CDN fetch the new files instead of a cached copy
const mv = cfg.mediaVersion ? `-v${cfg.mediaVersion}` : "";
const MEDIA = { hero: `hero${mv}.mp4`, hero720: `hero-720${mv}.mp4`, poster: `hero-poster${mv}.jpg`, og: `og${mv}.jpg` };
for (const f of [...cfg.photos.groom, ...cfg.photos.bride, ...cfg.photos.frames]) {
  if (!fs.existsSync(path.join(outDir, "photos", f))) throw new Error("missing photo " + f);
}
for (const f of Object.values(MEDIA)) {
  if (!fs.existsSync(path.join(outDir, "media", f))) throw new Error("missing media/" + f);
}

let html = fs.readFileSync(TEMPLATE, "utf8");

/** replace `find` (string or RegExp) exactly `times` times (default: at least once) */
function sub(find, repl, times) {
  let n = 0;
  if (typeof find === "string") {
    const parts = html.split(find);
    n = parts.length - 1;
    html = parts.join(typeof repl === "function" ? repl() : repl);
  } else {
    html = html.replace(find, (...a) => { n++; return typeof repl === "function" ? repl(...a) : repl; });
  }
  if (n === 0 || (times != null && n !== times)) {
    throw new Error(`expected ${times ?? ">=1"} match(es) for ${String(find).slice(0, 80)}, got ${n}`);
  }
}

// ---------- head: title, description, social preview ----------
sub("<title>Baraat | SitaRam Weddings template demo</title>", `<title>${esc(title)}</title>`, 1);
sub(/content="Baraat \| SitaRam Weddings template demo"/g, `content="${esc(title)}"`);
sub(/content="A playful illustrated wedding invitation website by SitaRam Weddings\."/g, `content="${esc(desc)}"`);
sub(`content="${SITE}/templates/baraat/"`, `content="${url}"`, 1);
sub(/content="https:\/\/sita\.ramweddings\.workers\.dev\/og-image\.jpg"/g, `content="${url}media/${MEDIA.og}"`);
sub(/<meta property="og:image:alt" content="[^"]*"/, `<meta property="og:image:alt" content="${esc(couple)} — wedding invitation"`, 1);

// ---------- shared template assets come from the template folder ----------
// (the couple's own hero video / poster are swapped in below)
sub(/(["( ])assets\//g, (_, p) => `${p}/templates/baraat/assets/`);
sub(/\/templates\/baraat\/assets\/media\/hero-poster-sitaram\.jpg/g, `${base}media/${MEDIA.poster}`);
sub("/templates/baraat/assets/media/wedding-hero-sitaram-720.mp4", `${base}media/${MEDIA.hero720}`, 1);
sub(/\/templates\/baraat\/assets\/media\/wedding-hero-sitaram\.mp4/g, `${base}media/${MEDIA.hero}`);
// the logo links home to the couple's page, not the template folder
sub('href="./" aria-current="page" class="navbar-logo', `href="${base}" aria-current="page" class="navbar-logo`, 1);

// ---------- "Just the two of us": the groom and the bride ----------
const card = (match, who, name, imgs) => {
  if (!html.includes(match)) throw new Error("project card not found: " + match);
  return { who, name, imgs };
};
const cards = [
  card("work/bagel-bar.html", "The groom", groom, cfg.photos.groom),
  card("work/heygluco.html", "The bride", bride, cfg.photos.bride),
];
sub(/<a href="work\/(bagel-bar|heygluco)\.html" class="project-card w-inline-block">([\s\S]*?)<\/a><\/div>/g, (m, which, inner) => {
  const c = cards[which === "bagel-bar" ? 0 : 1];
  const [main, hover] = [c.imgs[0], c.imgs[1] || c.imgs[0]];
  let s = inner;
  // hover image first, main image second (template order)
  s = s.replace(/<img decoding="async" src="[^"]*"([^>]*?)class="project-img-hover"\/>/, `<img decoding="async" src="${photo(hover)}" loading="lazy" alt="${esc(c.name)}" class="project-img-hover"/>`);
  s = s.replace(/<img decoding="async" src="[^"]*"([^>]*?)class="project-img"\/>/, `<img decoding="async" src="${photo(main)}" loading="lazy" alt="${esc(c.name)} — ${c.who.toLowerCase()}" class="project-img"/>`);
  s = s.replace(/<div class="project-logo">[\s\S]*?<\/div>/, '<div class="project-logo"></div>');
  s = s.replace(/<div class="project-name-text">[^<]*<\/div>/, `<div class="project-name-text">${esc(c.name.toUpperCase())}</div>`);
  s = s.replace(/<div class="project-detail-text">[^<]*<\/div>/, `<div class="project-detail-text">${c.who}</div>`);
  if (!s.includes(photo(main)) || !s.includes(esc(c.name.toUpperCase()))) throw new Error("project card not personalised");
  return `<a href="#" class="project-card w-inline-block" onclick="return false">${s}</a></div>`;
}, 2);

// ---------- "Our favourite frames": their 10 photos ----------
let fi = 0;
sub(/<img decoding="async" src="https:\/\/cdn\.prod\.website-files\.com\/[^"]*" loading="lazy" sizes="[^"]*" srcset="[^"]*" alt="" class="moodboard-img">/g, () => {
  const f = cfg.photos.frames[fi % cfg.photos.frames.length];
  fi++;
  return `<img decoding="async" src="${photo(f)}" loading="lazy" alt="${esc(couple)}" class="moodboard-img">`;
});
if (fi < 10) throw new Error("expected 10 frames, replaced " + fi);

// ---------- section labels left over from the original studio template ----------
sub('<div class="section-about-text">Featured Projects</div>', '<div class="section-about-text">The happy couple</div>', 1);
sub('<div class="section-about-text">Our Services</div>', '<div class="section-about-text">Our journey</div>', 1);
sub(/<div class="section-about-text">TESTIMONIALS<\/div>/, '<div class="section-about-text">With love</div>', 1);
sub(/APPARENTLY, THEY LIKE US/g, "A FEW WORDS FROM US");

// ---------- save the date (scratch card) ----------
sub('aria-label="24 February 2027"', `aria-label="${D} ${monthLong} ${Y}"`, 1);
sub('<span class="sr-day">24</span>', `<span class="sr-day">${day}</span>`, 1);
sub('<span class="sr-month">Feb</span><span class="sr-year">2027</span>', `<span class="sr-month">${monShort}</span><span class="sr-year">${Y}</span>`, 1);
sub(/(<div class="sr-weekday">[\s\S]*?<span>)Wednesday(<\/span>)/, (_, a, b) => a + weekday + b, 1);

// ---------- the four cards next to the scratch card: words from the couple ----------
const notes = [
  { h: "Two families, one celebration", img: cfg.photos.groom[0], name: groom, role: "The groom",
    p: "We can't wait to celebrate the start of forever with the people we love most. Your presence will make our day complete." },
  { h: "Bring your best dance moves", img: cfg.photos.bride[0], name: bride, role: "The bride",
    p: "There will be music, laughter, good food and a whole lot of dancing. Come ready to celebrate with us!" },
  { h: "Save the date", img: cfg.photos.frames[4] || cfg.photos.bride[1] || cfg.photos.bride[0], name: couple, role: prettyDate,
    p: `Mark your calendar for ${weekday}, ${prettyDate} at ${cfg.venue.name}. We'll see you there!` },
  { h: "With love and blessings", img: cfg.photos.groom[1] || cfg.photos.groom[0], name: couple, role: cfg.venue.name,
    p: "Your blessings mean the world to us. Thank you for being part of our story." },
];
let ni = 0;
sub(/<div class="testimonial-card"><div class="testimonial-heading">[\s\S]*?<\/p><\/div>/g, (m) => {
  const n = notes[ni++];
  if (!n) throw new Error("more testimonial cards than notes");
  return m
    .replace(/<div class="testimonial-heading">[\s\S]*?<\/div>/, `<div class="testimonial-heading">${esc(n.h)}</div>`)
    .replace(/<img decoding="async" src="[^"]*"[^>]*class="image"\/>/, `<img decoding="async" src="${photo(n.img)}" loading="lazy" alt="${esc(n.name)}" class="image" style="object-fit:cover"/>`)
    .replace(/<div class="testimonial-pfp-name">[^<]*<\/div>/, `<div class="testimonial-pfp-name">${esc(n.name)}</div>`)
    .replace(/<div class="testimonial-pfp-designation">[^<]*<\/div>/, `<div class="testimonial-pfp-designation">${esc(n.role)}</div>`)
    .replace(/<p class="testimonial-card-para">[\s\S]*?<\/p>/, `<p class="testimonial-card-para">${esc(n.p)}</p>`);
});
if (ni !== 4) throw new Error("expected 4 testimonial cards, got " + ni);

// ---------- venue ----------
sub('data-venue-name="The Grand Wedding Venue"', `data-venue-name="${esc(cfg.venue.name)}"`, 1);
sub('data-venue-address="Koregaon Park, Pune, Maharashtra"', `data-venue-address="${esc(cfg.venue.address)}"`, 1);
sub('data-venue-query="Koregaon Park, Pune, Maharashtra"', `data-venue-query="${esc(cfg.venue.query || cfg.venue.address)}"`, 1);
sub('>The Grand Wedding Venue</h3>', `>${esc(cfg.venue.name)}</h3>`, 1);
sub('<span data-venue-field="address">Koregaon Park, Pune, Maharashtra</span>', `<span data-venue-field="address">${esc(cfg.venue.address)}</span>`, 1);
const q = encodeURIComponent(cfg.venue.query || cfg.venue.address);
sub(/Koregaon%20Park%2C%20Pune%2C%20Maharashtra/g, q);
sub('<div class="venue-detail-value">24 Feb 2027</div>', `<div class="venue-detail-value">${D} ${monShort} ${Y}</div>`, 1);
sub('<div class="venue-detail-value">Wednesday</div>', `<div class="venue-detail-value">${weekday}</div>`, 1);
sub('<span class="venue-map-stamp-day">24</span>', `<span class="venue-map-stamp-day">${day}</span>`, 1);
sub('<span class="venue-map-stamp-month">Feb 2027</span>', `<span class="venue-map-stamp-month">${monShort} ${Y}</span>`, 1);

// ---------- nothing from the demo may survive ----------
// (checked in the visible markup only: scripts/styles keep code names like onTwo26Ready)
const visible = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, "");
for (const left of ["24 Feb", "2027", "Koregaon", "Bagel", "HeyGluco", "Two26", "Luiza", "Monica Tantu", "template demo", "hero-poster-sitaram", "wedding-hero-sitaram"]) {
  if (visible.includes(left)) {
    const i = visible.indexOf(left);
    throw new Error(`demo text "${left}" still present: …${visible.slice(Math.max(0, i - 80), i + 80).replace(/\s+/g, " ")}…`);
  }
}

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "index.html"), html);
console.log(`wrote public/${slug}/index.html → ${url}`);
console.log(`  ${couple} · ${weekday}, ${prettyDate} · ${cfg.venue.name}`);
