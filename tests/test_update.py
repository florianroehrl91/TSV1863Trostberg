"""Update notice: when the server has a newer build than the running app, the app offers to reload."""

import functools
import http.server
import json
import shutil
import threading
from collections.abc import Iterator
from pathlib import Path

import pytest
from conftest import APP
from playwright.sync_api import Browser, expect


@pytest.fixture
def server_copy(tmp_path: Path) -> Iterator[tuple[str, Path]]:
    """Serve a copy of docs/ so the test can publish a 'new version' without touching the real build."""
    site = tmp_path / "site"
    shutil.copytree(APP.parent, site)
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(site))
    handler.log_message = lambda *args: None
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/", site
    server.shutdown()


def test_no_notice_for_current_version(browser: Browser, server_copy: tuple[str, Path]) -> None:
    url, _ = server_copy
    page = browser.new_page()
    page.goto(url)
    page.evaluate("checkForUpdate()")
    page.wait_for_timeout(500)
    expect(page.locator("#updateBanner")).to_be_hidden()
    page.context.close()


def test_notice_when_newer_version_is_online(browser: Browser, server_copy: tuple[str, Path]) -> None:
    url, site = server_copy
    page = browser.new_page()
    page.goto(url)
    version = json.loads((site / "version.json").read_text(encoding="utf-8"))
    (site / "version.json").write_text(json.dumps({**version, "build": "00000000"}), encoding="utf-8")
    page.evaluate("checkForUpdate()")
    expect(page.locator("#updateBanner")).to_be_visible()
    expect(page.locator("#updateBanner")).to_contain_text("Neue Version verfügbar")
    with page.expect_navigation():
        page.click("#updateReload")
    page.context.close()


def test_sample_loads_offline_after_install(browser: Browser, server_copy: tuple[str, Path]) -> None:
    """The .22 sample is no longer inside the page; the service worker must have cached it for offline use."""
    url, _ = server_copy
    context = browser.new_context()
    page = context.new_page()
    page.goto(url)
    page.evaluate("navigator.serviceWorker.ready")
    page.wait_for_timeout(1000)
    context.set_offline(True)
    page.reload()
    page.click("#clubNav [data-go=measure]")
    page.evaluate("document.getElementById('sample').click()")
    page.wait_for_function("() => img && center && hits.length > 0", timeout=30000)
    assert page.evaluate("hits.length") == 4
    context.close()
