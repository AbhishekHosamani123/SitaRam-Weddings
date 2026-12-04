/**
 * Supabase REST client for Cloudflare Workers (fetch-based port of
 * lib/supabase.js). Reads SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY /
 * SUPABASE_BUCKET from wrangler secrets (env binding).
 */

export function sbCfg(env) {
  const url = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  return {
    url,
    service: env.SUPABASE_SERVICE_ROLE_KEY || "",
    bucket: env.SUPABASE_BUCKET || "couple-images",
  };
}

export function sbEnabled(env) {
  const c = sbCfg(env);
  return !!(c.url && c.service);
}

// Every Supabase call gets a deadline so a slow database cannot hold a request
// (and the customer) open indefinitely. Reads are retried once on a network
// error or a 502/503/504; writes are never retried here (not idempotent).
const READ_TIMEOUT_MS = 8000;
const WRITE_TIMEOUT_MS = 15000;
const RETRYABLE = new Set([502, 503, 504]);

async function sbFetch(url, init, timeoutMs, retries) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (attempt < retries && RETRYABLE.has(res.status)) { await res.body?.cancel(); continue; }
      return res;
    } catch (e) {
      if (attempt < retries) continue;
      const err = new Error(e && e.name === "TimeoutError" ? "Supabase request timed out" : "Supabase is unreachable");
      err.status = 503;
      throw err;
    }
  }
}

async function sbRequest(env, pathname, { method = "GET", body, headers = {}, rawBody } = {}) {
  const c = sbCfg(env);
  const data = rawBody !== undefined ? rawBody : (body !== undefined ? JSON.stringify(body) : null);
  const h = {
    apikey: c.service,
    Authorization: "Bearer " + c.service,
    ...headers,
    ...(data !== null && rawBody === undefined ? { "Content-Type": "application/json" } : {}),
  };
  const isRead = method === "GET" || method === "HEAD";
  const res = await sbFetch(c.url + pathname, { method, headers: h, body: data }, isRead ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS, isRead ? 1 : 0);
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 500) }; }
  if (res.status >= 200 && res.status < 300) return { status: res.status, json };
  const err = new Error((json && (json.message || json.error || json.hint)) || `Supabase HTTP ${res.status}`);
  err.status = res.status;
  err.detail = json;
  throw err;
}

// `filters` takes raw PostgREST operators, e.g. { slug: "like.sita-ram*" }
export function sbSelect(env, table, { select = "*", eq, filters, limit, order } = {}) {
  const q = new URLSearchParams();
  q.set("select", select);
  if (eq) for (const [k, v] of Object.entries(eq)) q.set(k, `eq.${v}`);
  if (filters) for (const [k, v] of Object.entries(filters)) q.set(k, v);
  if (limit) q.set("limit", String(limit));
  if (order) q.set("order", order);
  return sbRequest(env, `/rest/v1/${table}?${q.toString()}`);
}

export function sbInsert(env, table, rows, { onConflict, select = "*" } = {}) {
  const headers = { Prefer: "return=representation" };
  if (onConflict) headers["Prefer"] = `resolution=ignore-duplicates,return=representation`;
  const q = `select=${encodeURIComponent(select)}${onConflict ? `&on_conflict=${onConflict}` : ""}`;
  return sbRequest(env, `/rest/v1/${table}?${q}`, {
    method: "POST",
    body: rows,
    headers,
  });
}

export function sbUpdate(env, table, eq, patch, { select = "*" } = {}) {
  const q = new URLSearchParams();
  if (eq) for (const [k, v] of Object.entries(eq)) q.set(k, `eq.${v}`);
  return sbRequest(env, `/rest/v1/${table}?${q.toString()}&select=${encodeURIComponent(select)}`, {
    method: "PATCH",
    body: patch,
    headers: { Prefer: "return=representation" },
  });
}

export function sbRemove(env, table, eq) {
  const q = new URLSearchParams();
  if (eq) for (const [k, v] of Object.entries(eq)) q.set(k, `eq.${v}`);
  return sbRequest(env, `/rest/v1/${table}?${q.toString()}`, { method: "DELETE" });
}

export function sbDeleteExpiredDrafts(env, nowIso) {
  const q = new URLSearchParams();
  q.set("status", "eq.unpaid");
  q.set("expires_at", `lte.${nowIso}`);
  q.set("or", `(payment_pending_until.is.null,payment_pending_until.lte.${nowIso})`);
  return sbRequest(env, `/rest/v1/preview_drafts?${q.toString()}`, { method: "DELETE" });
}

export function sbPublicUrl(env, objectPath) {
  const c = sbCfg(env);
  return `${c.url}/storage/v1/object/public/${c.bucket}/${objectPath}`;
}

export async function sbUploadImage(env, objectPath, buffer, contentType) {
  await sbRequest(env, `/storage/v1/object/${sbCfg(env).bucket}/${objectPath}`, {
    method: "PUT",
    rawBody: buffer,
    headers: {
      "Content-Type": contentType || "application/octet-stream",
      "x-upsert": "true",
    },
  });
  return sbPublicUrl(env, objectPath);
}

export function sbRemoveImage(env, objectPath) {
  const safePath = String(objectPath).split("/").map(encodeURIComponent).join("/");
  return sbRequest(env, `/storage/v1/object/${sbCfg(env).bucket}/${safePath}`, { method: "DELETE" });
}

// conditional PATCH (PostgREST filters such as couple_slug=is.null)
export async function sbPatchRaw(env, pathAndQuery, body) {
  const c = sbCfg(env);
  const res = await sbFetch(c.url + pathAndQuery, {
    method: "PATCH",
    headers: {
      apikey: c.service,
      Authorization: "Bearer " + c.service,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify(body),
  }, WRITE_TIMEOUT_MS, 0);
  const text = await res.text();
  if (res.status >= 200 && res.status < 300) {
    try { return text ? JSON.parse(text) : []; } catch { return []; }
  }
  throw new Error(`Supabase HTTP ${res.status}: ${text.slice(0, 200)}`);
}

/** Cheap reachability check for /api/health?deep=1 (no rows read). */
export async function sbPing(env) {
  const c = sbCfg(env);
  const started = Date.now();
  const res = await sbFetch(c.url + "/rest/v1/couples?select=id&limit=1", {
    method: "HEAD",
    headers: { apikey: c.service, Authorization: "Bearer " + c.service },
  }, 3000, 0);
  return { ok: res.status >= 200 && res.status < 300, status: res.status, ms: Date.now() - started };
}
