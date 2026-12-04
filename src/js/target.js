// Finding the black aiming mark and its centre.
// 3x3 minimum: bridges thin bright ring lines so the black mark stays one connected region.
function darkBridge(gray, W, H) {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let m = 255;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.min(H - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const v = gray[yy * W + Math.min(W - 1, Math.max(0, x + dx))];
          if (v < m) m = v;
        }
      }
      out[y * W + x] = m;
    }
  return out;
}
function findTarget(pix, W, H) {
  const N = W * H,
    gray = new Uint8Array(N),
    hist = new Uint32Array(256);
  let sum = 0;
  for (let k = 0; k < N; k++) {
    const v = Math.round(0.299 * pix[k * 4] + 0.587 * pix[k * 4 + 1] + 0.114 * pix[k * 4 + 2]);
    gray[k] = v;
    hist[v]++;
    sum += v;
  }
  let count = 0,
    part = 0,
    best = -1,
    threshold = 100;
  for (let t = 0; t < 255; t++) {
    count += hist[t];
    part += t * hist[t];
    if (!count || count === N) continue;
    const delta = part / count - (sum - part) / (N - count),
      between = count * (N - count) * delta * delta;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  // Uniform scenes have no usable dark/light separation.
  if (best / (N * N) < 150) return null;
  // Second pass: thin bright ring lines can split the black mark in angled or straightened photos.
  for (const pass of [0, 1]) {
    const dark = pass ? darkBridge(gray, W, H) : gray,
      seen = new Uint8Array(N),
      queue = new Int32Array(N),
      candidates = [];
    for (let k = 0; k < N; k++) {
      if (seen[k] || dark[k] > threshold) continue;
      let head = 0,
        tail = 1,
        minX = W,
        maxX = 0,
        minY = H,
        maxY = 0;
      queue[0] = k;
      seen[k] = 1;
      while (head < tail) {
        const v = queue[head++],
          x = v % W,
          y = Math.floor(v / W);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        for (const u of [v - 1, v + 1, v - W, v + W])
          if (
            u >= 0 &&
            u < N &&
            !seen[u] &&
            dark[u] <= threshold &&
            Math.abs((u % W) - x) + Math.abs(Math.floor(u / W) - y) === 1
          ) {
            seen[u] = 1;
            queue[tail++] = u;
          }
      }
      const bw = maxX - minX + 1,
        bh = maxY - minY + 1,
        ratio = bw / bh,
        fill = tail / (bw * bh);
      if (
        tail < N * 0.04 ||
        tail > N * 0.85 ||
        minX < 2 ||
        minY < 2 ||
        maxX > W - 3 ||
        maxY > H - 3 ||
        ratio < 0.94 ||
        ratio > 1.064 ||
        fill < 0.64 ||
        fill > 0.86
      )
        continue;
      const c = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
        r = (bw + bh) / 4;
      let good = 0,
        contrast = 0;
      const at = (x, y) =>
        gray[Math.max(0, Math.min(H - 1, Math.round(y))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))];
      for (let i = 0; i < 72; i++) {
        const a = (i * Math.PI) / 36,
          co = Math.cos(a),
          si = Math.sin(a),
          inside = at(c.x + co * r * 0.92, c.y + si * r * 0.92),
          outside = at(c.x + co * r * 1.06, c.y + si * r * 1.06);
        if (outside - inside > 25 && inside <= threshold + 15) good++;
        contrast += outside - inside;
      }
      if (good < 56 || contrast / 72 < 35) continue;
      candidates.push({ center: c, radius: r, quality: good / 72, area: tail });
    }
    candidates.sort((a, b) => b.area - a.area);
    for (const candidate of candidates) {
      const refined = refineCircle(gray, W, H, candidate);
      if (refined) return refined;
    }
  }
  return null;
}
// Fit the actual dark-to-light boundary, rather than using the threshold bounding box.
function refineCircle(gray, W, H, initial) {
  const at = (x, y) =>
    gray[Math.max(0, Math.min(H - 1, Math.round(y))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))];
  const points = [],
    c = initial.center,
    r = initial.radius;
  for (let i = 0; i < 144; i++) {
    const a = (i * Math.PI) / 72,
      co = Math.cos(a),
      si = Math.sin(a);
    let best = 0,
      bestR = 0;
    for (let d = r * 0.82; d <= r * 1.18; d += 0.5) {
      const inner = (at(c.x + (d - 2) * co, c.y + (d - 2) * si) + at(c.x + (d - 4) * co, c.y + (d - 4) * si)) / 2,
        outer = (at(c.x + (d + 2) * co, c.y + (d + 2) * si) + at(c.x + (d + 4) * co, c.y + (d + 4) * si)) / 2,
        score = outer - inner;
      if (score > best) {
        best = score;
        bestR = d;
      }
    }
    if (best > 35) points.push({ x: c.x + bestR * co, y: c.y + bestR * si });
  }
  if (points.length < 85) return null;
  function fit(ps) {
    const m = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    for (const p of ps) {
      const x = p.x - c.x,
        y = p.y - c.y,
        v = [x, y, 1],
        z = -(x * x + y * y);
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) m[i][j] += v[i] * v[j];
        m[i][3] += v[i] * z;
      }
    }
    for (let i = 0; i < 3; i++) {
      let pivot = i;
      for (let j = i + 1; j < 3; j++) if (Math.abs(m[j][i]) > Math.abs(m[pivot][i])) pivot = j;
      [m[i], m[pivot]] = [m[pivot], m[i]];
      const q = m[i][i];
      if (Math.abs(q) < 1e-9) return null;
      for (let j = i; j < 4; j++) m[i][j] /= q;
      for (let k = 0; k < 3; k++)
        if (k !== i) {
          const f = m[k][i];
          for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j];
        }
    }
    const x = -m[0][3] / 2,
      y = -m[1][3] / 2,
      rr = x * x + y * y - m[2][3];
    return rr > 0 ? { center: { x: c.x + x, y: c.y + y }, radius: Math.sqrt(rr) } : null;
  }
  let ps = points,
    fitResult = null;
  for (let i = 0; i < 4; i++) {
    fitResult = fit(ps);
    if (!fitResult) return null;
    const errors = ps.map((p) =>
        Math.abs(Math.hypot(p.x - fitResult.center.x, p.y - fitResult.center.y) - fitResult.radius),
      ),
      sorted = [...errors].sort((a, b) => a - b),
      limit = Math.max(1.5, sorted[Math.floor(sorted.length / 2)] * 2.5);
    ps = ps.filter((p, j) => errors[j] <= limit);
    if (ps.length < 80) return null;
  }
  const rms = Math.sqrt(
    ps.reduce(
      (sum, p) => sum + (Math.hypot(p.x - fitResult.center.x, p.y - fitResult.center.y) - fitResult.radius) ** 2,
      0,
    ) / ps.length,
  );
  if (rms > r * 0.015 || Math.hypot(fitResult.center.x - c.x, fitResult.center.y - c.y) > r * 0.15) return null;
  return { ...fitResult, quality: ps.length / 144, area: initial.area };
}
// Printed inner rings locate the scoring centre independently of the outer black edge.
function refineInnerRings(pix, W, H, initial, reference) {
  const g = new Float32Array(W * H);
  for (let k = 0; k < g.length; k++) g[k] = 0.299 * pix[k * 4] + 0.587 * pix[k * 4 + 1] + 0.114 * pix[k * 4 + 2];
  const at = (x, y) => {
    if (x < 1 || y < 1 || x >= W - 2 || y >= H - 2) return 0;
    const ix = Math.floor(x),
      iy = Math.floor(y),
      fx = x - ix,
      fy = y - iy,
      k = iy * W + ix;
    return g[k] * (1 - fx) * (1 - fy) + g[k + 1] * fx * (1 - fy) + g[k + W] * (1 - fx) * fy + g[k + W + 1] * fx * fy;
  };
  const ratios = reference === 100 ? [0.125, 0.25, 0.5, 0.75] : [0.1, 0.2, 0.36, 0.52, 0.68, 0.84],
    fits = [],
    base = initial.center,
    R = initial.radius;
  function fit(ps) {
    const m = Array.from({ length: 3 }, () => [0, 0, 0, 0]);
    for (const p of ps) {
      const x = p.x - base.x,
        y = p.y - base.y,
        v = [x, y, 1],
        z = -x * x - y * y;
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) m[i][j] += v[i] * v[j];
        m[i][3] += v[i] * z;
      }
    }
    for (let i = 0; i < 3; i++) {
      let pivot = i;
      for (let j = i + 1; j < 3; j++) if (Math.abs(m[j][i]) > Math.abs(m[pivot][i])) pivot = j;
      [m[i], m[pivot]] = [m[pivot], m[i]];
      const q = m[i][i];
      if (Math.abs(q) < 1e-9) return null;
      for (let j = i; j < 4; j++) m[i][j] /= q;
      for (let k = 0; k < 3; k++)
        if (k !== i) {
          const f = m[k][i];
          for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j];
        }
    }
    const x = -m[0][3] / 2,
      y = -m[1][3] / 2,
      r2 = x * x + y * y - m[2][3];
    return r2 > 0 ? { center: { x: base.x + x, y: base.y + y }, radius: Math.sqrt(r2) } : null;
  }
  for (const ratio of ratios) {
    let ps = [];
    const nominal = R * ratio,
      window = Math.max(5, R * 0.035);
    for (let i = 0; i < 144; i++) {
      const a = (i * Math.PI) / 72,
        co = Math.cos(a),
        si = Math.sin(a);
      let peak = 0,
        rad = 0;
      const ridge = (d) => {
        const x = base.x + co * d,
          y = base.y + si * d;
        return at(x, y) - (at(x - co * 3, y - si * 3) + at(x + co * 3, y + si * 3)) / 2;
      };
      for (let d = nominal - window; d <= nominal + window; d += 0.35) {
        const v = ridge(d);
        if (v > peak) {
          peak = v;
          rad = d;
        }
      }
      // Sub-pixel line position from a parabola through the peak and its neighbours.
      if (peak > 9) {
        const a = ridge(rad - 0.35),
          b = ridge(rad + 0.35),
          den = a - 2 * peak + b;
        if (den < 0) rad += Math.max(-0.35, Math.min(0.35, (0.175 * (a - b)) / den));
        ps.push({ x: base.x + co * rad, y: base.y + si * rad });
      }
    }
    if (ps.length < 90) continue;
    let f = null;
    for (let j = 0; j < 3; j++) {
      f = fit(ps);
      if (!f) break;
      const es = ps.map((p) => Math.abs(Math.hypot(p.x - f.center.x, p.y - f.center.y) - f.radius)),
        sorted = [...es].sort((a, b) => a - b),
        limit = Math.max(1.1, sorted[Math.floor(sorted.length / 2)] * 2.5);
      ps = ps.filter((p, k) => es[k] <= limit);
      if (ps.length < 80) {
        f = null;
        break;
      }
    }
    if (!f) continue;
    const rms = Math.sqrt(
      ps.reduce((v, p) => v + (Math.hypot(p.x - f.center.x, p.y - f.center.y) - f.radius) ** 2, 0) / ps.length,
    );
    if (
      rms > Math.max(1.3, R * 0.006) ||
      Math.hypot(f.center.x - base.x, f.center.y - base.y) > R * 0.04 ||
      Math.abs(f.radius / ratio - R) > R * 0.04
    )
      continue;
    fits.push({ ...f, ratio, support: ps.length, rms });
  }
  if (fits.length < 2) return { ...initial, innerVerified: false };
  // The two innermost reliable rings are closest to the scoring centre.
  const near = fits.slice(0, 2),
    c = { x: (near[0].center.x + near[1].center.x) / 2, y: (near[0].center.y + near[1].center.y) / 2 };
  if (Math.hypot(near[0].center.x - near[1].center.x, near[0].center.y - near[1].center.y) > R * 0.015)
    return { ...initial, innerVerified: false };
  const scales = fits
      .filter((f) => f.ratio >= 0.2)
      .map((f) => f.radius / f.ratio)
      .sort((a, b) => a - b),
    r = scales.length ? scales[Math.floor(scales.length / 2)] : R;
  return { ...initial, center: c, radius: r, innerVerified: true, ringsUsed: fits.length };
}

// Fallback for difficult photos (light gradients, shadows, dark surroundings), where one global brightness
// threshold cannot separate the black mark: every dark->light edge votes along its gradient towards the
// darker side. Edges of the black mark and of the concentric ring lines all point at the same centre,
// shadow edges and print spread their votes. Candidates are confirmed by a radial dark->light step.
// Returns {center, radius} (round = true: refined circle, else rough values for the ellipse fit) or null.
function findTargetByEdges(pix, W, H, round = true) {
  const N = W * H,
    gray = boxBlur(grayOf(pix, N), W, H, 1),
    minDim = Math.min(W, H),
    rMin = 0.1 * minDim,
    rMax = 0.62 * minDim;
  const gx = new Float32Array(N),
    gy = new Float32Array(N),
    mags = [];
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const k = y * W + x,
        a = gray[k - W - 1],
        b = gray[k - W],
        c = gray[k - W + 1],
        d = gray[k - 1],
        f = gray[k + 1],
        g = gray[k + W - 1],
        h = gray[k + W],
        i = gray[k + W + 1];
      gx[k] = c + 2 * f + i - a - 2 * d - g;
      gy[k] = g + 2 * h + i - a - 2 * b - c;
      mags.push(Math.hypot(gx[k], gy[k]));
    }
  const sorted = Float32Array.from(mags).sort(),
    edgeMin = Math.max(60, sorted[Math.floor(sorted.length * 0.9)]);
  // Votes on a half-resolution grid.
  const AW = W >> 1,
    AH = H >> 1,
    acc = new Float32Array(AW * AH);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const k = y * W + x,
        m = Math.hypot(gx[k], gy[k]);
      if (m < edgeMin) continue;
      const ux = -gx[k] / m,
        uy = -gy[k] / m;
      for (let d = rMin * 0.15; d <= rMax; d += 1.5) {
        const cx = (x + ux * d) >> 1,
          cy = (y + uy * d) >> 1;
        if (cx < 0 || cy < 0 || cx >= AW || cy >= AH) break;
        acc[cy * AW + cx] += 1;
      }
    }
  const smooth = boxBlur(acc, AW, AH, 2),
    peaks = [];
  for (let y = 2; y < AH - 2; y++)
    for (let x = 2; x < AW - 2; x++) {
      const v = smooth[y * AW + x];
      if (v > 0) peaks.push({ x, y, v });
    }
  peaks.sort((a, b) => b.v - a.v);
  const chosen = [];
  for (const p of peaks) {
    if (chosen.length >= 6) break;
    if (chosen.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > minDim * 0.05)) chosen.push(p);
  }
  const at = sampler(gray, W, H);
  for (const p of chosen) {
    const c = { x: p.x * 2 + 1, y: p.y * 2 + 1 };
    // Along each ray: the strongest dark->light step whose outside stays bright (paper). White ring lines
    // inside the black and thin printed lines on the paper fail that test, so this finds the black edge.
    const radii = [];
    for (let i = 0; i < 90; i++) {
      const a = (i * Math.PI) / 45,
        co = Math.cos(a),
        si = Math.sin(a);
      let best = 0,
        bestR = 0;
      for (let r = rMin; r <= rMax; r += 1) {
        const inner = at(c.x + (r - 4) * co, c.y + (r - 4) * si),
          outer = Math.min(at(c.x + (r + 4) * co, c.y + (r + 4) * si), at(c.x + (r + 11) * co, c.y + (r + 11) * si));
        if (outer - inner > 18 && outer > inner * 1.6 && outer - inner > best) {
          best = outer - inner;
          bestR = r;
        }
      }
      if (bestR) radii.push(bestR);
    }
    if (radii.length < 45) continue;
    const sortedRadii = [...radii].sort((a, b) => a - b),
      bestR = sortedRadii[sortedRadii.length >> 1],
      // An angled photo turns the circle into an ellipse: accept radii within ±15 % of the median.
      consistent = radii.filter((r) => Math.abs(r - bestR) <= bestR * (round ? 0.05 : 0.15)).length;
    if (consistent < (round ? 40 : 45)) continue;
    const candidate = { center: c, radius: bestR, area: 0 };
    if (!round) return candidate;
    const refined = refineCircle(gray, W, H, candidate);
    if (refined) return refined;
  }
  return null;
}
