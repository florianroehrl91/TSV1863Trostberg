// Loading photos and marking hits on the canvas.
async function loadPhoto(src, straighten = true) {
  const next = new Image();
  await new Promise((resolve, reject) => {
    next.onload = resolve;
    next.onerror = () => reject(Error('Ungültiges Bild'));
    next.src = src;
  });
  const scale = Math.min(1, 1600 / Math.max(next.width, next.height));
  cv.width = Math.round(next.width * scale);
  cv.height = Math.round(next.height * scale);
  ctx.drawImage(next, 0, 0, cv.width, cv.height);
  const normalized = cv.toDataURL('image/jpeg', 0.94);
  const normal = new Image();
  await new Promise((resolve, reject) => {
    normal.onload = resolve;
    normal.onerror = reject;
    normal.src = normalized;
  });
  img = normal;
  photo = normalized;
  rectification = [
    [scale, 0, 0],
    [0, scale, 0],
    [0, 0, 1],
  ];
  straightenPending = straighten;
  center = null;
  radius = null;
  hits = [];
  undoStack = [];
  $('empty').classList.add('hidden');
  cv.classList.remove('hidden');
  $('zoom').value = 100;
  $('zoomValue').textContent = '100 %';
  cv.style.width = '100%';
  $('stage').scrollLeft = 0;
  $('stage').scrollTop = 0;
  document.querySelectorAll('[data-mode],#detect,#clear,#auto,#fine').forEach((b) => (b.disabled = false));
  $('finePanel').classList.add('hidden');
  invalidate();
  setMode('center');
  autoCalibrate(true);
}
for (const id of ['file', 'camera'])
  $(id).onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const u = URL.createObjectURL(f);
    try {
      if (f.size > 30 * 1024 * 1024) throw Error('Bitte ein Foto unter 30 MB wählen.');
      await loadPhoto(u);
    } catch (err) {
      status('Foto nicht geladen: ' + err.message);
    } finally {
      URL.revokeObjectURL(u);
      e.target.value = '';
    }
  };
cv.onclick = (e) => {
  if (!img) return;
  const r = cv.getBoundingClientRect(),
    p = { x: ((e.clientX - r.left) * cv.width) / r.width, y: ((e.clientY - r.top) * cv.height) / r.height };
  if (mode === 'center') {
    checkpoint();
    center = p;
    radius = null;
    invalidate();
    setMode('edge');
    return;
  }
  if (mode === 'edge') {
    if (!center) {
      status('Zuerst Mitte setzen.');
      return;
    }
    const rad = Math.hypot(p.x - center.x, p.y - center.y);
    if (rad < 20) {
      status('Referenzring zu nah an der Mitte.');
      return;
    }
    checkpoint();
    radius = rad;
    invalidate();
    setMode('add');
    return;
  }
  if (mode === 'add') {
    if (hits.length >= 500) {
      status('Maximal 500 Markierungen pro Bild.');
      return;
    }
    checkpoint();
    hits.push(p);
    invalidate();
    return;
  }
  if (mode === 'move' && selected >= 0) {
    checkpoint();
    hits[selected] = p;
    invalidate();
    status('Treffer verschoben. Nächste Markierung wählen.');
    return;
  }
  let near = -1,
    d = Infinity;
  hits.forEach((h, i) => {
    const dd = Math.hypot(h.x - p.x, h.y - p.y);
    if (dd < d) {
      d = dd;
      near = i;
    }
  });
  if (near < 0 || d > (30 * cv.width) / r.width) {
    status('Bitte näher an eine Markierung tippen.');
    return;
  }
  if (mode === 'remove') {
    checkpoint();
    hits.splice(near, 1);
    invalidate();
  } else {
    selected = near;
    draw();
    status('Jetzt den korrekten Mittelpunkt für Treffer ' + (near + 1) + ' antippen.');
  }
};
document.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
$('zoom').oninput = applyZoom;
$('overlay').onchange = draw;
$('undo').onclick = () => {
  const s = undoStack.pop();
  if (!s) return;
  center = s.center;
  radius = s.radius;
  hits = s.hits;
  invalidate();
};
$('clear').onclick = () => {
  if (!hits.length || confirm('Alle Markierungen löschen?')) {
    checkpoint();
    hits = [];
    invalidate();
  }
};
