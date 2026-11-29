"""
E2E payment test for https://sita.ramweddings.workers.dev/
Drives the full preview -> unlock -> Razorpay (test mode) -> verify -> publish flow.
Tries UPI (test VPA success@razorpay) first; falls back to the test card flow.

Run: python rzp_e2e_test.py <preview_url> [headed]
"""
import sys, time, json
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass
from playwright.sync_api import sync_playwright

BASE = "https://sita.ramweddings.workers.dev"
PREVIEW_URL = sys.argv[1] if len(sys.argv) > 1 else BASE + "/preview/"
HEADED = len(sys.argv) > 2 and sys.argv[2] == "headed"
SHOT_DIR = r"D:\Wedding website\Framer\_tools\rzp_shots"

import os
os.makedirs(SHOT_DIR, exist_ok=True)

def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)

def shot(page, name):
    page.screenshot(path=os.path.join(SHOT_DIR, f"{name}.png"))
    log(f"shot: {name}.png")

def run():
    log(f"opening {PREVIEW_URL} (headed={HEADED})")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not HEADED, args=["--disable-blink-features=AutomationControlled"])
        ctx = browser.new_context(
            viewport={"width": 1280, "height": 800},
            locale="en-IN",
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        )
        page = ctx.new_page()
        console_errors = []
        failed_urls = []
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: console_errors.append(str(e)))
        page.on("requestfailed", lambda r: failed_urls.append(f"{r.url[:120]} :: {r.failure}"))
        def on_resp(r):
            if r.status >= 400 and "razorpay" in r.url:
                try:
                    body = r.text()[:500]
                except Exception:
                    body = "(body unavailable)"
                failed_urls.append(f"{r.url[:160]} :: HTTP {r.status} :: {body}")
            elif r.status >= 400:
                failed_urls.append(f"{r.url[:120]} :: HTTP {r.status}")
        page.on("response", on_resp)

        page.goto(PREVIEW_URL, wait_until="domcontentloaded", timeout=45000)
        page.wait_for_timeout(2500)
        shot(page, "01-preview")

        # 1. click unlock
        unlock = page.get_by_role("button", name="Unlock for ₹999")
        unlock.wait_for(state="visible", timeout=15000)
        unlock.click()
        log("clicked unlock; waiting for Razorpay frame")
        page.wait_for_timeout(7000)
        shot(page, "02-checkout-open")

        rzp = page.frame_locator("iframe.razorpay-checkout-frame")

        def dump_checkout(tag):
            """print the checkout's visible headings/buttons for diagnosis"""
            try:
                texts = rzp.locator("h1, h2, h3, h4, button, [role='button']").all_text_contents()
                uniq = [t.strip().replace("\n", " ")[:60] for t in texts if t.strip()]
                log(f"[{tag}] UI: {uniq[:25]}")
            except Exception as e:
                log(f"[{tag}] dump failed: {type(e).__name__}")

        # 0. fresh sessions ask for contact (mobile number) first — its backdrop
        #    intercepts all clicks behind it, so handle it before anything else
        try:
            mob = rzp.get_by_placeholder("Mobile number")
            if mob.count() > 0:
                mob.first.fill("9547841100")
                page.wait_for_timeout(400)
                shot(page, "02b-contact-filled")
                try:
                    rzp.get_by_role("button", name="Continue").first.click(timeout_ms=8000)
                except Exception:
                    rzp.get_by_role("button", name="Continue").first.evaluate("el => el.click()")
                log("submitted contact number")
                page.wait_for_timeout(2500)
                shot(page, "02c-after-contact")
        except Exception as e:
            log(f"contact step skipped/failed: {e}")

        paid = False
        # ---- path A: UPI with test VPA ----
        try:
            log("trying UPI path")
            upi_btn = rzp.get_by_role("button", name="UPI").first
            upi_btn.wait_for(state="visible", timeout=10000)
            upi_btn.click()
            page.wait_for_timeout(2000)
            shot(page, "03-upi-pane")
            # look for the VPA input
            vpa = rzp.get_by_placeholder("success@razorpay").or_(
                rzp.get_by_placeholder("yourname@upi")).or_(
                rzp.get_by_placeholder("Enter UPI ID")).or_(
                rzp.locator("input[name='vpa']"))
            if vpa.count() > 0:
                vpa.first.fill("success@razorpay")
                page.wait_for_timeout(500)
                shot(page, "04-vpa-filled")
                pay = rzp.get_by_role("button", name="Pay ₹999").or_(
                    rzp.locator("button:has-text('Pay')"))
                pay.first.click()
                log("clicked Pay (UPI)")
                paid = True
        except Exception as e:
            log(f"UPI path failed: {e}")

        # ---- path C: netbanking (test mode shows a simulated bank page with
        #      an explicit Success button — no card authentication involved) ----
        if not paid:
            try:
                log("trying netbanking path")
                nb_btn = rzp.get_by_role("button", name="Netbanking").first
                nb_btn.wait_for(state="visible", timeout=8000)
                nb_btn.click()
                page.wait_for_timeout(2000)
                shot(page, "10-netbanking-pane")
                dump_checkout("netbanking-pane")
                # pick a bank row (HDFC / ICICI / SBI …)
                bank = rzp.locator("[role='button']:has-text('HDFC'), [role='button']:has-text('ICICI'), [role='button']:has-text('State Bank'), [role='button']:has-text('SBIN')")
                if bank.count() == 0:
                    raise RuntimeError("no bank row found")
                bank.first.click()
                log("selected bank")
                page.wait_for_timeout(2000)
                shot(page, "11-bank-selected")
                dump_checkout("bank-selected")
                # pay
                for attempt in range(3):
                    try:
                        rzp.locator("button.bg-cta, button[class*='bg-cta']").first.evaluate("el => el.click()")
                        log(f"JS-clicked pay button (attempt {attempt + 1})")
                        break
                    except Exception:
                        page.wait_for_timeout(1500)
                paid = True
                # the simulated bank page may live inside the checkout frame or
                # a nested iframe; find a Success button and press it
                approved = False
                for i in range(25):
                    page.wait_for_timeout(2000)
                    for frame in (rzp, page.frame_locator("iframe").first):
                        try:
                            succ = frame.locator("button:has-text('Success'), button:has-text('SUCCESS'), button:has-text('Pay Success'), input[value='SUCCESS']")
                            if succ.count() > 0:
                                succ.first.click(timeout_ms=5000)
                                approved = True
                                log(f"clicked Success on bank page (t+{(i + 1) * 2}s)")
                                break
                        except Exception:
                            pass
                    if approved:
                        break
                    if i in (2, 6):
                        shot(page, f"12-bank-page-{(i + 1) * 2}s")
                        dump_checkout(f"bank-page-{(i + 1) * 2}s")
                shot(page, "13-after-bank")
                paid = paid and approved
            except Exception as e:
                log(f"netbanking path failed: {e}")
                paid = False

        # ---- path B: test card ----
        if not paid:
            try:
                log("trying card path")
                cards_btn = rzp.get_by_role("button", name="Cards").first
                cards_btn.wait_for(state="visible", timeout=8000)
                cards_btn.click()
                page.wait_for_timeout(1500)
                rzp.get_by_role("textbox", name="Card Number").fill("4100 2800 0000 1007")
                rzp.get_by_role("textbox", name="MM / YY").fill("12/30")
                rzp.get_by_role("textbox", name="CVV").fill("123")
                # name on card + email appear after card fields autofill
                page.wait_for_timeout(800)
                name_f = rzp.get_by_role("textbox", name="Enter name on card")
                if name_f.count() > 0:
                    name_f.fill("Test User")
                email_f = rzp.get_by_placeholder("Enter Email")
                if email_f.count() > 0:
                    email_f.fill("test@example.com")
                # do NOT tick the save-card checkbox — it triggers an OTP screen
                # for tokenization; leaving it unticked shows only the consent
                # dialog whose "Maybe later" click is reliable
                page.wait_for_timeout(400)
                shot(page, "05-card-filled")
                rzp.get_by_role("button", name="Continue").click()
                log("clicked Continue (card)")
                page.wait_for_timeout(3000)
                shot(page, "06-after-continue")
                # save-card consent dialog — dismiss via KEYBOARD: focus the
                # CVV field (focus is immune to overlays), then Tab forward to
                # reach "Maybe later" and press Enter. Verify by re-dumping UI.
                later = rzp.get_by_role("button", name="Maybe later")
                if later.count() > 0:
                    dismissed = False
                    try:
                        later.first.click(timeout_ms=4000)
                        dismissed = True
                        log("clicked Maybe later")
                    except Exception:
                        log("pointer click on Maybe later intercepted")
                    if not dismissed:
                        try:
                            cvv = rzp.get_by_role("textbox", name="CVV")
                            cvv.first.evaluate("el => el.focus()")
                            page.wait_for_timeout(300)
                            # CVV -> (email?) -> save checkbox -> Maybe later
                            active = ""
                            for i in range(8):
                                page.keyboard.press("Tab")
                                page.wait_for_timeout(200)
                                try:
                                    active = rzp.locator(":focus").first.evaluate(
                                        "el => (el.textContent || el.placeholder || el.name || '').trim()")
                                except Exception:
                                    active = "?"
                                log(f"tab {i + 1}: focus={active[:40]}")
                                if "Maybe later" in active:
                                    page.keyboard.press("Enter")
                                    dismissed = True
                                    log("Enter on Maybe later via keyboard")
                                    break
                        except Exception as e:
                            log(f"keyboard dismiss failed: {type(e).__name__}")
                    page.wait_for_timeout(2500)
                dump_checkout("after-dismiss")
                shot(page, "06b-after-dismiss")
                # the pay button re-renders rapidly (detach-on-click). Pay
                # EXACTLY ONCE per attempt — rapid double-firing creates two
                # competing payments that cancel each other at authentication.
                # After each click, wait for the pay screen to disappear.
                page.wait_for_timeout(1500)

                def pay_screen_visible():
                    try:
                        return rzp.locator("button.bg-cta, button[class*='bg-cta']").first.count() > 0
                    except Exception:
                        return False

                clicked = False
                for attempt in range(3):
                    try:
                        rzp.locator("button.bg-cta, button[class*='bg-cta']").first.evaluate(
                            "el => el.click()")
                        clicked = True
                        log(f"JS-clicked pay button (attempt {attempt + 1})")
                    except Exception:
                        log(f"pay JS-click failed (attempt {attempt + 1})")
                    for _ in range(5):
                        page.wait_for_timeout(2000)
                        if not pay_screen_visible():
                            break
                    if not pay_screen_visible():
                        break
                if not clicked:
                    log("could not JS-click pay button")
                # capture what the auth step actually shows (single pay click)
                for i in range(6):
                    page.wait_for_timeout(2000)
                    dump_checkout(f"post-pay-{(i + 1) * 2}s")
                    shot(page, f"07-post-pay-{(i + 1) * 2}s")
                # watch for the explicit failure screen so we don't wait 60s
                failed_screen = False
                for _ in range(6):
                    page.wait_for_timeout(2000)
                    try:
                        neg = rzp.get_by_text("Payment could not be completed")
                        if neg.count() > 0:
                            failed_screen = True
                            break
                    except Exception:
                        pass
                shot(page, "07-after-pay")
                paid = clicked and not failed_screen
                if failed_screen:
                    log("Razorpay showed 'Payment could not be completed'")
            except Exception as e:
                log(f"card path failed: {e}")

        if not paid:
            shot(page, "98-stuck")
            log("ERROR: could not complete payment")
            print("CONSOLE_ERRORS:", json.dumps(console_errors[-10:], indent=1))
            print("FAILED_URLS:", json.dumps(failed_urls[-15:], indent=1))
            browser.close()
            sys.exit(2)

        # 2. wait for verify + publish redirect to the live site
        log("payment submitted; waiting for publish redirect (up to 60s)")
        final_url = ""
        for i in range(30):
            page.wait_for_timeout(2000)
            final_url = page.url
            status = page.evaluate("() => { const s = document.getElementById('status'); return s ? s.textContent : ''; }")
            log(f"t+{(i+1)*2}s url={final_url[:100]} status={status[:80]}")
            if "/preview/" not in final_url:
                break
        shot(page, "08-final")
        log(f"FINAL URL: {final_url}")

        # 3. verify published site renders and has no watermark
        if "/preview/" not in final_url:
            page.wait_for_timeout(2500)
            wm = page.evaluate("() => !!document.getElementById('srw-preview-watermark')")
            title = page.title()
            body_len = page.evaluate("() => document.body.innerText.length")
            log(f"title={title} watermark={wm} bodyLen={body_len}")
            print("RESULT:", json.dumps({
                "final_url": final_url,
                "title": title,
                "watermark": wm,
                "body_len": body_len,
                "console_errors": console_errors[-10:],
            }, indent=1))
        else:
            log("ERROR: still on preview page after payment")
            print("CONSOLE_ERRORS:", json.dumps(console_errors[-10:], indent=1))
            print("FAILED_URLS:", json.dumps(failed_urls[-15:], indent=1))
            browser.close()
            sys.exit(3)
        browser.close()

run()
