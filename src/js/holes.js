// Hole detection in the black aiming mark and on the cream rings 6-5.
// 1) In the black a hole is brighter than the black paper around it (local level, robust to glare);
//    on the cream paper it shows a dark backing and must be a compact, round, hole-sized blob.
// 2) Hole size is learned from clean single holes in the photo; the calibre is only used for scoring,
//    because paper often closes up and holes look smaller than the bullet.
// 3) Overlapping holes are split using the learned hole size.
function boxBlur(src, W, H, rad) {
  const S = new Float64Array((W + 1) * (H + 1)),
    out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += src[y * W + x];
      S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row;
    }
  }
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - rad),
      y1 = Math.min(H, y + rad + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - rad),
        x1 = Math.min(W, x + rad + 1);
      out[y * W + x] =
        (S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]) /
        ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}
function percentileOf(hist, total, q) {
  let n = 0;
  for (let v = 0; v < hist.length; v++) {
    n += hist[v];
    if (n >= total * q) return v;
  }
  return hist.length - 1;
}
function detectHoles(pix, W, H, c, r, diameter = 5.6, reference = 100) {
  const N = W * H,
    lum = new Float32Array(N),
    inner = r * 0.965,
    mm = r / reference, // pixels per millimetre
    nominalR = (diameter / 2) * mm, // only a fallback: visible holes are often smaller than the calibre
    line = Math.max(1.5, r * 0.004);
  for (let k = 0; k < N; k++) lum[k] = 0.299 * pix[k * 4] + 0.587 * pix[k * 4 + 1] + 0.114 * pix[k * 4 + 2];
  const blur = boxBlur(lum, W, H, 2),
    dc = new Float32Array(N);
  const blackHist = new Uint32Array(256),
    paperHist = new Uint32Array(256);
  let nb = 0,
    np = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x,
        d = Math.hypot(x - c.x, y - c.y);
      dc[k] = d;
      const v = Math.min(255, Math.round(blur[k]));
      if (d < inner * 0.95) {
        blackHist[v]++;
        nb++;
      } else if (d > r * 1.03 && d < r * 1.12) {
        paperHist[v]++;
        np++;
      }
    }
  const black = percentileOf(blackHist, nb, 0.5),
    paper = np > 200 ? percentileOf(paperHist, np, 0.5) : Math.min(255, black + 150);
  const threshold = Math.min(165, Math.max(black + 40, black + 0.3 * (paper - black)));
  // Uneven light (glare, shadows): compare each pixel with the black paper around it. Bright print and holes
  // are capped first so they do not lift the local black level.
  const cap = black + 0.6 * (paper - black),
    capped = new Float32Array(N);
  for (let k = 0; k < N; k++) capped[k] = Math.min(blur[k], cap);
  const localBlack = boxBlur(capped, W, H, Math.max(8, Math.round(6 * mm))),
    contrast = Math.max(25, 0.18 * (paper - black));
  const mask = new Uint8Array(N),
    dist = new Float32Array(N),
    seen = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const k = y * W + x,
        i = k * 4;
      // Cream printing is usually warmer than the exposed backing of a hole.
      // In the black: brighter than the black paper around it (robust to glare and uneven light).
      // On the cream rings (6-5): the hole shows a dark backing; thin printed lines are removed below.
      const inBlack = dc[k] < inner && blur[k] - localBlack[k] >= contrast && pix[i] - pix[i + 2] < 48,
        onPaper =
          dc[k] > r * 1.03 &&
          dc[k] < r * 1.45 &&
          blur[k] < paper - 0.45 * (paper - black) &&
          !(pix[i] === 128 && pix[i + 1] === 128 && pix[i + 2] === 128); // fill outside a straightened photo
      if (inBlack || onPaper) {
        mask[k] = 1;
        dist[k] = 1e6;
      }
    }
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const k = y * W + x;
      if (mask[k])
        dist[k] = Math.min(dist[k], dist[k - 1] + 1, dist[k - W] + 1, dist[k - W - 1] + 1.414, dist[k - W + 1] + 1.414);
    }
  for (let y = H - 2; y > 0; y--)
    for (let x = W - 2; x > 0; x--) {
      const k = y * W + x;
      if (mask[k])
        dist[k] = Math.min(dist[k], dist[k + 1] + 1, dist[k + W] + 1, dist[k + W - 1] + 1.414, dist[k + W + 1] + 1.414);
    }
  // Components of the eroded mask: thin printed ring lines no longer connect holes to each other.
  const core = (k) => mask[k] && dist[k] > line,
    queue = new Int32Array(N),
    comps = [];
  for (let k = 0; k < N; k++) {
    if (seen[k] || !core(k)) continue;
    let head = 0,
      tail = 1,
      maxD = 0,
      touchesBoundary = false,
      minX = W,
      minY = H,
      maxX = 0,
      maxY = 0,
      sx = 0,
      sy = 0;
    queue[0] = k;
    seen[k] = 1;
    while (head < tail) {
      const v = queue[head++],
        x = v % W,
        y = (v - x) / W;
      maxD = Math.max(maxD, dist[v]);
      sx += x;
      sy += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (dc[v] > inner - 2 - line) touchesBoundary = true;
      for (const u of [v - 1, v + 1, v - W, v + W])
        if (u >= 0 && u < N && !seen[u] && core(u) && Math.abs((u % W) - x) + Math.abs(Math.floor(u / W) - y) === 1) {
          seen[u] = 1;
          queue[tail++] = u;
        }
    }
    if (tail < 4) continue;
    const px = queue.slice(0, tail),
      mx = sx / tail,
      my = sy / tail;
    // Enclosed dark counters identify printed 8/9/0 and similar shapes.
    const bw = maxX - minX + 3,
      bh = maxY - minY + 3,
      local = new Uint8Array(bw * bh),
      flood = [0];
    for (const v of px) local[(Math.floor(v / W) - minY + 1) * bw + (v % W) - minX + 1] = 1;
    local[0] = 2;
    for (let j = 0; j < flood.length; j++) {
      const v = flood[j];
      for (const u of [v - 1, v + 1, v - bw, v + bw])
        if (
          u >= 0 &&
          u < local.length &&
          local[u] === 0 &&
          Math.abs((u % bw) - (v % bw)) + Math.abs(Math.floor(u / bw) - Math.floor(v / bw)) === 1
        ) {
          local[u] = 2;
          flood.push(u);
        }
    }
    let enclosed = 0;
    for (const v of local) if (v === 0) enclosed++;
    // Principal axis: length/width of the blob and how well it fills its oriented box.
    let cxx = 0,
      cyy = 0,
      cxy = 0;
    for (const v of px) {
      const dx = (v % W) - mx,
        dy = Math.floor(v / W) - my;
      cxx += dx * dx;
      cyy += dy * dy;
      cxy += dx * dy;
    }
    const a = Math.atan2(2 * cxy, cxx - cyy) / 2,
      ux = Math.cos(a),
      uy = Math.sin(a);
    let minU = 1e9,
      maxU = -1e9,
      minV = 1e9,
      maxV = -1e9;
    for (const v of px) {
      const dx = (v % W) - mx,
        dy = Math.floor(v / W) - my,
        pu = dx * ux + dy * uy,
        pv = -dx * uy + dy * ux;
      if (pu < minU) minU = pu;
      if (pu > maxU) maxU = pu;
      if (pv < minV) minV = pv;
      if (pv > maxV) maxV = pv;
    }
    const len = maxU - minU + 1,
      wid = maxV - minV + 1;
    comps.push({ px, tail, maxD, enclosed, mx, my, ux, uy, minU, maxU, len, wid, fill: tail / (len * wid) });
  }
  // Learn the visible hole radius from clean, round, isolated blobs (area-equivalent radius is robust to torn edges).
  const singles = comps
    .filter(
      (b) =>
        b.enclosed <= 3 &&
        b.len / b.wid <= 1.35 &&
        b.fill >= 0.6 &&
        b.maxD >= line + 1 &&
        b.maxD >= 1.0 * mm &&
        b.maxD <= 7 * mm,
    )
    .map((b) => b.tail)
    .sort((p, q) => p - q);
  const singleArea = singles.length
    ? singles[Math.floor(singles.length / 2)]
    : Math.PI * Math.max(1, nominalR - line) ** 2;
  // .22 to 9 mm: visible radius 1.2-6.5 mm, independent of the selected calibre.
  const holeR = Math.max(1.2 * mm, Math.min(6.5 * mm, Math.sqrt(singleArea / Math.PI) + line)),
    coreR = Math.max(1, holeR - line);
  const found = [];
  let groups = 0,
    printed = 0;
  // A hole on a printed digit merges with the glyph, so the blob fails the shape tests. The hole is still
  // much thicker than the digit's strokes: measure the stroke half-width along the blob's ridge (median),
  // keep only parts clearly thicker than that and accept round, hole-sized ones.
  function holesOnPrint(b) {
    const ridge = [];
    for (const v of b.px) {
      const d = dist[v];
      if ((d >= dist[v - 1] && d >= dist[v + 1]) || (d >= dist[v - W] && d >= dist[v + W])) ridge.push(d);
    }
    ridge.sort((p, q) => p - q);
    const stroke = ridge.length ? ridge[ridge.length >> 1] : 0,
      coreLimit = Math.max(line + 1, holeR * 0.5, stroke * 1.6);
    if (coreLimit > holeR * 0.85) return []; // strokes as thick as holes: cannot tell them apart
    const coreArea = Math.PI * (holeR - coreLimit) ** 2,
      inCore = new Map(),
      out = [];
    for (const v of b.px) if (dist[v] >= coreLimit) inCore.set(v, true);
    for (const start of inCore.keys()) {
      if (!inCore.get(start)) continue;
      const stack = [start],
        core = [];
      inCore.set(start, false);
      while (stack.length) {
        const v = stack.pop();
        core.push(v);
        for (const u of [v - 1, v + 1, v - W, v + W])
          if (inCore.get(u)) {
            inCore.set(u, false);
            stack.push(u);
          }
      }
      let sx = 0,
        sy = 0,
        minX = W,
        maxX = 0,
        minY = H,
        maxY = 0;
      for (const v of core) {
        const x = v % W,
          y = (v - x) / W;
        sx += x;
        sy += y;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      const bw = maxX - minX + 1,
        bh = maxY - minY + 1;
      // A real hole reaches (almost) the full hole radius; thick stroke junctions inside digits do not.
      let deepest = 0;
      for (const v of core) deepest = Math.max(deepest, dist[v]);
      if (deepest < holeR * 0.85 || core.length < Math.max(6, coreArea * 0.6) || core.length > coreArea * 3) continue;
      if (Math.max(bw, bh) / Math.min(bw, bh) > 1.6 || core.length / (bw * bh) < 0.5) continue;
      out.push({ x: sx / core.length, y: sy / core.length });
    }
    return out;
  }
  for (const b of comps) {
    if (b.maxD < holeR * 0.45 || b.maxD > holeR * 1.6) continue;
    // On the cream paper dark marks are common (handwriting, pen circles, stamps): only accept single,
    // compact, round blobs about the size of a hole there.
    if (Math.hypot(b.mx - c.x, b.my - c.y) > r) {
      if (
        b.maxD >= holeR * 0.7 &&
        b.enclosed <= 3 &&
        b.fill >= 0.6 &&
        b.len / b.wid <= 1.5 &&
        b.tail <= singleArea * 1.6
      )
        found.push({ x: b.mx, y: b.my });
      continue;
    }
    if (b.enclosed > Math.max(3, holeR * holeR * 0.12) || b.fill < 0.45) {
      const onPrint = holesOnPrint(b);
      found.push(...onPrint);
      if (onPrint.length) printed += onPrint.length;
      continue;
    }
    if (b.tail > Math.PI * coreR * coreR * 8) continue;
    // Overlapping holes form an elongated blob or show several thick centres; a large round blob is one big hole.
    const elongated = b.len / b.wid >= 1.3;
    if (b.wid > coreR * (elongated ? 2.8 : 3.6)) continue;
    const peaks = [];
    for (const v of b.px) {
      if (dist[v] < Math.max(holeR * 0.6, b.maxD * 0.7)) continue;
      let peak = true;
      for (const u of [v - 1, v + 1, v - W, v + W, v - W - 1, v - W + 1, v + W - 1, v + W + 1])
        if (dist[u] > dist[v]) {
          peak = false;
          break;
        }
      if (peak) peaks.push(v);
    }
    peaks.sort((p, q) => dist[q] - dist[p]);
    const chosen = [];
    for (const v of peaks) {
      const x = v % W,
        y = Math.floor(v / W);
      if (chosen.every((p) => Math.hypot(p.x - x, p.y - y) > holeR * 1.2)) chosen.push({ x, y });
    }
    // Area per single hole: a double covers ~1.8-1.9 single areas, a triple ~2.9.
    const ratio = b.tail / singleArea,
      byArea = ratio < 1.6 ? 1 : Math.min(6, Math.round(ratio)),
      n = byArea > 1 && (elongated || chosen.length >= 2) ? byArea : 1;
    if (n === 1) {
      if (b.len / b.wid > 2) continue;
      found.push({ x: b.mx, y: b.my });
      continue;
    }
    groups++;
    let centres;
    if (chosen.length >= n) centres = chosen.slice(0, n);
    else {
      const from = b.minU + coreR,
        to = b.maxU - coreR;
      centres = Array.from({ length: n }, (_, j) => {
        const u = n > 1 ? from + ((to - from) * j) / (n - 1) : (from + to) / 2;
        return { x: b.mx + u * b.ux, y: b.my + u * b.uy };
      });
    }
    // Refine each centre on nearby blob pixels.
    for (const p of centres) {
      let sx = 0,
        sy = 0,
        m = 0;
      for (const v of b.px) {
        const x = v % W,
          y = Math.floor(v / W);
        if (Math.hypot(x - p.x, y - p.y) < holeR * 0.7) {
          sx += x;
          sy += y;
          m++;
        }
      }
      found.push(m ? { x: sx / m, y: sy / m } : p);
    }
  }
  return { hits: found.sort((p, q) => p.y - q.y || p.x - q.x), groups, printed, holeR, threshold };
}
