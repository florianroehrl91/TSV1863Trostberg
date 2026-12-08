"""Shared fixtures: a headless Chromium page with the built app (docs/index.html) and photo helpers."""

from __future__ import annotations

import base64
import functools
import http.server
import math
import threading
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import pytest
from playwright.sync_api import Browser, Page, Playwright, sync_playwright

ROOT = Path(__file__).parent.parent
APP = ROOT / "docs" / "index.html"
TARGETS = ROOT / "target"

# Hand-marked hole centres (photo pixels) of the test photos in target/.
REAL_PHOTOS: dict[str, list[tuple[int, int]]] = {
    "Target Test 1.webp": [(540, 603), (543, 686), (598, 722), (720, 710), (622, 787), (592, 820), (655, 852), (577, 882), (522, 918), (630, 1175)],
    "Target Test 2.webp": [(794, 504), (770, 673), (605, 689), (819, 780), (697, 846), (931, 889), (638, 890), (1079, 963), (696, 981), (599, 1116)],
    "Target Test 3.webp": [
        (860, 441), (894, 566), (520, 577), (550, 609), (730, 653), (808, 662), (838, 742), (828, 785),
        (819, 826), (608, 777), (945, 773), (695, 888), (722, 880), (949, 920), (397, 1061),
    ],
}  # fmt: skip


@pytest.fixture(scope="session")
def app_url() -> Iterator[str]:
    """Serve docs/ on localhost: a secure context like GitHub Pages (IndexedDB, service worker, camera)."""
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(APP.parent))
    handler.log_message = lambda *args: None
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}/"
    server.shutdown()


@pytest.fixture(scope="session")
def playwright() -> Iterator[Playwright]:
    with sync_playwright() as p:
        yield p


@pytest.fixture(scope="session")
def browser(playwright: Playwright) -> Iterator[Browser]:
    b = playwright.chromium.launch()
    yield b
    b.close()


@pytest.fixture
def page(browser: Browser, app_url: str) -> Iterator[Page]:
    context = browser.new_context(viewport={"width": 1200, "height": 900}, accept_downloads=True)
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(app_url)
    yield page
    context.close()
    assert not errors, f"JavaScript errors: {errors}"


def go(page: Page, view: str) -> None:
    """Switch view via the bottom navigation (home, dates, measure, history, profile)."""
    page.click(f"#clubNav [data-go={view}]")


def type_text(page: Page, selector: str, text: str) -> None:
    """Enter text like the user; set directly because headless Chromium in WSL drops keyboard text input."""
    page.eval_on_selector(selector, "(e, t) => { e.focus(); e.value = t; e.dispatchEvent(new Event('input', {bubbles: true})); }", text)


def data_url(path: Path) -> str:
    mime = {".jpg": "jpeg", ".jpeg": "jpeg", ".webp": "webp", ".png": "png"}[path.suffix.lower()]
    return f"data:image/{mime};base64," + base64.b64encode(path.read_bytes()).decode()


@dataclass
class Evaluation:
    status: str
    center: tuple[float, float] | None
    radius: float | None
    hits: list[tuple[float, float]]
    to_app: list[list[float]]  # 3x3: original photo pixels -> app pixels (scaling / straightening)
    total: str

    def map(self, point: tuple[float, float]) -> tuple[float, float]:
        m = self.to_app
        w = m[2][0] * point[0] + m[2][1] * point[1] + m[2][2]
        return ((m[0][0] * point[0] + m[0][1] * point[1] + m[0][2]) / w, (m[1][0] * point[0] + m[1][1] * point[1] + m[1][2]) / w)

    def match(self, truth: list[tuple[float, float]]) -> tuple[int, int]:
        """(found, false) when comparing detected hits with true hole centres given in photo pixels."""
        assert self.radius
        left = list(self.hits)
        found = 0
        for t in (self.map(p) for p in truth):
            best = min(left, key=lambda h: math.dist(h, t), default=None)
            if best and math.dist(best, t) <= self.radius * 0.03:
                left.remove(best)
                found += 1
        return found, len(left)


def evaluate_photo(page: Page, path: Path, profile: str = "precision") -> Evaluation:
    """Load a photo like the user does and return the automatic evaluation."""
    page.evaluate(
        "async ([d, p]) => { const s = document.getElementById('profile'); s.value = p; s.onchange(); await loadPhoto(d); }",
        [data_url(path), profile],
    )
    r = page.evaluate(
        "() => ({status: document.getElementById('status').textContent, center: center && [center.x, center.y], radius,"
        " hits: hits.map(h => [h.x, h.y]), to_app: rectification, total: document.getElementById('total').textContent})"
    )
    return Evaluation(
        r["status"], tuple(r["center"]) if r["center"] else None, r["radius"], [tuple(h) for h in r["hits"]], r["to_app"], r["total"]
    )
