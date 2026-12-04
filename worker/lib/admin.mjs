/**
 * Main admin dashboard (/admin): login, session cookie and the data it shows.
 *
 * The password lives only in the Cloudflare secret ADMIN_PASSWORD
 *   (npx wrangler secret put ADMIN_PASSWORD)
 * It is never sent to the browser: the page posts what was typed to
 * /api/admin/login, the server compares it and answers with an HttpOnly
 * session cookie (signed with a key derived from the password, so changing
 * the password logs every session out).
 */
import { Buffer } from "node:buffer";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { sbEnabled, sbSelect, sbUpdate } from "./supabase.mjs";
import * as baraat from "./baraat.mjs";

const COOKIE = "srw_admin";
export const SESSION_MS = 12 * 60 * 60 * 1000;

export const adminConfigured = (env) => !!env.ADMIN_PASSWORD;

const sha = (s) => createHash("sha256").update(String(s)).digest();
const sessionKey = (env) => sha("srw-admin-session|" + env.ADMIN_PASSWORD);

export function passwordOk(env, given) {
  if (!adminConfigured(env)) return false;
  return timingSafeEqual(sha(given || ""), sha(env.ADMIN_PASSWORD));
}

export function makeSession(env, now = Date.now()) {
  const exp = String(now + SESSION_MS);
  return exp + "." + createHmac("sha256", sessionKey(env)).update(exp).digest("hex");
}

export function sessionOk(env, request, now = Date.now()) {
  if (!adminConfigured(env)) return false;
  const cookie = request.headers.get("Cookie") || "";
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([a-f0-9]{64})`).exec(cookie);
  if (!m || Number(m[1]) <= now) return false;
  const expected = createHmac("sha256", sessionKey(env)).update(m[1]).digest();
  return timingSafeEqual(expected, Buffer.from(m[2], "hex"));
}

export function sessionCookie(value, maxAgeSec) {
  return `${COOKIE}=${value}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSec}`;
}

/** Everything the dashboard lists, from both Supabase projects. */
export async function adminData(env) {
  const out = { ramMandir: null, baraat: null, errors: [], now: new Date().toISOString() };
  const jobs = [];
  if (sbEnabled(env)) {
    jobs.push(Promise.all([
      sbSelect(env, "leads", { select: "id,couple_names,phone,payment_status,created_at,paid_at", order: "created_at.desc", limit: 1000 }),
      sbSelect(env, "preview_drafts", { select: "id,lead_id,template_id,status,expires_at,couple_slug,payment_id,created_at,paid_at", order: "created_at.desc", limit: 1000 }),
      sbSelect(env, "couples", { select: "id,slug,template,title,source,demo,active,payment_status,paid_at,contact,created_at", order: "created_at.desc", limit: 1000 }),
    ]).then(([leads, drafts, couples]) => {
      out.ramMandir = { leads: leads.json || [], drafts: drafts.json || [], couples: couples.json || [] };
    }, (e) => { out.errors.push("Ram Mandir database: " + String(e && e.message || e)); }));
  } else {
    out.errors.push("Ram Mandir database is not configured.");
  }
  if (baraat.baraatEnabled(env)) {
    jobs.push(baraat.adminLists(env).then((b) => { out.baraat = b; },
      (e) => { out.errors.push("Baraat database: " + String(e && e.message || e)); }));
  } else {
    out.errors.push("Baraat database is not configured.");
  }
  await Promise.all(jobs);
  return out;
}

/** Full Ram Mandir draft row (with draft_data) for the admin preview. */
export async function ramMandirDraft(env, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) return null;
  const { json } = await sbSelect(env, "preview_drafts", { select: "*", eq: { id }, limit: 1 });
  return json && json[0] ? json[0] : null;
}

/**
 * Admin edits on the Ram Mandir project: a lead's names / phone, and a live
 * site's title / contact / on-off switch. (The page content itself is edited
 * by the couple in the builder.) Returns the site slug to refresh, if any.
 */
export async function ramMandirUpdate(env, kind, id, fields) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) throw Object.assign(new Error("Unknown record."), { status: 400 });
  const clip = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const f = fields && typeof fields === "object" ? fields : {};
  const now = new Date().toISOString();
  if (kind === "lead") {
    const patch = { updated_at: now };
    if (f.couple_names != null) { patch.couple_names = clip(f.couple_names, 120); if (!patch.couple_names) throw Object.assign(new Error("Enter the couple's names."), { status: 400 }); }
    if (f.phone != null) { patch.phone = clip(f.phone, 20); if (patch.phone.replace(/\D/g, "").length < 10) throw Object.assign(new Error("Enter a valid phone number."), { status: 400 }); }
    await sbUpdate(env, "leads", { id }, patch);
    return { kind, id };
  }
  if (kind === "couple") {
    const patch = { updated_at: now };
    if (f.title != null) patch.title = clip(f.title, 160);
    if (f.contact != null) patch.contact = clip(f.contact, 40);
    if (f.active != null) patch.active = !!f.active;
    const { json } = await sbUpdate(env, "couples", { id }, patch, { select: "slug" });
    return { kind, id, slug: json && json[0] && json[0].slug };
  }
  throw Object.assign(new Error("Unknown record type."), { status: 400 });
}
