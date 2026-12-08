"""Live camera with aiming guide, fed by Chromium's fake camera playing a target photo."""

from pathlib import Path

import numpy as np
import pytest
from conftest import TARGETS, go
from PIL import Image
from playwright.sync_api import Playwright, expect


def write_y4m(image: Image.Image, path: Path, frames: int = 20) -> None:
    w, h = image.size
    ycbcr = np.asarray(image.convert("YCbCr"))
    planes = ycbcr[..., 0].tobytes() + ycbcr[::2, ::2, 1].tobytes() + ycbcr[::2, ::2, 2].tobytes()
    with path.open("wb") as f:
        f.write(f"YUV4MPEG2 W{w} H{h} F10:1 Ip A1:1 C420jpeg\n".encode())
        for _ in range(frames):
            f.write(b"FRAME\n" + planes)


def camera_scene(relative_size: float) -> Image.Image:
    target = Image.open(TARGETS / "Target Test 2.webp").convert("RGB")
    canvas = Image.new("RGB", (1280, 720), (90, 85, 80))
    side = int(720 * relative_size)
    target = target.resize((side, int(side * target.height / target.width)))
    canvas.paste(target, ((1280 - target.width) // 2, (720 - target.height) // 2))
    return canvas


@pytest.mark.parametrize(("size", "hint", "capture"), [(0.55, "Näher heran", False), (0.85, "Scheibe erkannt", True)])
def test_live_camera(playwright: Playwright, app_url: str, tmp_path: Path, size: float, hint: str, capture: bool) -> None:
    video = tmp_path / "camera.y4m"
    write_y4m(camera_scene(size), video)
    browser = playwright.chromium.launch(
        args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={video}"]
    )
    try:
        page = browser.new_page(viewport={"width": 420, "height": 860})
        page.goto(app_url)
        go(page, "measure")
        page.click("#liveCamera")
        expect(page.locator("#liveView")).to_be_visible()
        expect(page.locator("#liveHint")).to_contain_text(hint, timeout=10000)
        if capture:
            page.click("#liveShoot")
            expect(page.locator("#liveView")).to_be_hidden()
            page.wait_for_function("() => img && center", timeout=20000)
            assert page.evaluate("hits.length") == 10
            assert page.evaluate("document.getElementById('liveVideo').srcObject") is None  # camera released
        else:
            page.click("#liveCancel")
            expect(page.locator("#liveView")).to_be_hidden()
    finally:
        browser.close()
