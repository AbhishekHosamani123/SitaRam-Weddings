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
import { renderBaraatPage } from "../worker/lib/baraat-render.mjs";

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

const html = renderBaraatPage(fs.readFileSync(TEMPLATE, "utf8"), {
  groom: cfg.groom,
  bride: cfg.bride,
  date: cfg.date,
  venue: cfg.venue,
  about: cfg.about,
  tags: cfg.tags,
  photos: { groom: cfg.photos.groom.map(photo), bride: cfg.photos.bride.map(photo), frames: cfg.photos.frames.map(photo) },
  media: Object.fromEntries(Object.entries(MEDIA).map(([k, f]) => [k, (k === "og" ? url : base) + "media/" + f])),
  pageUrl: url,
  homeHref: base,
});

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "index.html"), html);
console.log(`wrote public/${slug}/index.html → ${url}`);
console.log(`  ${cfg.groom} & ${cfg.bride} · ${cfg.date} · ${cfg.venue.name}`);
