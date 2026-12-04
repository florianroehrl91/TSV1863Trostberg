"""Automatic target and hole detection on the real test photos, including angled versions."""

import math
from pathlib import Path

import numpy as np
import pytest
from conftest import REAL_PHOTOS, TARGETS, evaluate_photo
from PIL import Image
from playwright.sync_api import Page

# Minimum hits found per photo (current state; raise when detection improves, never lower silently).
EXPECTED_FOUND = {"Target Test 1.webp": 9, "Target Test 2.webp": 10, "Target Test 3.webp": 15}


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
