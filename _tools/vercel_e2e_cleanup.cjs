/**
 * Removes the rows/images created by _tools/vercel_e2e_test.cjs.
 * Reads _tools/e2e_context.json. Secrets stay in .env, never printed.
 * Run: node _tools/vercel_e2e_cleanup.cjs
 */
const fs = require("fs");
const path = require("path");
const SB = require("../lib/supabase");

const ctx = JSON.parse(fs.readFileSync(path.join(__dirname, "e2e_context.json"), "utf8"));

for (const line of fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}

(async () => {
  if (!SB.enabled()) { console.error("Supabase not configured"); process.exit(2); }
  const log = (what, ok, extra) => console.log((ok ? "deleted" : "MISS/ERR") + "  " + what + (extra ? " — " + extra : ""));

  // drafts (by couple_slug or by lead ids)
  const { json: leads } = await SB.select("leads", { select: "id,phone", eq: { phone: ctx.contact } }).catch(() => ({ json: [] }));
  const leadIds = (leads || []).map((l) => l.id);
  for (const id of leadIds) {
    await SB.remove("preview_drafts", { lead_id: id }).catch((e) => log("preview_drafts(lead)", false, e.message));
  }
  if (ctx.slug) {
    await SB.remove("preview_drafts", { couple_slug: ctx.slug }).catch((e) => log("preview_drafts(slug)", false, e.message));
    await SB.remove("couples", { slug: ctx.slug }).then(() => log("couples/" + ctx.slug, true)).catch((e) => log("couples", false, e.message));
    for (const slot of ["hero", "bridePhoto", "groomPhoto", "portrait", "gallery1", "gallery2", "gallery3", "gallery4", "gallery5", "gallery6"]) {
      for (const ext of [".jpg", ".png", ".webp"]) {
        await SB.removeImage(`couples/${ctx.slug}/${slot}${ext}`).catch(() => { });
      }
    }
    log("storage objects couples/" + ctx.slug + "/*", true);
  }
  if (ctx.orderId) {
    await SB.remove("preview_payment_orders", { order_id: ctx.orderId }).then(() => log("preview_payment_orders", true)).catch((e) => log("preview_payment_orders", false, e.message));
    await SB.remove("orders", { order_id: ctx.orderId }).then(() => log("orders", true)).catch((e) => log("orders", false, e.message));
  }
  for (const id of leadIds) {
    await SB.remove("leads", { id }).then(() => log("leads/" + ctx.contact, true)).catch((e) => log("leads", false, e.message));
  }

  // verify gone
  const { json: coup } = await SB.select("couples", { select: "slug", eq: { slug: ctx.slug || "" }, limit: 1 });
  const { json: lead2 } = await SB.select("leads", { select: "id", eq: { phone: ctx.contact }, limit: 2 });
  console.log("\nverify: couple rows left =", (coup || []).length, ", lead rows left =", (lead2 || []).length);
})().catch((e) => { console.error(e.message); process.exit(1); });
