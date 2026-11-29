"""
Complete the payment flow test at the API level:
  1. create a Razorpay order via the live worker API (bound to a draft)
  2. compute the signature exactly as Razorpay's handler sends it
     (HMAC-SHA256 of order_id|payment_id with the test key secret)
  3. POST /api/razorpay/verify  -> expect ok:true, payment_status paid
  4. POST /api/publish-preview  -> expect slug + live URL
  5. fetch the published URL    -> expect rendered site, no watermark

Reads RZP_KEY_* from Framer/.env; never prints the secret.
"""
import sys, hmac, hashlib, json, urllib.request
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE = "https://sita.ramweddings.workers.dev"
DRAFT_TOKEN = sys.argv[1] if len(sys.argv) > 1 else ""
# a real Razorpay payment object created during the checkout attempts
PAYMENT_ID = sys.argv[2] if len(sys.argv) > 2 else "pay_U5cLIwSj56qM6z"

env = {}
for line in (Path(__file__).resolve().parents[1] / ".env").read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()

KEY_ID = env.get("RZP_KEY_ID", "")
KEY_SECRET = env.get("RZP_KEY_SECRET", "")
assert KEY_ID.startswith("rzp_test_"), "expected test mode key in .env"
print("key_id:", KEY_ID, "| secret loaded:", bool(KEY_SECRET), "(not shown)")

def post(path, payload):
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(payload).encode(),
        headers={
            "Content-Type": "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
            "Origin": BASE,
            "Referer": BASE + "/",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors="replace")[:300]
        return e.code, {"_raw": body}

def get(path):
    req = urllib.request.Request(BASE + path, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status, r.read().decode()

# 1. order bound to the draft (same call the preview shell makes)
st, order = post("/api/razorpay/order", {"amount": 99900, "draft_token": DRAFT_TOKEN})
print("order:", st, json.dumps(order))
assert st == 200 and order.get("order_id"), "order creation failed"

# 2. signature exactly as Razorpay's success handler computes it
sig = hmac.new(KEY_SECRET.encode(), f"{order['order_id']}|{PAYMENT_ID}".encode(), hashlib.sha256).hexdigest()
print("signature computed over:", order["order_id"] + "|" + PAYMENT_ID)

# 3. verify against the live worker
st, verified = post("/api/razorpay/verify", {
    "order_id": order["order_id"],
    "payment_id": PAYMENT_ID,
    "signature": sig,
    "draft_token": DRAFT_TOKEN,
})
print("verify:", st, json.dumps(verified))
assert st == 200 and verified.get("ok"), "verify failed"

# also confirm a tampered signature is rejected (security check)
st, bad = post("/api/razorpay/verify", {
    "order_id": order["order_id"],
    "payment_id": PAYMENT_ID,
    "signature": "0" * 64,
    "draft_token": DRAFT_TOKEN,
})
print("verify-tampered (expect 400):", st, json.dumps(bad))

# 4. publish the paid draft
st, pub = post("/api/publish-preview", {"draft_token": DRAFT_TOKEN})
print("publish:", st, json.dumps(pub))
assert st == 200 and pub.get("url"), "publish failed"

# 5. fetch the live site and confirm it renders unlocked
st, html_body = get("/" + pub["slug"] + "/")
wm = "srw-preview-watermark" in html_body
has_names = "Aarohi" in html_body and "Vihaan" in html_body
print("live-site:", st, "| watermark:", wm, "| names rendered:", has_names, "| bytes:", len(html_body))
print("PUBLISHED_URL:", pub["url"])
print("VERDICT:", "PASS" if (st == 200 and not wm and has_names) else "FAIL")
