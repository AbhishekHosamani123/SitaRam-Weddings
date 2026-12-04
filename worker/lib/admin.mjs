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
import { sbEnabled, sbSelect } from "./supabase.mjs";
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
