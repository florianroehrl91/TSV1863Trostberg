"""Automatic target and hole detection on the real test photos, including angled versions."""

import math
from pathlib import Path

import numpy as np
import pytest
from conftest import REAL_PHOTOS, TARGETS, evaluate_photo
from PIL import Image, ImageFilter
from playwright.sync_api import Page

# Minimum hits found per photo (current state; raise when detection improves, never lower silently).
EXPECTED_FOUND = {"Target Test 1.webp": 10, "Target Test 2.webp": 10, "Target Test 3.webp": 15}


@pytest.mark.parametrize("name", list(REAL_PHOTOS))
def test_real_photo(page: Page, name: str) -> None:
    evaluation = evaluate_photo(page, TARGETS / name)
    assert evaluation.center, evaluation.status
    assert "inneren Ringlinien geprüft" in evaluation.status
    found, false = evaluation.match(REAL_PHOTOS[name])
    assert found >= EXPECTED_FOUND[name]
    assert false == 0


def tilted(source: Path, out: Path, ax_deg: float, ay_deg: float) -> np.ndarray:
    """Re-photograph a photo with a tilted camera; returns the 3x3 source -> tilted homography."""
    image = Image.open(source).convert("RGB")
    w, h = image.size
    f = 1.2 * max(w, h)
    ax, ay = math.radians(ax_deg), math.radians(ay_deg)
    rx = np.array([[1, 0, 0], [0, math.cos(ax), -math.sin(ax)], [0, math.sin(ax), math.cos(ax)]])
    ry = np.array([[math.cos(ay), 0, math.sin(ay)], [0, 1, 0], [-math.sin(ay), 0, math.cos(ay)]])
    rot = ry @ rx
    k = np.array([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1]])
    t = np.array([[1, 0, -w / 2], [0, 1, -h / 2], [0, 0, 1]])
    hom = k @ np.column_stack([rot[:, 0], rot[:, 1], [0, 0, f]]) @ t / f
    inv = np.linalg.inv(hom)
    coeffs = (inv / inv[2, 2]).flatten()[:8].tolist()
    image.transform((w, h), Image.Transform.PERSPECTIVE, coeffs, Image.Resampling.BICUBIC, fillcolor=(120, 120, 120)).save(out, quality=92)
    return hom


@pytest.mark.parametrize(("ax", "ay"), [(25, 0), (0, -22), (18, 15)])
def test_angled_photo_is_straightened(page: Page, tmp_path: Path, ax: float, ay: float) -> None:
    name = "Target Test 2.webp"
    hom = tilted(TARGETS / name, tmp_path / "tilted.jpg", ax, ay)
    evaluation = evaluate_photo(page, tmp_path / "tilted.jpg")
    assert evaluation.center, evaluation.status
    assert "entzerrt" in evaluation.status

    def project(p: tuple[float, float]) -> tuple[float, float]:
        v = hom @ [p[0], p[1], 1]
        return (v[0] / v[2], v[1] / v[2])

    found, false = evaluation.match([project(p) for p in REAL_PHOTOS[name]])
    assert found == 10 and false == 0
    # Same rings as the straight photo: the score must not change through straightening.
    assert evaluation.total == evaluate_photo(page, TARGETS / name).total


def test_straight_photo_is_not_resampled(page: Page) -> None:
    evaluation = evaluate_photo(page, TARGETS / "Target Test 2.webp")
    assert "entzerrt" not in evaluation.status


def difficult(source: Path, out: Path, kind: str) -> np.ndarray:
    """Difficult photo variant; returns the 3x3 source -> variant pixel mapping."""
    image = Image.open(source).convert("RGB")
    a = np.asarray(image, np.float32)
    h, w = a.shape[:2]
    mapping = np.eye(3)
    if kind == "light gradient":
        a = a * np.linspace(0.3, 1.1, w)[None, :, None]
    elif kind == "shadow":
        yy, xx = np.mgrid[0:h, 0:w]
        shade = Image.fromarray(np.where(xx + yy * 0.6 < w * 0.75, 115, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(12))
        a = a * (np.asarray(shade, np.float32) / 255)[..., None]
    elif kind == "dark surroundings":  # tight crop around the cream rings on a dark table
        canvas = Image.new("RGB", (1500, 1500), (25, 25, 25))
        crop = image.crop((80, 90, 1460, 1470)).resize((1173, 1173))
        canvas.paste(crop, (160, 160))
        scale = 1173 / 1380
        mapping = np.array([[scale, 0, 160 - 80 * scale], [0, scale, 160 - 90 * scale], [0, 0, 1]])
        a = np.asarray(canvas, np.float32)
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(out, quality=92)
    return mapping


@pytest.mark.parametrize("kind", ["light gradient", "shadow", "dark surroundings"])
def test_difficult_photo(page: Page, tmp_path: Path, kind: str) -> None:
    name = "Target Test 2.webp"
    mapping = difficult(TARGETS / name, tmp_path / "difficult.jpg", kind)
    evaluation = evaluate_photo(page, tmp_path / "difficult.jpg")
    assert evaluation.center, evaluation.status
    assert "inneren Ringlinien geprüft" in evaluation.status

    def to_variant(p: tuple[float, float]) -> tuple[float, float]:
        v = mapping @ [p[0], p[1], 1]
        return (v[0] / v[2], v[1] / v[2])

    found, false = evaluation.match([to_variant(p) for p in REAL_PHOTOS[name]])
    assert found >= 8 and false == 0


def test_angled_photo_with_light_gradient(page: Page, tmp_path: Path) -> None:
    hom = tilted(TARGETS / "Target Test 2.webp", tmp_path / "tilted.jpg", 22, 0)
    difficult(tmp_path / "tilted.jpg", tmp_path / "tilted_gradient.jpg", "light gradient")
    evaluation = evaluate_photo(page, tmp_path / "tilted_gradient.jpg")
    assert evaluation.center, evaluation.status
    assert "entzerrt" in evaluation.status
    found, false = evaluation.match([tuple((hom @ [x, y, 1])[:2] / (hom @ [x, y, 1])[2]) for x, y in REAL_PHOTOS["Target Test 2.webp"]])
    assert found >= 8 and false == 0


# Phone photo (Galaxy S23 Ultra, 4000x3000, EXIF rotation) of a precision target with 9 hand-made holes:
# 7 in the black, 2 on the cream; a diagonal glare crosses the black. Positions in app pixels after straightening.
PHONE_HOLES = [(539, 739), (450, 834), (672, 840), (363, 942), (871, 936), (803, 1174), (860, 1285), (1064, 1200), (1133, 1249)]


@pytest.mark.parametrize("profile", ["teiler", "precision"])
def test_phone_photo_with_glare(page: Page, profile: str) -> None:
    evaluation = evaluate_photo(page, TARGETS / "Handy Test 1.jpg", profile)
    assert "inneren Ringlinien geprüft" in evaluation.status  # was: "Nur Außenrand erkannt"
    assert "entzerrt" in evaluation.status  # slight phone tilt: rings shifted against each other
    left, found = list(evaluation.hits), 0
    for t in PHONE_HOLES:
        best = min(left, key=lambda h: math.dist(h, t), default=None)
        if best and math.dist(best, t) <= evaluation.radius * 0.035:
            left.remove(best)
            found += 1
    # Current state with hand-made holes (raise when detection improves, never lower silently).
    assert found >= 5 and len(left) <= 1
