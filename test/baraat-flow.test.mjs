// Baraat template flow on its own Supabase project: form -> draft + photos ->
// watermarked preview -> Razorpay -> published site at /<groom>-<bride>/, and
// the cron that erases unpaid drafts but keeps the lead. Supabase (REST,
// storage, rpc) and Razorpay are faked in memory.
import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import { createHmac } from "node:crypto";

const { default: worker } = await import("../worker.mjs");
const TEMPLATE = fs.readFileSync(new URL("../public/templates/baraat/index.html", import.meta.url), "utf8");
const BSB = "https://baraat.example.test";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(400).fill(7)]);

function fakeBackend() {
  const db = { baraat_leads: [], baraat_drafts: [], baraat_payment_orders: [], baraat_sites: [] };
  const files = new Map(); // "bucket/path" -> { bytes, type }
  const orders = new Map();
  let n = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const match = (row, k, v) => {
    if (v.startsWith("eq.")) return String(row[k]) === v.slice(3);
    if (v.startsWith("in.(")) return v.slice(4, -1).split(",").includes(String(row[k]));
    if (v.startsWith("lte.")) return Date.parse(row[k]) <= Date.parse(v.slice(4));
    if (v === "is.null") return row[k] == null;
    throw new Error("filter " + v);
  };
  const filterRows = (rows, params) => rows.filter((r) => {
    for (const [k, v] of params) {
      if (["select", "limit", "order"].includes(k)) continue;
      if (k === "or") {
        const parts = v.slice(1, -1).split(",").map((p) => { const [c, ...rest] = p.split("."); return [c, rest.join(".")]; });
        if (!parts.some(([c, f]) => match(r, c, f))) return false;
        continue;
      }
      if (!match(r, k, v)) return false;
    }
    return true;
  });
  async function fetchImpl(input, init = {}) {
    try { return await fetchInner(input, init); } catch (e) { console.log("FAKE", e.stack.split(/\r?\n/).slice(0, 3).join(" | ")); throw e; }
  }
  async function fetchInner(input, init = {}) {
    const url = new URL(typeof input === "string" ? input : input.url);
    const method = (init.method || "GET").toUpperCase();
    const ok = (body, status = 200) => new Response(status === 204 || body == null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.origin === "https://api.razorpay.com") {
      if (method === "POST" && url.pathname === "/v1/orders") {
        const body = JSON.parse(init.body);
        const o = { id: "order_" + (++n), amount: body.amount, currency: "INR", notes: body.notes };
        orders.set(o.id, o);
        return ok(o);
      }
      const om = /^\/v1\/orders\/(.+)$/.exec(url.pathname);
      if (om) return ok(orders.get(decodeURIComponent(om[1])));
      const pm = /^\/v1\/payments\/(.+)$/.exec(url.pathname);
      if (pm) {
        const oid = [...orders.keys()].at(-1);
        return ok({ id: decodeURIComponent(pm[1]), order_id: oid, status: "captured", amount: orders.get(oid).amount });
      }
    }
    if (url.origin === "https://main.example.test") return ok([]); // Ram Mandir project: no couples
    if (url.origin !== BSB) throw new Error("unexpected fetch " + url);
    const auth = (init.headers || {}).Authorization;
    if (auth !== "Bearer baraat-key") return ok({ message: "bad key" }, 401);
    const sm = /^\/storage\/v1\/object\/([^/]+)(?:\/(.+))?$/.exec(url.pathname);
    if (sm) {
      const bucket = sm[1];
      const path = sm[2] ? decodeURIComponent(sm[2]) : "";
      if (method === "PUT") { files.set(`${bucket}/${path}`, { bytes: new Uint8Array(init.body), type: init.headers["Content-Type"] }); return ok({ Key: path }); }
      if (method === "GET") {
        const f = files.get(`${bucket}/${path}`);
        return f ? new Response(f.bytes, { headers: { "Content-Type": f.type } }) : ok({ error: "not found" }, 400);
      }
      if (method === "DELETE") { for (const p of JSON.parse(init.body).prefixes) files.delete(`${bucket}/${p}`); return ok([]); }
    }
    if (url.pathname === "/rest/v1/rpc/baraat_set_photo") {
      const b = JSON.parse(init.body);
      const d = db.baraat_drafts.find((r) => r.id === b.p_draft);
      if (d) d.photos = { ...d.photos, [b.p_slot]: b.p_ver };
      return ok(null, 204);
    }
    const tm = /^\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
    const table = db[tm[1]];
    const params = [...url.searchParams.entries()];
    if (method === "HEAD") return new Response(null, { status: 200 });
    if (method === "GET") {
      const lim = Number(url.searchParams.get("limit") || 1e9);
      const sel = url.searchParams.get("select") || "*";
      const pick = (r) => sel === "*" ? structuredClone(r) : Object.fromEntries(sel.split(",").map((k) => [k, structuredClone(r[k])]));
      return ok(filterRows(table, params).slice(0, lim).map(pick));
    }
    if (method === "POST") {
      const row = { id: uuid(), created_at: new Date().toISOString(), ...JSON.parse(init.body) };
      if (tm[1] === "baraat_leads" && table.some((r) => r.whatsapp === row.whatsapp)) return ok({ message: "duplicate" }, 409);
      if (tm[1] === "baraat_sites" && table.some((r) => r.slug === row.slug)) return ok({ message: "duplicate" }, 409);
      if (tm[1] === "baraat_sites") row.active = true;
      if (tm[1] === "baraat_leads") row.status = row.status || "previewed"; // column default
      table.push(row);
      return ok([structuredClone(row)], 201);
    }
    if (method === "PATCH") {
      const hit = filterRows(table, params);
      for (const r of hit) Object.assign(r, JSON.parse(init.body));
      return ok(hit.map((r) => structuredClone(r)));
    }
    if (method === "DELETE") {
      const hit = new Set(filterRows(table, params));
      db[tm[1]] = table.filter((r) => !hit.has(r));
      return ok(null, 204);
    }
    throw new Error("unhandled " + method + " " + url);
  }
  return { db, files, orders, fetchImpl };
}

function env(extra = {}) {
  return {
    SUPABASE_URL: "https://main.example.test",
    SUPABASE_SERVICE_ROLE_KEY: "main-key",
    BARAAT_SUPABASE_URL: BSB,
    BARAAT_SUPABASE_SERVICE_ROLE_KEY: "baraat-key",
    RZP_KEY_ID: "rzp_test_abc",
    RZP_KEY_SECRET: "secret",
    RZP_WEBHOOK_SECRET: "whsec",
    FORM_PRICE_PAISE: "99900",
    ASSETS: { fetch: async (req) => new URL(req.url).pathname === "/templates/baraat/" ? new Response(TEMPLATE, { headers: { "Content-Type": "text/html" } }) : new Response("nf", { status: 404 }) },
    ...extra,
  };
}

async function withFetch(handler, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  try { return await fn(); } finally { globalThis.fetch = original; }
}

let ip = 0;
const call = (e, path, { body, raw, method } = {}) => worker.fetch(new Request("https://sita.example" + path, {
  method: method || (body || raw ? "POST" : "GET"),
  headers: { "Content-Type": raw ? "image/jpeg" : "application/json", "CF-Connecting-IP": `10.9.0.${++ip % 250}` },
  body: raw || (body ? JSON.stringify(body) : undefined),
}), e);

const DETAILS = { groom: "Ayush", bride: "Mouli", whatsapp: "98765 43210", date: "2028-05-06", venueName: "Sayaji, Kolhapur", venueAddress: "Old PB Road, Kolhapur", about: "We met at a chai stall.", tags: ["Chai lovers", "Road trippers", "Forever"] };

async function makePreview(e) {
  const init = await (await call(e, "/api/baraat/init", { body: { details: DETAILS } })).json();
  assert.match(init.token, /^[a-f0-9]{64}$/);
  for (const slot of ["groom-1", "bride-1", "frames-1"]) {
    const r = await call(e, `/api/baraat/photo?token=${init.token}&slot=${slot}`, { raw: JPEG });
    assert.equal(r.status, 200, await r.clone().text());
  }
  const gen = await call(e, "/api/baraat/generate", { body: { token: init.token, slots: ["groom-1", "bride-1", "frames-1"] } });
  assert.equal(gen.status, 200);
  return { token: init.token, preview: (await gen.json()).preview_url };
}

test("without Baraat credentials the form is told to fall back to the sheet flow", async () => {
  const res = await call(env({ BARAAT_SUPABASE_URL: "" }), "/api/baraat/init", { body: { details: DETAILS } });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).fallback, true);
});

test("form -> preview: lead kept, photos private, preview watermarked with the sample video note", async () => {
  const be = fakeBackend();
  const e = env();
  await withFetch(be.fetchImpl, async () => {
    const { token, preview } = await makePreview(e);
    assert.equal(preview, `https://sita.example/preview/baraat/${token}`);
    assert.equal(be.db.baraat_leads.length, 1);
    assert.equal(be.db.baraat_leads[0].whatsapp, "919876543210");
    assert.equal(be.db.baraat_drafts[0].status, "unpaid");
    assert.ok(be.files.has(`baraat-drafts/${be.db.baraat_drafts[0].id}/groom-1`));

    const shell = await call(e, `/preview/baraat/${token}`);
    assert.equal(shell.status, 200);
    const shellHtml = await shell.text();
    assert.match(shellHtml, /Ram &amp; Sita in the video will be replaced with your names within 24 hours/);
    assert.match(shellHtml, /\/api\/baraat\/site\?token=/);
    assert.match(shellHtml, /Unlock for ₹999/);

    const site = await call(e, `/api/baraat/site?token=${token}`);
    assert.equal(site.status, 200);
    const page = await site.text();
    assert.match(page, /<title>Ayush &amp; Mouli \| 6 May 2028<\/title>/);
    assert.match(page, /Hopeless romantics/); // tags are fixed by the template
    assert.match(page, /We met at a chai stall\./);
    assert.match(page, /srw-preview-watermark/);
    assert.match(page, /wedding-hero-sitaram/); // sample video until theirs is made
    assert.match(page, new RegExp(`/api/baraat/photo/${token}/groom-1\\?v=`));

    const photo = await call(e, `/api/baraat/photo/${token}/groom-1`);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get("content-type"), "image/jpeg");
  });
});

test("photos must be real images in a known slot", async () => {
  const be = fakeBackend();
  const e = env();
  await withFetch(be.fetchImpl, async () => {
    const init = await (await call(e, "/api/baraat/init", { body: { details: DETAILS } })).json();
    const notImage = await call(e, `/api/baraat/photo?token=${init.token}&slot=groom-1`, { raw: new Uint8Array(500).fill(60) });
    assert.equal(notImage.status, 400);
    const badSlot = await call(e, `/api/baraat/photo?token=${init.token}&slot=../../x`, { raw: JPEG });
    assert.equal(badSlot.status, 400);
    const noPhotos = await call(e, "/api/baraat/generate", { body: { token: init.token } });
    assert.equal(noPhotos.status, 400);
  });
});

test("payment publishes the site at /groom-bride/ with public photos", async () => {
  const be = fakeBackend();
  const e = env();
  await withFetch(be.fetchImpl, async () => {
    const { token } = await makePreview(e);
    const order = await (await call(e, "/api/baraat/order", { body: { token } })).json();
    assert.ok(order.order_id);
    assert.equal(order.amount, 99900);
    assert.equal(be.orders.get(order.order_id).notes.product, "baraat-website");

    const paymentId = "pay_1";
    const signature = createHmac("sha256", "secret").update(`${order.order_id}|${paymentId}`).digest("hex");
    const bad = await call(e, "/api/baraat/verify", { body: { token, order_id: order.order_id, payment_id: paymentId, signature: "nope" } });
    assert.equal(bad.status, 400);
    const res = await call(e, "/api/baraat/verify", { body: { token, order_id: order.order_id, payment_id: paymentId, signature } });
    assert.equal(res.status, 200, await res.clone().text());
    const out = await res.json();
    assert.equal(out.slug, "ayush-mouli");
    assert.equal(be.db.baraat_leads[0].status, "paid");
    assert.equal(be.db.baraat_drafts[0].status, "published");
    assert.ok(be.files.has(`baraat-sites/ayush-mouli/groom-1-${be.db.baraat_drafts[0].photos["groom-1"]}.jpg`));
    assert.ok(![...be.files.keys()].some((k) => k.startsWith("baraat-drafts/")), "private copies removed");

    const live = await call(e, "/ayush-mouli/");
    assert.equal(live.status, 200);
    const html = await live.text();
    assert.match(html, /Ayush &amp; Mouli/);
    assert.match(html, /\/storage\/v1\/object\/public\/baraat-sites\/ayush-mouli\/groom-1-/);
    assert.doesNotMatch(html, /srw-preview-watermark/);

    // the old preview link now goes to the live site
    const shell = await call(e, `/preview/baraat/${token}`);
    assert.equal(shell.status, 302);
    assert.equal(shell.headers.get("location"), "/ayush-mouli/");
  });
});

test("webhook publishes a paid Baraat order even if the browser never came back", async () => {
  const be = fakeBackend();
  const e = env();
  await withFetch(be.fetchImpl, async () => {
    const { token } = await makePreview(e);
    const order = await (await call(e, "/api/baraat/order", { body: { token } })).json();
    const draftId = be.db.baraat_drafts[0].id;
    const raw = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_w", order_id: order.order_id, amount: 99900, notes: { product: "baraat-website", draft_id: draftId } } } } });
    const sig = createHmac("sha256", "whsec").update(raw).digest("hex");
    const res = await worker.fetch(new Request("https://sita.example/api/razorpay/webhook", { method: "POST", headers: { "x-razorpay-signature": sig }, body: raw }), e);
    assert.equal(res.status, 200);
    const out = await res.json();
    assert.equal(out.handled, true);
    assert.equal(out.slug, "ayush-mouli");
    assert.equal(be.db.baraat_sites.length, 1);
  });
});

test("cron erases unpaid drafts and photos after 24 hours but keeps the name and number", async () => {
  const be = fakeBackend();
  const e = env();
  await withFetch(be.fetchImpl, async () => {
    const { token } = await makePreview(e);
    be.db.baraat_drafts[0].expires_at = new Date(Date.now() - 1000).toISOString();
    const waits = [];
    await worker.scheduled({}, e, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    assert.equal(be.db.baraat_drafts.length, 0);
    assert.equal(be.files.size, 0);
    assert.equal(be.db.baraat_leads.length, 1);
    assert.equal(be.db.baraat_leads[0].status, "expired");
    assert.equal(be.db.baraat_leads[0].groom_name, "Ayush");
    const shell = await call(e, `/preview/baraat/${token}`);
    assert.equal(shell.status, 410);
  });
});

test("slug skips names already used by a static page", async () => {
  const be = fakeBackend();
  const e = env();
  const assets = e.ASSETS.fetch;
  e.ASSETS = { fetch: async (req) => new URL(req.url).pathname === "/ayush-mouli/" ? new Response("static") : assets(req) };
  await withFetch(be.fetchImpl, async () => {
    const { token } = await makePreview(e);
    const order = await (await call(e, "/api/baraat/order", { body: { token } })).json();
    const signature = createHmac("sha256", "secret").update(`${order.order_id}|pay_2`).digest("hex");
    const out = await (await call(e, "/api/baraat/verify", { body: { token, order_id: order.order_id, payment_id: "pay_2", signature } })).json();
    assert.equal(out.slug, "ayush-mouli-2");
  });
});

// ---------------- admin dashboard ----------------
const PW = "test-admin-pass";
async function login(e, password = PW) {
  return worker.fetch(new Request("https://sita.example/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.8.0." + (++ip % 250) }, body: JSON.stringify({ password }) }), e);
}
const adminGet = (e, path, cookie) => worker.fetch(new Request("https://sita.example" + path, { headers: cookie ? { Cookie: cookie } : {} }), e);

test("admin page never contains the password and data needs a login", async () => {
  const be = fakeBackend();
  const e = env({ ADMIN_PASSWORD: PW });
  await withFetch(be.fetchImpl, async () => {
    const page = await (await adminGet(e, "/admin")).text();
    assert.match(page, /<title>Admin/);
    assert.ok(!page.includes(PW));
    assert.equal((await adminGet(e, "/api/admin/data")).status, 401);
    const bad = await login(e, "wrong");
    assert.equal(bad.status, 401);
    assert.equal(bad.headers.get("set-cookie"), null);
    const forged = await adminGet(e, "/api/admin/data", "srw_admin=99999999999999." + "a".repeat(64));
    assert.equal(forged.status, 401);
  });
});

test("admin sees paid and unpaid couples and can replace a Baraat hero video", async () => {
  const be = fakeBackend();
  const e = env({ ADMIN_PASSWORD: PW });
  await withFetch(be.fetchImpl, async () => {
    const { token } = await makePreview(e);
    const order = await (await call(e, "/api/baraat/order", { body: { token } })).json();
    const signature = createHmac("sha256", "secret").update(`${order.order_id}|pay_9`).digest("hex");
    await call(e, "/api/baraat/verify", { body: { token, order_id: order.order_id, payment_id: "pay_9", signature } });
    await call(e, "/api/baraat/init", { body: { details: { ...DETAILS, groom: "Ravi", bride: "Sona", whatsapp: "9123456789" } } });

    const res = await login(e);
    assert.equal(res.status, 200);
    const cookie = res.headers.get("set-cookie");
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    const pair = cookie.split(";")[0];

    const data = await (await adminGet(e, "/api/admin/data", pair)).json();
    assert.equal(data.baraat.leads.length, 2);
    assert.equal(data.baraat.sites[0].slug, "ayush-mouli");
    assert.ok(!JSON.stringify(data).includes("token_hash"));

    // preview of the unpaid draft, by id
    const unpaid = data.baraat.drafts.find((d) => d.status === "draft");
    const pv = await adminGet(e, `/api/admin/preview/baraat/${unpaid.id}`, pair);
    assert.equal(pv.status, 404); // no photos yet: form not finished

    const mp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, ...new Array(500).fill(1)]);
    const up = await worker.fetch(new Request("https://sita.example/api/admin/baraat-media?slug=ayush-mouli&kind=hero", { method: "POST", headers: { Cookie: pair, "Content-Type": "video/mp4" }, body: mp4 }), e);
    assert.equal(up.status, 200, await up.clone().text());
    const live = await (await call(e, "/ayush-mouli/")).text();
    assert.match(live, /\/baraat-sites\/ayush-mouli\/media\/hero-\d+\.mp4/);
    assert.doesNotMatch(live, /wedding-hero-sitaram\.mp4/);

    const notVideo = await worker.fetch(new Request("https://sita.example/api/admin/baraat-media?slug=ayush-mouli&kind=hero", { method: "POST", headers: { Cookie: pair }, body: new Uint8Array(100) }), e);
    assert.equal(notVideo.status, 400);
    const noAuth = await worker.fetch(new Request("https://sita.example/api/admin/baraat-media?slug=ayush-mouli&kind=hero", { method: "POST", body: mp4 }), e);
    assert.equal(noAuth.status, 401);
  });
});

test("a couple who picks the demo's own date (24 Feb 2027) still gets their preview", async () => {
  const be = fakeBackend();
  const e = env();
  await withFetch(be.fetchImpl, async () => {
    const init = await (await call(e, "/api/baraat/init", { body: { details: { ...DETAILS, date: "2027-02-24", tags: [] } } })).json();
    for (const slot of ["groom-1", "bride-1"]) await call(e, `/api/baraat/photo?token=${init.token}&slot=${slot}`, { raw: JPEG });
    await call(e, "/api/baraat/generate", { body: { token: init.token } });
    const site = await call(e, `/api/baraat/site?token=${init.token}`);
    assert.equal(site.status, 200);
    const page = await site.text();
    assert.match(page, /24 Feb 2027/);
    assert.match(page, /Hopeless romantics/); // tags stay the template's own
  });
});

test("admin edits a preview: details, photo, own video before payment, which moves to the site on payment", async () => {
  const be = fakeBackend();
  const e = env({ ADMIN_PASSWORD: PW });
  await withFetch(be.fetchImpl, async () => {
    const { token } = await makePreview(e);
    const pair = (await login(e)).headers.get("set-cookie").split(";")[0];
    const draftId = be.db.baraat_drafts[0].id;
    const post = (path, body, raw) => worker.fetch(new Request("https://sita.example/api/admin/" + path, { method: "POST", headers: { Cookie: pair, "Content-Type": raw ? "application/octet-stream" : "application/json" }, body: raw || JSON.stringify(body) }), e);

    let r = await post("baraat/details", { draftId, details: { venueName: "New Hall", groom: "Ayush K" } });
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(be.db.baraat_drafts[0].details.venueName, "New Hall");
    assert.equal(be.db.baraat_leads[0].groom_name, "Ayush K");

    r = await post(`baraat/photo?draft=${draftId}&slot=frames-2`, null, JPEG);
    assert.equal(r.status, 200);
    assert.ok(be.db.baraat_drafts[0].photos["frames-2"]);
    r = await post("baraat/photo-remove", { draftId, slot: "groom-1" });
    assert.equal(r.status, 400); // required photo

    const mp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, ...new Array(500).fill(1)]);
    r = await post(`baraat-media?draft=${draftId}&kind=hero`, null, mp4);
    assert.equal(r.status, 200, await r.clone().text());
    const preview = await (await call(e, `/api/baraat/site?token=${token}`)).text();
    assert.match(preview, /\/baraat-sites\/drafts\/[^"]+\/hero-\d+\.mp4/);
    assert.match(preview, /New Hall/);
    const shell = await (await call(e, `/preview/baraat/${token}`)).text();
    assert.doesNotMatch(shell, /Ram &amp; Sita in the video/); // their own video: no sample note

    const order = await (await call(e, "/api/baraat/order", { body: { token } })).json();
    const signature = createHmac("sha256", "secret").update(`${order.order_id}|pay_v`).digest("hex");
    const out = await (await call(e, "/api/baraat/verify", { body: { token, order_id: order.order_id, payment_id: "pay_v", signature } })).json();
    const site = be.db.baraat_sites.find((s) => s.slug === out.slug);
    assert.match(site.hero_video_url, /drafts\/.+\/hero-/);
    assert.equal(site.details.media, undefined);

    // site edits + switch off
    r = await post("baraat/details", { slug: out.slug, details: { about: "Edited by admin." } });
    assert.equal(r.status, 200);
    assert.match(await (await call(e, `/${out.slug}/`)).text(), /Edited by admin\./);
    r = await post("baraat/active", { slug: out.slug, active: false });
    assert.equal(r.status, 200);
    assert.equal((await call(e, `/${out.slug}/`)).status, 404);
  });
});

test("cron also deletes a preview video the admin uploaded for a couple who never paid", async () => {
  const be = fakeBackend();
  const e = env({ ADMIN_PASSWORD: PW });
  await withFetch(be.fetchImpl, async () => {
    await makePreview(e);
    const pair = (await login(e)).headers.get("set-cookie").split(";")[0];
    const draftId = be.db.baraat_drafts[0].id;
    const mp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, ...new Array(500).fill(1)]);
    await worker.fetch(new Request(`https://sita.example/api/admin/baraat-media?draft=${draftId}&kind=hero`, { method: "POST", headers: { Cookie: pair }, body: mp4 }), e);
    assert.ok([...be.files.keys()].some((k) => k.startsWith("baraat-sites/drafts/")));
    be.db.baraat_drafts[0].expires_at = new Date(Date.now() - 1000).toISOString();
    const waits = [];
    await worker.scheduled({}, e, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    assert.equal(be.files.size, 0);
    assert.equal(be.db.baraat_leads[0].status, "expired");
  });
});
