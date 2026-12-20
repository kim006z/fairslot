"""Capture real screenshots of Fairslot from the local site, for docs and the demo video.

Serves the project folder from a throwaway localhost server (ES modules need http), then
drives headless Chromium: desktop full page, each section, the second scenario, a phone
viewport, the copy button and the .ics download.
"""
from __future__ import annotations

import functools
import http.server
import pathlib
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screenshots"
SHOTS.mkdir(exist_ok=True)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):  # keep the console clean
        pass


def serve():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, f"http://127.0.0.1:{port}/"


def main() -> None:
    httpd, url = serve()
    errors: list[str] = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1440, "height": 1000}, device_scale_factor=1, accept_downloads=True)
        pg = ctx.new_page()
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(url)
        pg.wait_for_selector("#pick-heading")
        pg.wait_for_timeout(400)
        pg.screenshot(path=str(SHOTS / "01-overview.png"))
        pg.screenshot(path=str(SHOTS / "01-overview-full.png"), full_page=True)

        def scroll_to(sel):
            pg.evaluate("(sel) => document.querySelector(sel).scrollIntoView({block: 'start'})", sel)
            pg.wait_for_timeout(250)

        # pick panel close-up
        scroll_to("#pick-heading")
        pg.screenshot(path=str(SHOTS / "02-pick.png"))
        print("pick:", pg.inner_text("#pick-heading"))

        # plans comparison
        scroll_to("#plans-heading")
        pg.screenshot(path=str(SHOTS / "03-plans.png"))

        # candidate table
        scroll_to("#cand-heading")
        pg.screenshot(path=str(SHOTS / "04-candidates.png"))

        # members
        scroll_to("#members-heading")
        pg.screenshot(path=str(SHOTS / "04b-members.png"))

        # heatmap
        scroll_to("#heat-heading")
        pg.screenshot(path=str(SHOTS / "05-heatmap.png"))

        # second scenario: no full overlap
        pg.click("button[data-team='reading']")
        pg.wait_for_timeout(400)
        pg.evaluate("() => document.querySelector('#pick-heading').scrollIntoView({block: 'start'})")
        pg.wait_for_timeout(200)
        pg.screenshot(path=str(SHOTS / "06-reading-fallback.png"))
        print("reading pick:", pg.inner_text("#pick-heading"))

        # .ics download works
        with pg.expect_download() as dl_info:
            pg.click("#ics-btn")
        dl = dl_info.value
        ics_path = ROOT / "media" / "fairslot-plan.ics"
        dl.save_as(str(ics_path))
        print("ics:", ics_path.name, ics_path.stat().st_size, "bytes")

        # copy button (clipboard permission in headless Chromium)
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=url.rstrip("/"))
        pg.click("button[data-team='capstone']")
        pg.wait_for_timeout(300)
        pg.click("#copy-btn")
        pg.wait_for_timeout(300)
        print("copy msg:", pg.inner_text("#copy-msg"))

        # phone viewport
        pg2 = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        pg2.goto(url)
        pg2.wait_for_selector("#pick-heading")
        pg2.wait_for_timeout(400)
        pg2.screenshot(path=str(SHOTS / "07-phone.png"))
        overflow = pg2.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
        print("phone horizontal overflow px:", overflow)
        b.close()

    httpd.shutdown()
    if errors:
        print("CONSOLE ERRORS:")
        for e in errors:
            print("  ", e)
    else:
        print("no console errors")
    print("screenshots saved in", SHOTS)


if __name__ == "__main__":
    main()
