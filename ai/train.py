# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.3", "pillow==11.3.0", "torch==2.8.0"]
#
# [[tool.uv.index]]
# name = "pytorch-cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
#
# [tool.uv.sources]
# torch = { index = "pytorch-cpu" }
# ///
"""Train the offline hole detector (HoleNet) on your own target photos and export it into the app.

Training data are app backups ("Sicherung exportieren"): every saved result contains the photo, the target
centre, the scale and all confirmed hits. Only save results where every hole is marked correctly.

    uv run ai/train.py stats  --data Sicherung_A.json --data Sicherung_B.json
    uv run ai/train.py train  --data Sicherung_A.json --data Sicherung_B.json --epochs 60
    uv run ai/train.py export                     # ai/runs/holenet.pt -> Trostberg_Schiessbuch_v0_8.html
    uv run build_pwa.py

The network sees a 384x384 crop centred on the target (+-1.25 radii of the black edge) and predicts a heat
map of hole centres at stride 4 plus a sub-cell offset. Inference runs in plain JavaScript in the app.
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import math
import random
import re
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageFilter
from torch import nn
from torch.nn import functional as F

ROOT = Path(__file__).parent
RUNS = ROOT / "runs"
CHECKPOINT = RUNS / "holenet.pt"
APP_HTML = ROOT.parent / "Trostberg_Schiessbuch_v0_8.html"
SIZE, STRIDE, HALF_EXTENT = 384, 4, 1.25
GRID = SIZE // STRIDE
BLACK_RADIUS_MM = 100.0
REFERENCE_MM = {
    "precision": 100.0,
    "duel": 250.0,
    "teiler": 100.0,
}  # app profiles: radius of the reference ring

# (in, out, kernel, stride, dilation) - kept small so it runs on a phone in plain JavaScript.
LAYERS = [
    (3, 16, 3, 2, 1),
    (16, 32, 3, 2, 1),
    (32, 32, 3, 1, 1),
    (32, 32, 3, 1, 2),
    (32, 32, 3, 1, 4),
    (32, 32, 3, 1, 8),
    (32, 3, 1, 1, 1),
]


class HoleNet(nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.convs = nn.ModuleList(
            nn.Conv2d(i, o, k, s, padding=d * (k // 2), dilation=d)
            for i, o, k, s, d in LAYERS
        )
        with torch.no_grad():
            self.convs[-1].bias[0] = -4.0  # few hole cells: start with a low heat prior

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        for conv in self.convs[:-1]:
            x = F.relu(conv(x))
        return self.convs[-1](x)  # channel 0: heat logit, 1-2: offset (x, y) in cells


# ---------- data from app backups ----------
@dataclass
class Target:
    id: str
    photo: Image.Image
    centre: tuple[float, float]
    black_radius: float  # pixels
    hits: np.ndarray  # (n, 2) pixels


def load_backups(paths: list[Path]) -> list[Target]:
    targets: dict[str, Target] = {}
    for path in paths:
        data = json.loads(path.read_text(encoding="utf-8"))
        if data.get("format") != "trostberg-schiessbuch":
            raise SystemExit(f"{path}: not a Trostberg Schießbuch backup")
        for r in data["records"]:
            if r["id"] in targets or not r["hits"]:
                continue
            photo = Image.open(
                io.BytesIO(base64.b64decode(r["photo"].split(",", 1)[1]))
            ).convert("RGB")
            black = (
                r["radius"] * BLACK_RADIUS_MM / REFERENCE_MM.get(r["profile"], 100.0)
            )
            hits = np.array([[h["x"], h["y"]] for h in r["hits"]], np.float32)
            # Pre-scale (anti-aliased) to about the network scale, like the app's smooth canvas drawImage.
            f = max(1.0, black / (SIZE / (2 * HALF_EXTENT)))
            small = photo.resize(
                (max(1, round(photo.width / f)), max(1, round(photo.height / f))),
                Image.Resampling.LANCZOS,
            )
            targets[r["id"]] = Target(
                r["id"],
                small,
                (r["center"]["x"] / f, r["center"]["y"] / f),
                black / f,
                hits / f,
            )
    return list(targets.values())


def crop(
    target: Target, rng: random.Random | None
) -> tuple[np.ndarray, np.ndarray, tuple[float, float, float]]:
    """Network input around the target; with rng: random rotation, scale, shift, flips and photo effects.

    Returns pixels, hole centres and the black edge (x, y, radius) in crop pixels."""
    angle = rng.uniform(0, 2 * math.pi) if rng else 0.0
    scale = rng.uniform(0.9, 1.1) if rng else 1.0
    shift = (rng.gauss(0, 0.015), rng.gauss(0, 0.015)) if rng else (0.0, 0.0)
    flip = rng.random() < 0.5 if rng else False
    half = HALF_EXTENT * target.black_radius * scale
    cx, cy = (
        target.centre[0] + shift[0] * target.black_radius,
        target.centre[1] + shift[1] * target.black_radius,
    )
    # Crop pixel (u, v) -> photo pixel: rotate/scale around the crop centre.
    k = 2 * half / SIZE
    co, si = math.cos(angle) * k, math.sin(angle) * k
    fx = -1.0 if flip else 1.0
    a, b, c = co * fx, -si, cx - (co * fx * SIZE / 2 - si * SIZE / 2)
    d, e, f = si * fx, co, cy - (si * fx * SIZE / 2 + co * SIZE / 2)
    image = target.photo.transform(
        (SIZE, SIZE),
        Image.Transform.AFFINE,
        (a, b, c, d, e, f),
        Image.Resampling.BILINEAR,
        fillcolor=(128, 128, 128),
    )
    # Photo pixel -> crop pixel (inverse of the 2x2 part).
    det = a * e - b * d
    px, py = target.hits[:, 0] - c, target.hits[:, 1] - f
    holes = np.stack([(e * px - b * py) / det, (-d * px + a * py) / det], axis=1)
    qx, qy = target.centre[0] - c, target.centre[1] - f
    black = ((e * qx - b * qy) / det, (-d * qx + a * qy) / det, target.black_radius / k)
    if rng:
        if rng.random() < 0.4:
            image = image.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 1.2)))
        if rng.random() < 0.5:
            buffer = io.BytesIO()
            image.save(buffer, "JPEG", quality=rng.randint(45, 90))
            image = Image.open(buffer).convert("RGB")
    pixels = np.asarray(image, np.float32) / 255.0
    if rng:
        pixels = pixels * rng.uniform(0.75, 1.2) * np.array(
            [rng.uniform(0.92, 1.08) for _ in range(3)], np.float32
        ) + rng.uniform(-0.08, 0.08)
    inside = (
        (holes[:, 0] >= 0)
        & (holes[:, 0] < SIZE)
        & (holes[:, 1] >= 0)
        & (holes[:, 1] < SIZE)
    )
    return pixels, holes[inside], black


def targets_for(
    holes: np.ndarray, black: tuple[float, float, float], sigma: float = 0.8
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Heat map, offsets, centre mask and loss weight. Outside the black only labelled holes are trusted,
    because hits there are often not marked (the rule-based detector only searches the black)."""
    heat = np.zeros((GRID, GRID), np.float32)
    offset = np.zeros((2, GRID, GRID), np.float32)
    mask = np.zeros((GRID, GRID), np.float32)
    ys, xs = np.mgrid[0:GRID, 0:GRID]
    for x, y in holes:
        gx, gy = x / STRIDE, y / STRIDE
        cx, cy = int(gx), int(gy)
        heat = np.maximum(
            heat, np.exp(-((xs - cx) ** 2 + (ys - cy) ** 2) / (2 * sigma**2))
        )
        offset[:, cy, cx] = (gx - cx, gy - cy)
        mask[cy, cx] = 1
    heat[mask > 0] = 1.0
    inside = (
        np.hypot((xs + 0.5) * STRIDE - black[0], (ys + 0.5) * STRIDE - black[1])
        <= black[2]
    )
    weight = np.maximum(inside, heat > 0.05).astype(np.float32)
    return heat, offset, mask, weight


class CropDataset(torch.utils.data.Dataset):
    def __init__(self, targets: list[Target], repeats: int, augment: bool) -> None:
        self.targets, self.repeats, self.augment = targets, repeats, augment

    def __len__(self) -> int:
        return len(self.targets) * self.repeats

    def __getitem__(self, i: int) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        pixels, holes, black = crop(
            self.targets[i % len(self.targets)],
            random.Random() if self.augment else None,
        )
        heat, offset, mask, weight = targets_for(holes, black)
        x = torch.from_numpy(np.ascontiguousarray(pixels.transpose(2, 0, 1)) - 0.5)
        return (
            x,
            torch.from_numpy(heat),
            torch.from_numpy(np.concatenate([offset, mask[None], weight[None]])),
        )


def focal_loss(
    logits: torch.Tensor, heat: torch.Tensor, weight: torch.Tensor
) -> torch.Tensor:
    """CenterNet focal loss on the heat map."""
    p = torch.sigmoid(logits).clamp(1e-4, 1 - 1e-4)
    positive = heat.eq(1).float()
    pos = -torch.log(p) * (1 - p) ** 2 * positive
    neg = -torch.log(1 - p) * p**2 * (1 - heat) ** 4 * (1 - positive) * weight
    return (pos.sum() + neg.sum()) / positive.sum().clamp(min=1)


# ---------- training ----------
def decode(out: torch.Tensor, threshold: float) -> list[list[tuple[float, float]]]:
    heat = torch.sigmoid(out[:, 0])
    peaks = (heat == F.max_pool2d(heat[:, None], 3, 1, 1)[:, 0]) & (heat > threshold)
    result = []
    for b in range(out.shape[0]):
        ys, xs = torch.nonzero(peaks[b], as_tuple=True)
        result.append(
            [
                (
                    (x + out[b, 1, y, x]).item() * STRIDE,
                    (y + out[b, 2, y, x]).item() * STRIDE,
                )
                for y, x in zip(ys, xs)
            ]
        )
    return result


def evaluate(model: nn.Module, targets: list[Target], threshold: float = 0.4) -> str:
    """Recall / precision on held-out photos; a hit counts when it is within 1.5 mm of the label."""
    model.eval()
    tp = fn = fp = 0
    with torch.no_grad():
        for t in targets:
            pixels, truth, black = crop(t, None)
            pred = decode(
                model(torch.from_numpy(pixels.transpose(2, 0, 1).copy() - 0.5)[None]),
                threshold,
            )[0]
            # Same rule as the app: only detections inside the black count.
            pred = [q for q in pred if math.dist(q, black[:2]) <= black[2] * 0.98]
            truth = np.array(
                [q for q in truth if math.dist(q, black[:2]) <= black[2] * 0.98]
            ).reshape(-1, 2)
            tol = 1.5 / BLACK_RADIUS_MM * SIZE / (2 * HALF_EXTENT)
            left = list(pred)
            for p in truth:
                best = min(left, key=lambda q: math.dist(q, p), default=None)
                if best and math.dist(best, p) <= tol:
                    left.remove(best)
                    tp += 1
                else:
                    fn += 1
            fp += len(left)
    model.train()
    return f"recall {tp / max(1, tp + fn):.2f} precision {tp / max(1, tp + fp):.2f} (found {tp}, missed {fn}, false {fp})"


def split(
    targets: list[Target], val_fraction: float
) -> tuple[list[Target], list[Target]]:
    ordered = sorted(targets, key=lambda t: t.id)
    random.Random(0).shuffle(ordered)
    n_val = max(1, round(len(ordered) * val_fraction)) if len(ordered) >= 5 else 0
    return ordered[n_val:], ordered[:n_val]


def stats(paths: list[Path]) -> None:
    targets = load_backups(paths)
    holes = sum(len(t.hits) for t in targets)
    print(f"{len(targets)} saved targets with {holes} marked hits")
    if len(targets) < 30:
        print(
            "Hint: aim for at least 30-50 targets (several hundred holes) in different light before training."
        )


def train(
    paths: list[Path],
    epochs: int,
    batch: int,
    lr: float,
    threads: int,
    val_fraction: float,
) -> None:
    torch.set_num_threads(threads)
    targets = load_backups(paths)
    if len(targets) < 5:
        raise SystemExit(
            f"Only {len(targets)} saved targets with hits found - at least 5 are needed, 30+ recommended."
        )
    train_set, val_set = split(targets, val_fraction)
    print(
        f"{len(train_set)} training / {len(val_set)} validation targets, {sum(len(t.hits) for t in train_set)} training hits"
    )
    repeats = max(1, 2000 // len(train_set))  # each epoch shows ~2000 random variations
    loader = torch.utils.data.DataLoader(
        CropDataset(train_set, repeats, True),
        batch_size=batch,
        shuffle=True,
        num_workers=4,
        drop_last=True,
        persistent_workers=True,
    )
    model = HoleNet()
    optimiser = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    steps = epochs * len(loader)
    schedule = torch.optim.lr_scheduler.OneCycleLR(
        optimiser, lr, total_steps=steps, pct_start=0.1
    )
    RUNS.mkdir(exist_ok=True)
    start = time.time()
    for epoch in range(epochs):
        total = 0.0
        for x, heat, rest in loader:
            out = model(x)
            offset, mask, weight = rest[:, :2], rest[:, 2], rest[:, 3]
            loss = focal_loss(out[:, 0], heat, weight) + (
                F.l1_loss(out[:, 1:3], offset, reduction="none").sum(1) * mask
            ).sum() / mask.sum().clamp(min=1)
            optimiser.zero_grad()
            loss.backward()
            optimiser.step()
            schedule.step()
            total += loss.item()
        report = f" | validation {evaluate(model, val_set)}" if val_set else ""
        print(
            f"epoch {epoch + 1}/{epochs} loss {total / len(loader):.3f}{report} | {time.time() - start:.0f} s",
            flush=True,
        )
        torch.save(model.state_dict(), CHECKPOINT)
    print(f"saved {CHECKPOINT}")


# ---------- export ----------
def export(checkpoint: Path, html_path: Path) -> None:
    model = HoleNet()
    model.load_state_dict(torch.load(checkpoint))
    layers = []
    for (i, o, k, s, d), conv in zip(LAYERS, model.convs):
        layers.append(
            {
                "in": i,
                "out": o,
                "k": k,
                "stride": s,
                "dilation": d,
                "w": base64.b64encode(
                    conv.weight.detach().numpy().astype(np.float16).tobytes()
                ).decode(),
                "b": base64.b64encode(
                    conv.bias.detach().numpy().astype(np.float16).tobytes()
                ).decode(),
            }
        )
    spec = {
        "version": time.strftime("%Y-%m-%d"),
        "size": SIZE,
        "stride": STRIDE,
        "halfExtent": HALF_EXTENT,
        "threshold": 0.4,
        "layers": layers,
    }
    line = "const HOLE_NET=" + json.dumps(spec, separators=(",", ":")) + ";"
    html = html_path.read_text(encoding="utf-8")
    html, n = re.subn(
        r"^const HOLE_NET=.*;$", lambda _: line, html, count=1, flags=re.MULTILINE
    )
    if n != 1:
        raise SystemExit("Marker line 'const HOLE_NET=...;' not found in the app HTML.")
    html_path.write_text(html, encoding="utf-8")
    print(
        f"exported {sum(p.numel() for p in model.parameters())} weights ({len(line) // 1024} KB) into {html_path.name}"
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("stats", "train"):
        p = sub.add_parser(name)
        p.add_argument(
            "--data",
            type=Path,
            action="append",
            required=True,
            help="app backup JSON (Sicherung), repeatable",
        )
    t = sub.choices["train"]
    t.add_argument("--epochs", type=int, default=60)
    t.add_argument("--batch", type=int, default=16)
    t.add_argument("--lr", type=float, default=3e-3)
    t.add_argument("--threads", type=int, default=16)
    t.add_argument(
        "--val",
        type=float,
        default=0.2,
        help="fraction of targets held out for validation",
    )
    e = sub.add_parser("export")
    e.add_argument("--checkpoint", type=Path, default=CHECKPOINT)
    e.add_argument(
        "--html", type=Path, default=APP_HTML, help="app HTML that receives the weights"
    )
    args = parser.parse_args()
    if args.command == "stats":
        stats(args.data)
    elif args.command == "train":
        train(args.data, args.epochs, args.batch, args.lr, args.threads, args.val)
    else:
        export(args.checkpoint, args.html)


if __name__ == "__main__":
    main()
