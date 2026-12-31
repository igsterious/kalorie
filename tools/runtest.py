"""Run a self-test page in headless Firefox and print its RESULT block.

Usage: python tools/runtest.py [page]   (default: tools/selftest.html)
Needs the folder served at http://127.0.0.1:8765  (python -m http.server 8765)
"""
import json, sys
from playwright.sync_api import sync_playwright

page_path = sys.argv[1] if len(sys.argv) > 1 else "tools/selftest.html"
url = "http://127.0.0.1:8765/" + page_path

with sync_playwright() as p:
    # a fake camera, so the scanner can be opened headless
    b = p.firefox.launch(headless=True, firefox_user_prefs={
        'media.navigator.streams.fake': True, 'media.navigator.permission.disabled': True})
    pg = b.new_page(viewport={"width": 412, "height": 900})
    logs = []
    pg.on("console", lambda m: logs.append(f"{m.type}: {m.text}"))
    pg.on("pageerror", lambda e: logs.append(f"pageerror: {e}"))
    pg.goto(url)
    pg.wait_for_selector("#selftest", timeout=60000, state="attached")
    txt = pg.inner_text("#selftest")
    b.close()

res = json.loads(txt.split("RESULT:", 1)[1])
if "crashed" in res:
    print("CRASH:", res["crashed"])
    for c in res.get("done", []):
        print(("  ok  " if c["pass"] else "  FAIL") , c["name"], c["info"])
else:
    print(f"{res['total'] - res['failed']}/{res['total']} passed")
    for c in res["fail"]:
        print("  FAIL", c["name"], "|", c["info"])
for e in res.get("errs", []):
    print("  err:", e)
for l in logs:
    if l.startswith(("error", "pageerror")):
        print("  log:", l)
sys.exit(1 if res.get("failed") or "crashed" in res else 0)
