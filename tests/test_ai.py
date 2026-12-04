"""The app's JavaScript neural-network inference must match a NumPy reference implementation."""

import base64

import numpy as np
from playwright.sync_api import Page

# Same architecture as ai/train.py: (in, out, kernel, stride, dilation)
LAYERS = [(3, 16, 3, 2, 1), (16, 32, 3, 2, 1), (32, 32, 3, 1, 1), (32, 32, 3, 1, 2), (32, 32, 3, 1, 4), (32, 32, 3, 1, 8), (32, 3, 1, 1, 1)]
SIZE = 96  # small input keeps the NumPy reference fast


def conv2d(x: np.ndarray, w: np.ndarray, b: np.ndarray, stride: int, dilation: int) -> np.ndarray:
    k = w.shape[2]
    pad = dilation * (k // 2)
    xp = np.pad(x, ((0, 0), (pad, pad), (pad, pad)))
    h = (x.shape[1] + 2 * pad - dilation * (k - 1) - 1) // stride + 1
    out = np.tile(b[:, None, None], (1, h, h)).astype(np.float64)
    for ky in range(k):
        for kx in range(k):
            patch = xp[:, ky * dilation : ky * dilation + stride * h : stride, kx * dilation : kx * dilation + stride * h : stride]
            out += np.einsum("oc,chw->ohw", w[:, :, ky, kx], patch)
    return out


def test_holenet_inference_matches_reference(page: Page) -> None:
    rng = np.random.default_rng(0)
    layers, weights = [], []
    for i, o, k, s, d in LAYERS:
        w = (rng.normal(0, 1 / np.sqrt(i * k * k), (o, i, k, k))).astype(np.float16)
        b = rng.normal(0, 0.1, o).astype(np.float16)
        weights.append((w.astype(np.float64), b.astype(np.float64), s, d))
        layers.append(
            {
                "in": i,
                "out": o,
                "k": k,
                "stride": s,
                "dilation": d,
                "w": base64.b64encode(w.tobytes()).decode(),
                "b": base64.b64encode(b.tobytes()).decode(),
            }
        )
    rgba = rng.integers(0, 256, (SIZE, SIZE, 4), dtype=np.uint8)

    spec = {"size": SIZE, "stride": 4, "halfExtent": 1.25, "threshold": 0.4, "layers": layers}
    js = page.evaluate(
        """([spec, rgba]) => { const net = {...spec, layers: spec.layers.map(l => ({...l, w: float16Array(l.w), b: float16Array(l.b)}))};
           const out = runHoleNet(net, Uint8ClampedArray.from(rgba)); return {data: Array.from(out.data), shape: [out.C, out.H, out.W]}; }""",
        [spec, rgba.flatten().tolist()],
    )

    x = rgba[..., :3].transpose(2, 0, 1).astype(np.float64) / 255 - 0.5
    for n, (w, b, s, d) in enumerate(weights):
        x = conv2d(x, w, b, s, d)
        if n < len(weights) - 1:
            x = np.maximum(x, 0)
    result = np.array(js["data"]).reshape(js["shape"])
    assert result.shape == x.shape == (3, SIZE // 4, SIZE // 4)
    assert np.abs(result - x).max() < 1e-3


def test_ai_option_hidden_without_model(page: Page) -> None:
    assert page.evaluate("HOLE_NET") is None
    assert page.evaluate("detectHolesAI()") is None  # falls back to the rule-based detection
