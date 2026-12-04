/**
 * Removes the Supabase rows and storage images created by the live E2E run
 * (_tools/vercel_e2e.cjs). Secrets stay in .env, never printed.
 *
 *   node _tools/vercel_e2e_cleanup.cjs          last run (reads _tools/e2e_context.json)
 *   node _tools/vercel_e2e_cleanup.cjs --all    every E2E leftover, from any run
 *
 * E2E data is recognised only by markers the test itself writes, so real
 * customers are never touched:
 *   - payment ids / payment refs starting with "pay_e2e_"
 *   - lead names starting with "E2E " (older runs: exactly "Meera Sharma & Arjun Patel")
 *
 * The E2E script calls cleanupRun() itself when it finishes (set E2E_KEEP=1
 * to keep the data for inspection).
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
function loadEnv() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
loadEnv();
const SB = require("../lib/supabase");

const E2E_PAY_PREFIX = "pay_e2e_";
const E2E_NAME_PREFIX = "E2E ";
const LEGACY_E2E_NAMES = ["Meera Sharma & Arjun Patel"];
const BUCKET = SB.BUCKET;

const q = (params) => new URLSearchParams(params).toString();
const inList = (values) => `in.(${values.map((v) => `"${String(v).replace(/"/g, "")}"`).join(",")})`;

async function del(table, params) {
  const { json } = await SB.request(`/rest/v1/${table}?${q(params)}`, { method: "DELETE", headers: { Prefer: "return=representation" } });
  return (json || []).length;
}
async function sel(table, params) {
  const { json } = await SB.request(`/rest/v1/${table}?${q(params)}`);
  return json || [];
}
async function listStorage(prefix) {
  const { json } = await SB.request(`/storage/v1/object/list/${BUCKET}`, { method: "POST", body: { prefix, limit: 1000 } });
  return json || [];
}
async function removeSlugImages(slugs) {
  let n = 0;
  for (const slug of slugs) {
    const files = (await listStorage(`couples/${slug}/`)).map((o) => `couples/${slug}/${o.name}`);
    if (!files.length) continue;
    const { json } = await SB.request(`/storage/v1/object/${BUCKET}`, { method: "DELETE", body: { prefixes: files } });
    n += (json || []).length;
  }
  return n;
}

/** Delete everything tied to the given lead ids, couple slugs and order ids. */
async function purge({ leadIds = [], slugs = [], orderIds = [], label = "" }) {
  const out = { preview_payment_orders: 0, orders: 0, preview_drafts: 0, leads: 0, couples: 0, images: 0 };
  leadIds = [...new Set(leadIds.filter(Boolean))];
  slugs = [...new Set(slugs.filter(Boolean))];
  orderIds = [...new Set(orderIds.filter(Boolean))];

  // drafts belonging to these leads or slugs (their checkout attempts cascade with them)
  const drafts = [
    ...(leadIds.length ? await sel("preview_drafts", { select: "id", lead_id: inList(leadIds) }) : []),
    ...(slugs.length ? await sel("preview_drafts", { select: "id", couple_slug: inList(slugs) }) : []),
  ];
  const draftIds = [...new Set(drafts.map((d) => d.id))];
  if (draftIds.length) {
    out.preview_payment_orders += await del("preview_payment_orders", { draft_id: inList(draftIds) });
    out.preview_drafts += await del("preview_drafts", { id: inList(draftIds) });
  }
  if (orderIds.length) {
    out.preview_payment_orders += await del("preview_payment_orders", { order_id: inList(orderIds) });
    out.orders += await del("orders", { order_id: inList(orderIds) });
  }
  if (slugs.length) {
    out.orders += await del("orders", { couple_slug: inList(slugs) });
    out.couples += await del("couples", { slug: inList(slugs) });
    out.images += await removeSlugImages(slugs);
  }
  if (leadIds.length) out.leads += await del("leads", { id: inList(leadIds) });
  console.log(`E2E cleanup${label ? " (" + label + ")" : ""}: ` + Object.entries(out).map(([k, v]) => `${k} ${v}`).join(", "));
  return out;
}

/** Clean up one run, from the context object the E2E script builds. */
async function cleanupRun(ctx) {
  if (!SB.enabled()) throw new Error("Supabase not configured");
  const leads = ctx.contact ? await sel("leads", { select: "id", phone: `eq.${ctx.contact}` }) : [];
  return purge({ leadIds: leads.map((l) => l.id), slugs: [ctx.slug], orderIds: [ctx.orderId], label: "this run" });
}

/** Find and delete every E2E leftover in the database, from any run. */
async function cleanupAll() {
  if (!SB.enabled()) throw new Error("Supabase not configured");
  const like = `like.${E2E_PAY_PREFIX}*`;
  const leads = [
    ...await sel("leads", { select: "id", couple_names: `like.${E2E_NAME_PREFIX}*` }),
    ...await sel("leads", { select: "id", couple_names: inList(LEGACY_E2E_NAMES) }),
  ];
  const couples = await sel("couples", { select: "slug", payment_ref: like });
  const orders = await sel("orders", { select: "order_id,couple_slug", payment_id: like });
  const payDrafts = await sel("preview_drafts", { select: "lead_id,couple_slug", payment_id: like });
  return purge({
    leadIds: [...leads.map((l) => l.id), ...payDrafts.map((d) => d.lead_id)],
    slugs: [...couples.map((c) => c.slug), ...orders.map((o) => o.couple_slug), ...payDrafts.map((d) => d.couple_slug)],
    orderIds: orders.map((o) => o.order_id),
    label: "all E2E leftovers",
  });
}

module.exports = { cleanupRun, cleanupAll, E2E_NAME_PREFIX, E2E_PAY_PREFIX };

if (require.main === module) {
  (async () => {
    if (process.argv.includes("--all")) return cleanupAll();
    const file = path.join(__dirname, "e2e_context.json");
    if (!fs.existsSync(file)) { console.error("No e2e_context.json — use --all to sweep every E2E leftover."); process.exit(2); }
    return cleanupRun(JSON.parse(fs.readFileSync(file, "utf8")));
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
