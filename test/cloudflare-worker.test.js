const assert = require("node:assert/strict");
const { test } = require("node:test");

const API_ORIGIN = "https://api.example.test";
let workerPromise;
function getWorker() {
  if (!workerPromise) workerPromise = import("../worker.mjs").then((module) => module.default);
  return workerPromise;
}

test("serves static assets without sending them to the API host", async () => {
  const worker = await getWorker();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("Static routes should not be proxied.");
  };
  try {
    const response = await worker.fetch(new Request("https://sita.example/"), {
      API_ORIGIN,
      ASSETS: { fetch: async () => new Response("landing page", { status: 200 }) },
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "landing page");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// The worker used to proxy these routes to a Vercel backend (API_ORIGIN). Since
// the native worker platform (2bd850d) it talks to Supabase/Razorpay itself;
// these tests cover the same three situations against the native behaviour.
test("preview API answers natively and refuses cleanly when storage is not configured", async () => {
  const worker = await getWorker();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("No upstream should be contacted without Supabase configuration.");
  };
  try {
    const response = await worker.fetch(new Request("https://sita.example/api/create-preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ template: "ram-mandir" }),
    }), {
      ASSETS: { fetch: async () => new Response("not found", { status: 404 }) },
    });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /Supabase/);
    assert.equal(response.headers.get("cache-control"), "no-store");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("missing dynamic wedding pages are looked up in Supabase and 404 when absent", async () => {
  const worker = await getWorker();
  const originalFetch = globalThis.fetch;
  let lookedUp;
  globalThis.fetch = async (url) => {
    lookedUp = String(url);
    return Response.json([]);
  };
  try {
    const response = await worker.fetch(new Request("https://sita.example/aarohi-vihaan/"), {
      SUPABASE_URL: API_ORIGIN,
      SUPABASE_SERVICE_ROLE_KEY: "k",
      ASSETS: { fetch: async () => new Response("not found", { status: 404 }) },
    });
    assert.match(lookedUp, /\/rest\/v1\/couples\?select=\*&slug=eq\.aarohi-vihaan&limit=1$/);
    assert.equal(response.status, 404);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("returns a clear, retryable error when the database cannot be reached", async () => {
  const worker = await getWorker();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("upstream unavailable");
  };
  try {
    const response = await worker.fetch(new Request("https://sita.example/someone-unreachable/"), {
      SUPABASE_URL: API_ORIGIN,
      SUPABASE_SERVICE_ROLE_KEY: "k",
      ASSETS: { fetch: async () => new Response("not found", { status: 404 }) },
    });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("retry-after"), "5");
    assert.match(await response.text(), /refresh/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
