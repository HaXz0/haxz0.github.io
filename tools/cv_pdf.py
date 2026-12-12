#!/usr/bin/env python3
"""Prints the CV page to src/static/leo-van-dalfsen-cv.pdf with headless Firefox.

    python3 tools/cv_pdf.py

Needs Firefox and geckodriver on the PATH. It builds the site, serves dist/ on a spare port for the
length of the run, and asks Firefox to print /cv/ on A4. Run it again whenever the CV changes, then
commit the PDF.

Set GECKODRIVER_URL (for example http://127.0.0.1:4444) to use a driver that is already running.
"""
from __future__ import annotations

import base64
import functools
import json
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / "src" / "static" / "leo-van-dalfsen-cv.pdf"


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def call(base: str, method: str, path: str, body: dict | None = None) -> dict:
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(base + path, data=data, method=method,
                                     headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read())["value"]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main() -> int:
    subprocess.run([sys.executable, str(ROOT / "build.py")], check=True)
    site_port, driver_port = free_port(), free_port()
    server = ThreadingHTTPServer(("127.0.0.1", site_port), functools.partial(Quiet, directory=str(ROOT / "dist")))
    threading.Thread(target=server.serve_forever, daemon=True).start()

    base = os.environ.get("GECKODRIVER_URL", "").rstrip("/")
    driver = None
    if not base:
        driver = subprocess.Popen(["geckodriver", "--port", str(driver_port)],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        base = f"http://127.0.0.1:{driver_port}"
    session = None
    try:
        for _ in range(100):
            try:
                call(base, "GET", "/status")
                break
            except OSError:
                time.sleep(0.2)
        session = call(base, "POST", "/session", {"capabilities": {"alwaysMatch": {
            "browserName": "firefox", "moz:firefoxOptions": {"args": ["-headless"]}}}})["sessionId"]
        call(base, "POST", f"/session/{session}/url", {"url": f"http://127.0.0.1:{site_port}/cv/"})
        time.sleep(1.5)  # let the web fonts load
        pdf = call(base, "POST", f"/session/{session}/print", {
            "page": {"width": 21.0, "height": 29.7},
            "margin": {"top": 1.4, "bottom": 1.4, "left": 1.5, "right": 1.5},
            "background": False, "shrinkToFit": True,
        })
        TARGET.write_bytes(base64.b64decode(pdf))
        print(f"wrote {TARGET.relative_to(ROOT)}, {TARGET.stat().st_size // 1024} KB")
        return 0
    finally:
        if session:
            try:
                call(base, "DELETE", f"/session/{session}")
            except OSError:
                pass
        if driver:
            try:
                driver.terminate()
            except OSError as error:
                print(f"could not stop geckodriver (pid {driver.pid}): {error}")
        server.shutdown()


if __name__ == "__main__":
    raise SystemExit(main())
