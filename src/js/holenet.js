// ---- Offline AI hole detection (HoleNet) ----
// Small neural network trained on the club's own confirmed results (ai/train.py). Weights: holenet-weights.js.
// Without trained weights (null) the option stays hidden and the rule-based detection is used.
let holeNet = null;
function float16Array(b64) {
  const bin = atob(b64),
    n = bin.length >> 1,
    out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const h = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8),
      s = h & 0x8000 ? -1 : 1,
      e = (h >> 10) & 31,
      m = h & 1023;
    out[i] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
  }
  return out;
}
function loadHoleNet() {
  if (!holeNet && HOLE_NET)
    holeNet = {
      ...HOLE_NET,
      layers: HOLE_NET.layers.map((l) => ({ ...l, w: float16Array(l.w), b: float16Array(l.b) })),
    };
  return holeNet;
}
// Direct convolution on CHW Float32Arrays (PyTorch weight layout out,in,k,k); inner loop runs along image rows.
function conv2d(x, C, H, W, l, relu) {
  const k = l.k,
    s = l.stride,
    d = l.dilation,
    p = d * (k >> 1),
    OH = Math.floor((H + 2 * p - d * (k - 1) - 1) / s) + 1,
    OW = Math.floor((W + 2 * p - d * (k - 1) - 1) / s) + 1,
    plane = OH * OW,
    out = new Float32Array(l.out * plane);
  for (let o = 0; o < l.out; o++) {
    const ob = o * plane;
    out.fill(l.b[o], ob, ob + plane);
    for (let c = 0; c < C; c++) {
      const ib = c * H * W;
      for (let ky = 0; ky < k; ky++)
        for (let kx = 0; kx < k; kx++) {
          const w = l.w[((o * C + c) * k + ky) * k + kx];
          if (w === 0) continue;
          const dy = ky * d - p,
            dx = kx * d - p,
            x0 = Math.max(0, Math.ceil(-dx / s)),
            x1 = Math.min(OW, Math.floor((W - 1 - dx) / s) + 1);
          for (let oy = 0; oy < OH; oy++) {
            const iy = oy * s + dy;
            if (iy < 0 || iy >= H) continue;
            const orow = ob + oy * OW,
              irow = ib + iy * W + dx;
            if (s === 1) for (let ox = x0; ox < x1; ox++) out[orow + ox] += w * x[irow + ox];
            else for (let ox = x0; ox < x1; ox++) out[orow + ox] += w * x[irow + ox * s];
          }
        }
    }
    if (relu) for (let i = ob; i < ob + plane; i++) if (out[i] < 0) out[i] = 0;
  }
  return { data: out, C: l.out, H: OH, W: OW };
}
function runHoleNet(net, rgba) {
  const S = net.size,
    N = S * S;
  let t = { data: new Float32Array(3 * N), C: 3, H: S, W: S };
  for (let i = 0; i < N; i++) {
    t.data[i] = rgba[i * 4] / 255 - 0.5;
    t.data[N + i] = rgba[i * 4 + 1] / 255 - 0.5;
    t.data[2 * N + i] = rgba[i * 4 + 2] / 255 - 0.5;
  }
  net.layers.forEach((l, i) => {
    t = conv2d(t.data, t.C, t.H, t.W, l, i < net.layers.length - 1);
  });
  return t;
}
function detectHolesAI() {
  const net = loadHoleNet();
  if (!net || !center || !radius) return null;
  const S = net.size,
    black = (radius * 100) / profile().reference,
    half = net.halfExtent * black,
    c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, S, S);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(
    img,
    ((center.x - half) * img.width) / cv.width,
    ((center.y - half) * img.height) / cv.height,
    (2 * half * img.width) / cv.width,
    (2 * half * img.height) / cv.height,
    0,
    0,
    S,
    S,
  );
  const out = runHoleNet(net, g.getImageData(0, 0, S, S).data),
    G = out.H,
    plane = G * G,
    heat = out.data,
    k = (2 * half) / S,
    found = [];
  for (let y = 0; y < G; y++)
    for (let x = 0; x < G; x++) {
      const i = y * G + x,
        v = heat[i];
      if (v <= Math.log(net.threshold / (1 - net.threshold))) continue;
      let peak = true;
      for (let dy = -1; dy <= 1 && peak; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy,
            xx = x + dx;
          if ((dx || dy) && yy >= 0 && xx >= 0 && yy < G && xx < G && heat[yy * G + xx] > v) {
            peak = false;
            break;
          }
        }
      if (!peak) continue;
      const px = (x + heat[plane + i]) * net.stride,
        py = (y + heat[2 * plane + i]) * net.stride,
        hx = center.x - half + px * k,
        hy = center.y - half + py * k;
      // Like the training: only hits inside the black are reliable.
      if (Math.hypot(hx - center.x, hy - center.y) <= black * 0.98) found.push({ x: hx, y: hy });
    }
  return { hits: found.sort((a, b) => a.y - b.y || a.x - b.x), groups: 0, ai: true };
}
