/**
 * Personalise the Baraat template demo for one couple. Pure string work (no
 * file system), shared by:
 *   - tools/make-baraat-site.mjs  (static pages under public/<slug>/)
 *   - worker.mjs                  (Supabase previews and paid Baraat sites)
 *
 * renderBaraatPage(templateHtml, cfg) -> html
 *
 * cfg = {
 *   groom, bride,                       first names
 *   date: "YYYY-MM-DD",
 *   venue: { name, address, query? },
 *   about?: string,                     "Just the two of us" paragraph
 *   tags?: [string, string, string],    the three hero pills
 *   photos: { groom: [url, url?], bride: [url, url?], frames: [url, ...] },
 *   media?: { hero, hero720, poster, og } | null   null = keep the sample video
 *   pageUrl: absolute URL of the page   (og:url)
 *   homeHref: logo link                 (e.g. "/ayush-mouli/")
 * }
 *
 * Every replacement must match, otherwise this throws: a template change can
 * never ship a half-personalised page.
 */

const SITE = "https://sita.ramweddings.workers.dev";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function renderBaraatPage(templateHtml, cfg) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(cfg.date || ""));
  if (!m) throw new Error("bad wedding date: " + cfg.date);
  const [Y, M, D] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(Y, M - 1, D));
  const day = String(D).padStart(2, "0");
  const monthLong = MONTHS[M - 1];
  const monShort = monthLong.slice(0, 3);
  const weekday = DAYS[dt.getUTCDay()];
  const groom = String(cfg.groom || "").trim();
  const bride = String(cfg.bride || "").trim();
  if (!groom || !bride) throw new Error("both names are required");
  const venue = cfg.venue || {};
  const venueName = String(venue.name || "").trim() || "Our wedding venue";
  const venueAddress = String(venue.address || "").trim() || venueName;
  const venueQuery = String(venue.query || "").trim() || venueAddress;
  const couple = `${groom} & ${bride}`;
  const prettyDate = `${D} ${monthLong} ${Y}`;
  const title = `${couple} | ${prettyDate}`;
  const desc = `${groom} and ${bride} are getting married on ${weekday}, ${prettyDate} at ${venueName}. Join us for the celebration!`;

  const P = cfg.photos || {};
  const groomPics = (P.groom || []).filter(Boolean);
  const bridePics = (P.bride || []).filter(Boolean);
  let frames = (P.frames || []).filter(Boolean);
  if (!groomPics.length || !bridePics.length) throw new Error("a groom photo and a bride photo are required");
  if (!frames.length) frames = [...groomPics, ...bridePics];
  const media = cfg.media || null;
  const pageUrl = cfg.pageUrl || SITE + "/";
  const homeHref = cfg.homeHref || "/";

  let html = templateHtml;
  function sub(find, repl, times) {
    let n = 0;
    if (typeof find === "string") {
      const parts = html.split(find);
      n = parts.length - 1;
      html = parts.join(repl);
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
  sub(`content="${SITE}/templates/baraat/"`, `content="${esc(pageUrl)}"`, 1);
  const ogImage = media && media.og ? media.og : groomPics[0];
  sub(/content="https:\/\/sita\.ramweddings\.workers\.dev\/og-image\.jpg"/g, `content="${esc(ogImage)}"`);
  sub(/<meta property="og:image:alt" content="[^"]*"/, `<meta property="og:image:alt" content="${esc(couple)} — wedding invitation"`, 1);

  // ---------- shared template assets come from the template folder ----------
  sub(/(["( ])assets\//g, (_, p) => `${p}/templates/baraat/assets/`);
  if (media) {
    sub(/\/templates\/baraat\/assets\/media\/hero-poster-sitaram\.jpg/g, media.poster);
    sub("/templates/baraat/assets/media/wedding-hero-sitaram-720.mp4", media.hero720, 1);
    sub(/\/templates\/baraat\/assets\/media\/wedding-hero-sitaram\.mp4/g, media.hero);
  }
  sub('href="./" aria-current="page" class="navbar-logo', `href="${esc(homeHref)}" aria-current="page" class="navbar-logo`, 1);

  // ---------- hero pills + "about us" paragraph ----------
  const tags = (cfg.tags || []).map((t) => String(t || "").trim()).filter(Boolean);
  if (tags.length) {
    let ti = 0;
    sub(/<div class="hero-pill-text">(Hopeless romantics|Nerding out on napkins|Allergic to ordinary)<\/div>/g, (all, old) => {
      const t = tags[ti++];
      return `<div class="hero-pill-text">${esc(t || old)}</div>`;
    }, 3);
  }
  const about = String(cfg.about || "").trim();
  if (about) sub(/<p class="about-para">We believe the best stories[\s\S]*?<\/p>/, `<p class="about-para">${esc(about)}</p>`, 1);

  // ---------- "Just the two of us": the groom and the bride ----------
  for (const match of ["work/bagel-bar.html", "work/heygluco.html"]) {
    if (!html.includes(match)) throw new Error("project card not found: " + match);
  }
  const cards = { "bagel-bar": { who: "The groom", name: groom, imgs: groomPics }, heygluco: { who: "The bride", name: bride, imgs: bridePics } };
  sub(/<a href="work\/(bagel-bar|heygluco)\.html" class="project-card w-inline-block">([\s\S]*?)<\/a><\/div>/g, (all, which, inner) => {
    const c = cards[which];
    const [main, hover] = [c.imgs[0], c.imgs[1] || c.imgs[0]];
    let s = inner;
    s = s.replace(/<img decoding="async" src="[^"]*"([^>]*?)class="project-img-hover"\/>/, `<img decoding="async" src="${esc(hover)}" loading="lazy" alt="${esc(c.name)}" class="project-img-hover"/>`);
    s = s.replace(/<img decoding="async" src="[^"]*"([^>]*?)class="project-img"\/>/, `<img decoding="async" src="${esc(main)}" loading="lazy" alt="${esc(c.name)} — ${c.who.toLowerCase()}" class="project-img"/>`);
    s = s.replace(/<div class="project-logo">[\s\S]*?<\/div>/, '<div class="project-logo"></div>');
    s = s.replace(/<div class="project-name-text">[^<]*<\/div>/, `<div class="project-name-text">${esc(c.name.toUpperCase())}</div>`);
    s = s.replace(/<div class="project-detail-text">[^<]*<\/div>/, `<div class="project-detail-text">${c.who}</div>`);
    if (!s.includes(esc(main)) || !s.includes(esc(c.name.toUpperCase()))) throw new Error("project card not personalised");
    return `<a href="#" class="project-card w-inline-block" onclick="return false">${s}</a></div>`;
  }, 2);

  // ---------- "Our favourite frames" ----------
  let fi = 0;
  sub(/<img decoding="async" src="https:\/\/cdn\.prod\.website-files\.com\/[^"]*" loading="lazy" sizes="[^"]*" srcset="[^"]*" alt="" class="moodboard-img">/g, () => {
    const f = frames[fi % frames.length];
    fi++;
    return `<img decoding="async" src="${esc(f)}" loading="lazy" alt="${esc(couple)}" class="moodboard-img">`;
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

  // ---------- the four cards next to the scratch card ----------
  const notes = [
    { h: "Two families, one celebration", img: groomPics[0], name: groom, role: "The groom",
      p: "We can't wait to celebrate the start of forever with the people we love most. Your presence will make our day complete." },
    { h: "Bring your best dance moves", img: bridePics[0], name: bride, role: "The bride",
      p: "There will be music, laughter, good food and a whole lot of dancing. Come ready to celebrate with us!" },
    { h: "Save the date", img: frames[4] || bridePics[1] || bridePics[0], name: couple, role: prettyDate,
      p: `Mark your calendar for ${weekday}, ${prettyDate} at ${venueName}. We'll see you there!` },
    { h: "With love and blessings", img: groomPics[1] || groomPics[0], name: couple, role: venueName,
      p: "Your blessings mean the world to us. Thank you for being part of our story." },
  ];
  let ni = 0;
  sub(/<div class="testimonial-card"><div class="testimonial-heading">[\s\S]*?<\/p><\/div>/g, (all) => {
    const n = notes[ni++];
    if (!n) throw new Error("more testimonial cards than notes");
    return all
      .replace(/<div class="testimonial-heading">[\s\S]*?<\/div>/, `<div class="testimonial-heading">${esc(n.h)}</div>`)
      .replace(/<img decoding="async" src="[^"]*"[^>]*class="image"\/>/, `<img decoding="async" src="${esc(n.img)}" loading="lazy" alt="${esc(n.name)}" class="image" style="object-fit:cover"/>`)
      .replace(/<div class="testimonial-pfp-name">[^<]*<\/div>/, `<div class="testimonial-pfp-name">${esc(n.name)}</div>`)
      .replace(/<div class="testimonial-pfp-designation">[^<]*<\/div>/, `<div class="testimonial-pfp-designation">${esc(n.role)}</div>`)
      .replace(/<p class="testimonial-card-para">[\s\S]*?<\/p>/, `<p class="testimonial-card-para">${esc(n.p)}</p>`);
  });
  if (ni !== 4) throw new Error("expected 4 testimonial cards, got " + ni);

  // ---------- venue ----------
  sub('data-venue-name="The Grand Wedding Venue"', `data-venue-name="${esc(venueName)}"`, 1);
  sub('data-venue-address="Koregaon Park, Pune, Maharashtra"', `data-venue-address="${esc(venueAddress)}"`, 1);
  sub('data-venue-query="Koregaon Park, Pune, Maharashtra"', `data-venue-query="${esc(venueQuery)}"`, 1);
  sub(">The Grand Wedding Venue</h3>", `>${esc(venueName)}</h3>`, 1);
  sub('<span data-venue-field="address">Koregaon Park, Pune, Maharashtra</span>', `<span data-venue-field="address">${esc(venueAddress)}</span>`, 1);
  sub(/Koregaon%20Park%2C%20Pune%2C%20Maharashtra/g, encodeURIComponent(venueQuery));
  sub('<div class="venue-detail-value">24 Feb 2027</div>', `<div class="venue-detail-value">${D} ${monShort} ${Y}</div>`, 1);
  sub('<div class="venue-detail-value">Wednesday</div>', `<div class="venue-detail-value">${weekday}</div>`, 1);
  sub('<span class="venue-map-stamp-day">24</span>', `<span class="venue-map-stamp-day">${day}</span>`, 1);
  sub('<span class="venue-map-stamp-month">Feb 2027</span>', `<span class="venue-map-stamp-month">${monShort} ${Y}</span>`, 1);

  // ---------- nothing from the demo may survive (visible markup only) ----------
  const visible = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, "");
  const leftovers = ["24 Feb", "Koregaon", "Bagel", "HeyGluco", "Two26", "Luiza", "Monica Tantu", "template demo"];
  if (Y !== 2027) leftovers.push("2027");
  if (media) leftovers.push("hero-poster-sitaram", "wedding-hero-sitaram");
  // the couple's own words and date may legitimately contain a demo string
  // (e.g. they also chose 24 Feb 2027): never flag those
  const own = [title, desc, venueName, venueAddress, venueQuery, about, ...tags, `${D} ${monShort} ${Y}`, `${monShort} ${Y}`].join(" | ");
  for (const left of leftovers) {
    if (own.includes(left)) continue;
    if (visible.includes(left)) {
      if (cfg.strict === false) { if (cfg.onWarning) cfg.onWarning(`demo text "${left}" still present`); continue; }
      const i = visible.indexOf(left);
      throw new Error(`demo text "${left}" still present: …${visible.slice(Math.max(0, i - 80), i + 80).replace(/\s+/g, " ")}…`);
    }
  }
  return html;
}

/** Shown on a preview / paid site while the hero still plays the sample video. */
export function sampleVideoNotice() {
  return "The names Ram &amp; Sita in the video will be replaced with your names within 24 hours.";
}
