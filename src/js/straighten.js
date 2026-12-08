// ---- Angled photos: find the black edge as an ellipse and straighten the photo ----
// The black edge and the 8-ring line are concentric circles. In an angled photo both become ellipses; the
// degenerate member of their conic pencil is the vanishing line, which gives a full perspective correction.
let rectification = null,
  straightenPending = false; // 3x3 row-major homography: original photo pixels -> current (straightened) photo pixels
const mat3 = {
  mul: (a, b) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j])),
  t: (a) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[j][i])),
  inv: (m) => {
    const [a, b, c] = m[0],
      [d, e, f] = m[1],
      [g, h, i] = m[2],
      A = e * i - f * h,
      B = f * g - d * i,
      C = d * h - e * g,
      det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return null;
    return [
      [A / det, (c * h - b * i) / det, (b * f - c * e) / det],
      [B / det, (a * i - c * g) / det, (c * d - a * f) / det],
      [C / det, (b * g - a * h) / det, (a * e - b * d) / det],
    ];
  },
  apply: (m, x, y) => {
    const w = m[2][0] * x + m[2][1] * y + m[2][2];
    return { x: (m[0][0] * x + m[0][1] * y + m[0][2]) / w, y: (m[1][0] * x + m[1][1] * y + m[1][2]) / w, w };
  },
};
function solveLinear(m, n) {
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j;
    [m[i], m[p]] = [m[p], m[i]];
    const q = m[i][i];
    if (Math.abs(q) < 1e-12) return null;
    for (let j = i; j <= n; j++) m[i][j] /= q;
    for (let k = 0; k < n; k++)
      if (k !== i) {
        const f = m[k][i];
        for (let j = i; j <= n; j++) m[k][j] -= f * m[i][j];
      }
  }
  return m.map((r) => r[n]);
}
// Conic A x² + B xy + C y² + D x + E y = 1 through points given in normalised coordinates; returns the 3x3 matrix.
function fitConic(ps) {
  const m = Array.from({ length: 5 }, () => new Array(6).fill(0));
  for (const p of ps) {
    const v = [p.x * p.x, p.x * p.y, p.y * p.y, p.x, p.y];
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) m[i][j] += v[i] * v[j];
      m[i][5] += v[i];
    }
  }
  const s = solveLinear(m, 5);
  if (!s) return null;
  const [A, B, C, D, E] = s;
  return [
    [A, B / 2, D / 2],
    [B / 2, C, E / 2],
    [D / 2, E / 2, -1],
  ];
}
function ellipseOf(Q) {
  const A = Q[0][0],
    B = 2 * Q[0][1],
    C = Q[1][1],
    D = 2 * Q[0][2],
    E = 2 * Q[1][2],
    F = Q[2][2],
    det = 4 * A * C - B * B;
  if (det <= 0) return null;
  const x = (B * E - 2 * C * D) / det,
    y = (B * D - 2 * A * E) / det,
    F0 = A * x * x + B * x * y + C * y * y + D * x + E * y + F,
    tr = A + C,
    disc = Math.sqrt(Math.max(0, (A - C) ** 2 + B * B)),
    l1 = (tr + disc) / 2,
    l2 = (tr - disc) / 2;
  if (-F0 / l1 <= 0 || -F0 / l2 <= 0) return null;
  const a = Math.sqrt(-F0 / l2),
    b = Math.sqrt(-F0 / l1),
    angle = Math.abs(B) < 1e-12 ? (A <= C ? 0 : Math.PI / 2) : Math.atan2(l2 - A, B / 2);
  return { x, y, a, b, angle };
}
const ellipseRadius = (e, ang) => {
  const t = ang - e.angle;
  return 1 / Math.hypot(Math.cos(t) / e.a, Math.sin(t) / e.b);
};
// Robust conic fit: drop points far from the current ellipse (radial residual) and refit.
function robustEllipse(ps, minPoints) {
  let e = null,
    Q = null;
  for (let it = 0; it < 5; it++) {
    Q = fitConic(ps);
    if (!Q) return null;
    e = ellipseOf(Q);
    if (!e) return null;
    const res = ps.map((p) =>
        Math.abs(Math.hypot(p.x - e.x, p.y - e.y) - ellipseRadius(e, Math.atan2(p.y - e.y, p.x - e.x))),
      ),
      sorted = [...res].sort((a, b) => a - b),
      limit = Math.max(0.004, sorted[Math.floor(sorted.length / 2)] * 2.5);
    const next = ps.filter((p, i) => res[i] <= limit);
    if (next.length < minPoints) return null;
    if (next.length === ps.length) break;
    ps = next;
  }
  const rms = Math.sqrt(
    ps.reduce(
      (s, p) => s + (Math.hypot(p.x - e.x, p.y - e.y) - ellipseRadius(e, Math.atan2(p.y - e.y, p.x - e.x))) ** 2,
      0,
    ) / ps.length,
  );
  return { Q, e, rms, support: ps.length };
}
function grayOf(pix, N) {
  const g = new Float32Array(N);
  for (let k = 0; k < N; k++) g[k] = 0.299 * pix[k * 4] + 0.587 * pix[k * 4 + 1] + 0.114 * pix[k * 4 + 2];
  return g;
}
function sampler(g, W, H) {
  return (x, y) => {
    if (x < 1 || y < 1 || x >= W - 2 || y >= H - 2) return 0;
    const ix = Math.floor(x),
      iy = Math.floor(y),
      fx = x - ix,
      fy = y - iy,
      k = iy * W + ix;
    return g[k] * (1 - fx) * (1 - fy) + g[k + 1] * fx * (1 - fy) + g[k + W] * (1 - fx) * fy + g[k + W + 1] * fx * fy;
  };
}
// Large dark, roughly elliptical blob = black aiming mark seen at an angle. Returns the edge ellipse in pixels.
function findEllipse(pix, W, H) {
  const N = W * H,
    gray = grayOf(pix, N),
    hist = new Uint32Array(256);
  let sum = 0;
  for (let k = 0; k < N; k++) {
    const v = Math.round(gray[k]);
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
  if (best / (N * N) < 150) return null;
  const at = sampler(gray, W, H);
  for (const pass of [0, 1]) {
    const dark = pass ? darkBridge(gray, W, H) : gray,
      seen = new Uint8Array(N),
      queue = new Int32Array(N),
      blobs = [];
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
          y = (v - x) / W;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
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
        ratio < 0.55 ||
        ratio > 1.8 ||
        fill < 0.55 ||
        fill > 0.86
      )
        continue;
      blobs.push({ x: (minX + maxX) / 2, y: (minY + maxY) / 2, rx: bw / 2, ry: bh / 2, area: tail });
    }
    blobs.sort((a, b) => b.area - a.area);
    for (const b of blobs) {
      const e = ellipseFromBlob(at, b);
      if (e) return e;
    }
  }
  // Difficult light (gradients, shadows) or dark surroundings: locate the mark by its edges instead.
  const rough = findTargetByEdges(pix, W, H, false);
  return rough
    ? ellipseFromBlob(at, { x: rough.center.x, y: rough.center.y, rx: rough.radius, ry: rough.radius })
    : null;
}
// Fit the dark->light edge around a rough blob (centre, half-axes) as an ellipse; null if it is not one.
function ellipseFromBlob(at, b) {
  const s = (b.rx + b.ry) / 2,
    ps = [];
  for (let i = 0; i < 144; i++) {
    const ang = (i * Math.PI) / 72,
      co = Math.cos(ang),
      si = Math.sin(ang),
      rexp = 1 / Math.hypot(co / b.rx, si / b.ry);
    let bestScore = 0,
      bestD = 0;
    for (let d = rexp * 0.75; d <= rexp * 1.25; d += 0.5) {
      const inner = (at(b.x + (d - 2) * co, b.y + (d - 2) * si) + at(b.x + (d - 4) * co, b.y + (d - 4) * si)) / 2,
        outer = (at(b.x + (d + 2) * co, b.y + (d + 2) * si) + at(b.x + (d + 4) * co, b.y + (d + 4) * si)) / 2;
      if (outer - inner > bestScore) {
        bestScore = outer - inner;
        bestD = d;
      }
    }
    if (bestScore > 35) ps.push({ x: (b.x + bestD * co - b.x) / s, y: (b.y + bestD * si - b.y) / s });
  }
  if (ps.length < 85) return null;
  const fit = robustEllipse(ps, 80);
  if (!fit || fit.rms > 0.015) return null;
  const e = fit.e;
  return { x: b.x + e.x * s, y: b.y + e.y * s, a: e.a * s, b: e.b * s, angle: e.angle };
}
// White ring line at `ratio` x edge radius, searched along rays; conic in coordinates normalised by (c, s).
function ringConic(at, edge, ratio, c, s) {
  const ps = [],
    off = Math.max(2, edge.a * 0.006);
  for (let i = 0; i < 180; i++) {
    const ang = (i * Math.PI) / 90,
      co = Math.cos(ang),
      si = Math.sin(ang),
      rexp = ratio * ellipseRadius(edge, ang);
    let peak = 0,
      rad = 0;
    const ridge = (d) => {
      const x = edge.x + co * d,
        y = edge.y + si * d;
      return at(x, y) - (at(x - co * off, y - si * off) + at(x + co * off, y + si * off)) / 2;
    };
    for (let d = rexp * 0.9; d <= rexp * 1.1; d += 0.5) {
      const v = ridge(d);
      if (v > peak) {
        peak = v;
        rad = d;
      }
    }
    if (peak > 8) {
      const a = ridge(rad - 0.5),
        b = ridge(rad + 0.5),
        den = a - 2 * peak + b;
      if (den < 0) rad += Math.max(-0.5, Math.min(0.5, (0.25 * (a - b)) / den));
      ps.push({ x: (edge.x + co * rad - c.x) / s, y: (edge.y + si * rad - c.y) / s });
    }
  }
  if (ps.length < 110) return null;
  const fit = robustEllipse(ps, 100);
  return fit && fit.rms < 0.004 ? fit.Q : null;
}
// Black edge (dark -> light step) at full resolution; conic in coordinates normalised by (c, s).
function edgeConic(at, edge, c, s) {
  const ps = [];
  for (let i = 0; i < 180; i++) {
    const ang = (i * Math.PI) / 90,
      co = Math.cos(ang),
      si = Math.sin(ang),
      rexp = ellipseRadius(edge, ang);
    let best = 0,
      bestD = 0;
    const step = (d) =>
      (at(edge.x + (d + 2) * co, edge.y + (d + 2) * si) +
        at(edge.x + (d + 4) * co, edge.y + (d + 4) * si) -
        at(edge.x + (d - 2) * co, edge.y + (d - 2) * si) -
        at(edge.x + (d - 4) * co, edge.y + (d - 4) * si)) /
      2;
    for (let d = rexp * 0.96; d <= rexp * 1.04; d += 0.5) {
      const v = step(d);
      if (v > best) {
        best = v;
        bestD = d;
      }
    }
    if (best > 35) {
      const a = step(bestD - 0.5),
        b = step(bestD + 0.5),
        den = a - 2 * best + b;
      if (den < 0) bestD += Math.max(-0.5, Math.min(0.5, (0.25 * (a - b)) / den));
      ps.push({ x: (edge.x + co * bestD - c.x) / s, y: (edge.y + si * bestD - c.y) / s });
    }
  }
  if (ps.length < 110) return null;
  const fit = robustEllipse(ps, 100);
  return fit && fit.rms < 0.006 ? fit.Q : null;
}
// Homography (original pixels -> straightened pixels) that maps the black edge onto a circle.
function straighteningHomography(pix, W, H, edge) {
  const s = (edge.a + edge.b) / 2,
    c = { x: edge.x, y: edge.y },
    Nn = [
      [1 / s, 0, -c.x / s],
      [0, 1 / s, -c.y / s],
      [0, 0, 1],
    ],
    at = sampler(grayOf(pix, W * H), W, H);
  const Qe = edgeConic(at, edge, c, s);
  if (!Qe) return null;
  const ef = ellipseOf(Qe);
  if (!ef) return null;
  const Qr = ringConic(at, edge, 0.75, c, s),
    Qm = ringConic(at, edge, 0.5, c, s),
    er = Qr && ellipseOf(Qr),
    em = Qm && ellipseOf(Qm),
    // A slightly tilted phone keeps the black edge almost round, but shifts the ring lines against each other
    // (perspective). Shift between the 9- and 8-ring line in black-edge radii; straight photos stay below ~0.007.
    shift = er && em ? Math.hypot(er.x - em.x, er.y - em.y) : 0;
  if (ef.b / ef.a >= 0.993 && shift < 0.012) return null;
  let H1 = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    perspective = false;
  if (Qe && Qr) {
    const M = mat3.mul(
      mat3.inv(Qe) || [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      Qr,
    );
    // Characteristic polynomial λ³ - tr λ² + c1 λ - det; concentric circles give a double root.
    const tr = M[0][0] + M[1][1] + M[2][2],
      c1 =
        M[0][0] * M[1][1] -
        M[0][1] * M[1][0] +
        M[0][0] * M[2][2] -
        M[0][2] * M[2][0] +
        M[1][1] * M[2][2] -
        M[1][2] * M[2][1],
      det =
        M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) -
        M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) +
        M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    const roots = cubicRoots(-tr, c1, -det);
    let lambda = null;
    if (roots.length === 1) lambda = roots.complexRe;
    else {
      roots.sort((a, b) => a - b);
      lambda = roots[1] - roots[0] < roots[2] - roots[1] ? (roots[0] + roots[1]) / 2 : (roots[1] + roots[2]) / 2;
    }
    if (Number.isFinite(lambda)) {
      const D = [0, 1, 2].map((i) => [0, 1, 2].map((j) => Qr[i][j] - lambda * Qe[i][j]));
      let j = 0;
      for (let k = 1; k < 3; k++) if (Math.abs(D[k][k]) > Math.abs(D[j][j])) j = k;
      const l = [D[0][j], D[1][j], D[2][j]];
      // The vanishing line must lie well outside the target (|l3| dominant) for a plausible camera tilt.
      if (Math.abs(l[2]) > 1e-9 && Math.hypot(l[0], l[1]) / Math.abs(l[2]) < 0.9) {
        H1 = [
          [1, 0, 0],
          [0, 1, 0],
          [l[0] / l[2], l[1] / l[2], 1],
        ];
        perspective = true;
      }
    }
  }
  // After H1 the edge is an affine image of a circle: centre it, stretch the short axis.
  const Q1 = mat3.mul(mat3.mul(mat3.t(mat3.inv(H1)), Qe), mat3.inv(H1)),
    e = ellipseOf(Q1);
  if (!e) return null;
  const co = Math.cos(e.angle),
    si = Math.sin(e.angle),
    k = e.b / e.a,
    R = [
      [co, -si, 0],
      [si, co, 0],
      [0, 0, 1],
    ],
    Rt = mat3.t(R),
    S = [
      [1, 0, 0],
      [0, 1 / k, 0],
      [0, 0, 1],
    ],
    T = [
      [1, 0, -e.x],
      [0, 1, -e.y],
      [0, 0, 1],
    ];
  const G = mat3.mul(mat3.mul(mat3.mul(mat3.mul(R, S), Rt), T), mat3.mul(H1, Nn)); // pixels -> circle of radius e.a around 0
  return { G, radius: e.a, perspective, ratio: ef.b / ef.a, shift };
}
function cubicRoots(a, b, c) {
  // x³ + a x² + b x + c = 0
  const q = (a * a - 3 * b) / 9,
    r = (2 * a * a * a - 9 * a * b + 27 * c) / 54;
  if (r * r < q * q * q) {
    const t = Math.acos(Math.max(-1, Math.min(1, r / Math.sqrt(q * q * q)))),
      m = -2 * Math.sqrt(q);
    return [
      m * Math.cos(t / 3) - a / 3,
      m * Math.cos((t + 2 * Math.PI) / 3) - a / 3,
      m * Math.cos((t - 2 * Math.PI) / 3) - a / 3,
    ];
  }
  const A = -Math.sign(r) * Math.cbrt(Math.abs(r) + Math.sqrt(r * r - q * q * q)),
    B = A === 0 ? 0 : q / A,
    out = [A + B - a / 3];
  out.complexRe = -(A + B) / 2 - a / 3;
  return out;
}
// Straighten the current photo in place. Returns a short description or null if the photo is already straight.
function straightenPhoto() {
  const small = document.createElement('canvas'),
    scale = Math.min(1, 600 / Math.max(cv.width, cv.height));
  small.width = Math.round(cv.width * scale);
  small.height = Math.round(cv.height * scale);
  const sc = small.getContext('2d');
  sc.drawImage(img, 0, 0, small.width, small.height);
  const se = findEllipse(sc.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
  if (!se) return null;
  const sx = cv.width / small.width,
    edge = { x: se.x * sx, y: se.y * sx, a: se.a * sx, b: se.b * sx, angle: se.angle };
  ctx.drawImage(img, 0, 0, cv.width, cv.height);
  const src = ctx.getImageData(0, 0, cv.width, cv.height),
    W = cv.width,
    H = cv.height,
    st = straighteningHomography(src.data, W, H, edge);
  if (!st) return null;
  // Output: keep the target size, cover the photo but at most ±2.6 black radii (ring 1), at most 1600 px.
  let k = edge.a / st.radius,
    minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of [
    [0, 0],
    [W, 0],
    [0, H],
    [W, H],
    [W / 2, 0],
    [W / 2, H],
    [0, H / 2],
    [W, H / 2],
  ]) {
    const p = mat3.apply(st.G, x, y);
    if (p.w <= 0) continue;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const lim = 2.6 * st.radius;
  minX = Math.max(minX, -lim);
  minY = Math.max(minY, -lim);
  maxX = Math.min(maxX, lim);
  maxY = Math.min(maxY, lim);
  if (!(maxX > minX && maxY > minY)) return null;
  k = Math.min(k, 1600 / (maxX - minX), 1600 / (maxY - minY));
  const outW = Math.round((maxX - minX) * k),
    outH = Math.round((maxY - minY) * k),
    Hout = mat3.mul(
      [
        [k, 0, -minX * k],
        [0, k, -minY * k],
        [0, 0, 1],
      ],
      st.G,
    ),
    inv = mat3.inv(Hout);
  if (!inv) return null;
  const out = new ImageData(outW, outH),
    s = src.data,
    o = out.data;
  for (let y = 0; y < outH; y++)
    for (let x = 0; x < outW; x++) {
      const w = inv[2][0] * x + inv[2][1] * y + inv[2][2],
        u = (inv[0][0] * x + inv[0][1] * y + inv[0][2]) / w,
        v = (inv[1][0] * x + inv[1][1] * y + inv[1][2]) / w,
        j = (y * outW + x) * 4;
      if (!(u >= 0 && v >= 0 && u < W - 1 && v < H - 1)) {
        o[j] = o[j + 1] = o[j + 2] = 128;
        o[j + 3] = 255;
        continue;
      }
      const iu = Math.floor(u),
        iv = Math.floor(v),
        fu = u - iu,
        fv = v - iv,
        k0 = (iv * W + iu) * 4,
        k1 = k0 + 4,
        k2 = k0 + W * 4,
        k3 = k2 + 4;
      for (let ch = 0; ch < 3; ch++)
        o[j + ch] =
          s[k0 + ch] * (1 - fu) * (1 - fv) +
          s[k1 + ch] * fu * (1 - fv) +
          s[k2 + ch] * (1 - fu) * fv +
          s[k3 + ch] * fu * fv;
      o[j + 3] = 255;
    }
  const straight = document.createElement('canvas');
  straight.width = outW;
  straight.height = outH;
  straight.getContext('2d').putImageData(out, 0, 0);
  cv.width = outW;
  cv.height = outH;
  img = straight;
  photo = straight.toDataURL('image/jpeg', 0.94);
  rectification = rectification ? mat3.mul(Hout, rectification) : Hout;
  return (
    'Schräg aufgenommenes Foto automatisch entzerrt (' +
    Math.round((Math.acos(Math.min(1, st.ratio)) * 180) / Math.PI) +
    '°' +
    (st.perspective ? ', perspektivisch' : '') +
    '). '
  );
}
