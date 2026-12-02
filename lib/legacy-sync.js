/**
 * Keeps the Ram Mandir (legacy-framer) server HTML and its Framer page bundle
 * in sync when a couple's details are patched in.
 *
 * Framer hydrates the server-rendered HTML with React. If any text in the
 * HTML differs from what the page bundle renders, React throws a hydration
 * error (#425), discards the server markup and re-renders the page on the
 * client. The intro/appear animations then never finish, so the site looks
 * broken (blank hero, missing headings). Every customer value therefore has
 * to land identically in BOTH places, which is what these helpers do:
 *
 *   • htmlText / jsText  — escape a value for HTML text or a JS string literal
 *   • applyEventSlotsHtml / applyEventSlotsBundle — per-slot timeline cards
 *   • applyParents       — bride's and groom's parents in their own slots
 *   • applyStoryHtml / applyStoryBundle — the scroll-fill story text
 *
 * Pure string functions (no fs) so the Cloudflare Worker port can share them.
 */

const CARD_NAME_RE = /<div class="framer-[a-z0-9]+" data-framer-name="([1-6])" style="will-change:transform/g;
const CARD_MAX_LEN = 7000;
const CARD_FIELDS = [
  ["name", "Shaadi"],
  ["day", "Friday"],
  ["time", "6 Pm Onwards"],
  ["dateLabel", "29th Aug 2026"],
  ["city", "Pune, Maharashtra"],
  ["note", "More details below"],
];
const CARD_TEXT_TO_FIELD = new Map(CARD_FIELDS.map(([key, text]) => [text, key]));
// a card text in the bundle: either the RichText's own children or one of its
// per-breakpoint overrides — both come before the element's className
const CARD_BUNDLE_RE = new RegExp(
  "children:`(" + CARD_FIELDS.map(([, t]) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")`",
  "g"
);
const NEXT_CLASS_RE = /className:`(framer-[a-z0-9]+)`/;
const NEXT_CLASS_WINDOW = 6000;

const PARENTS_TEXT = "Shri. Rajmani Pathak & Smt. Ambika Pathak";
const PARENTS_HTML = "Shri. Rajmani Pathak &amp; Smt. Ambika Pathak";
const STORY_ANCHOR = "Our hearts are full";

/** Escape a value for HTML text / attribute content. */
function htmlText(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const LINE_SEP = new RegExp("\u2028", "g");
const PARA_SEP = new RegExp("\u2029", "g");

/** Escape a value for a JS string literal (template, double- or single-quoted). */
function jsText(value) {
  return String(value == null ? "" : value)
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\$\{/g, "\\${")
    .replace(/"/g, '\\"')
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, "\\n")
    .replace(LINE_SEP, "\\u2028")
    .replace(PARA_SEP, "\\u2029");
}

/** Escape every rule's replacement for the target ("html" or "js"). */
function escapeRules(rules, kind) {
  const esc = kind === "html" ? htmlText : jsText;
  return rules.map(([from, to, raw]) => [from, raw ? to : esc(to)]);
}

function cardStarts(html) {
  const re = new RegExp(CARD_NAME_RE.source, "g");
  const starts = [];
  let m;
  while ((m = re.exec(html))) starts.push({ slot: +m[1], start: m.index });
  return starts;
}

// slot of the card whose markup contains `index` (null when outside every card)
function slotAt(starts, index) {
  for (let i = starts.length - 1; i >= 0; i--) {
    if (starts[i].start >= index) continue;
    const end = Math.min(starts[i].start + CARD_MAX_LEN, i + 1 < starts.length ? starts[i + 1].start : Infinity);
    return index < end ? starts[i].slot : null;
  }
  return null;
}

/**
 * Fill the six timeline-card slots in the server HTML (slot 1..N); cards
 * beyond N are hidden. Each text belongs to the nearest preceding card
 * marker, so a card's patch never spills into the next card.
 */
function applyEventSlotsHtml(html, events) {
  const slots = (events || []).slice(0, 6);
  const starts = cardStarts(html);
  for (let i = starts.length - 1; i >= 0; i--) {
    const { slot, start } = starts[i];
    const next = i + 1 < starts.length ? starts[i + 1].start : html.length;
    const end = Math.min(html.length, start + CARD_MAX_LEN, next);
    let seg = html.slice(start, end);
    const ev = slots[slot - 1];
    if (!ev) {
      seg = seg.replace("style=\"will-change:transform", "style=\"display:none!important;will-change:transform");
    } else {
      for (const [key, text] of CARD_FIELDS) {
        const value = ev[key] ? String(ev[key]) : text;
        seg = seg.split(">" + text + "<").join(">" + htmlText(value) + "<");
      }
    }
    html = html.slice(0, start) + seg + html.slice(end);
  }
  return html;
}

/**
 * Apply the same per-slot card text to the page bundle. Every card text in
 * the bundle belongs to a RichText with a unique Framer className (the next
 * className after the text) that also appears in the template HTML, inside
 * the card it belongs to — that maps it to its slot.
 */
function applyEventSlotsBundle(bundle, templateHtml, events) {
  const slots = (events || []).slice(0, 6);
  if (!slots.length) return bundle;
  const starts = cardStarts(templateHtml);
  const re = new RegExp(CARD_BUNDLE_RE.source, "g");
  return bundle.replace(re, (match, text, offset) => {
    const next = bundle.slice(offset, offset + NEXT_CLASS_WINDOW).match(NEXT_CLASS_RE);
    if (!next) return match;
    const at = templateHtml.indexOf('class="' + next[1] + '"');
    if (at < 0) return match;
    const ev = slots[slotAt(starts, at) - 1];
    const key = CARD_TEXT_TO_FIELD.get(text);
    if (!ev || !ev[key]) return match;
    return "children:`" + jsText(ev[key]) + "`";
  });
}

/**
 * The template shows the same placeholder parents under both the groom and
 * the bride. Put each side's parents in its own slot. A blank side falls
 * back to the other one; with neither given the template text is kept.
 */
function applyParents(src, groomParents, brideParents, kind) {
  const groom = String(groomParents || "").trim();
  const bride = String(brideParents || "").trim();
  if (!groom && !bride) return src;
  const values = { Groom: groom || bride, Bride: bride || groom };
  const needle = kind === "html" ? PARENTS_HTML : PARENTS_TEXT;
  const esc = kind === "html" ? htmlText : jsText;
  let out = "";
  let pos = 0;
  let at;
  while ((at = src.indexOf(needle, pos)) >= 0) {
    let side = "Groom";
    if (kind === "html") {
      // nearest enclosing layer name before the text
      const before = src.slice(Math.max(0, at - 1500), at);
      const names = [...before.matchAll(/data-framer-name="(Groom|Bride) Parents"/g)];
      if (names.length) side = names[names.length - 1][1];
    } else {
      // bundle: the RichText's layer name follows its children/overrides
      const after = src.slice(at, at + 4000);
      const m = after.match(/"data-framer-name":`(Groom|Bride) Parents`/);
      if (m) side = m[1];
    }
    out += src.slice(pos, at) + esc(values[side]);
    pos = at + needle.length;
  }
  return out + src.slice(pos);
}

/** Replace the story text of the scroll-fill component in the page bundle. */
function applyStoryBundle(bundle, story) {
  if (!story) return bundle;
  const anchor = STORY_ANCHOR.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("text:`[^`]*?" + anchor + "[^`]*`", "g");
  return bundle.replace(re, () => "text:`" + jsText(story) + "`");
}

/**
 * The scroll-fill component is server-rendered as one <span> per word
 * (text.split(" ")), the first word already filled. Rebuild those spans
 * for the couple's story so the HTML matches what the bundle renders.
 */
function applyStoryHtml(html, story) {
  if (!story) return html;
  const words = String(story).split(" ");
  const re = /<span style="([^"]*)">Our<\/span><span style="([^"]*)">hearts<\/span>(?:<span style="[^"]*">[^<]*<\/span>)*/g;
  return html.replace(re, (match, filled, pending) =>
    words.map((word, i) => `<span style="${i === 0 ? filled : pending}">${htmlText(word)}</span>`).join("")
  );
}

module.exports = {
  CARD_FIELDS,
  htmlText,
  jsText,
  escapeRules,
  applyEventSlotsHtml,
  applyEventSlotsBundle,
  applyParents,
  applyStoryHtml,
  applyStoryBundle,
};
