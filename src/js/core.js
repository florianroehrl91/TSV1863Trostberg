// State, scoring, drawing and layout of the measurement view.
const $ = (id) => document.getElementById(id),
  cv = $('canvas'),
  ctx = cv.getContext('2d');
const profiles = {
  precision: {
    label: '2.53 · 9 mm · Präzision',
    reference: 100,
    edge: '7er-Außenrand · Ø 200 mm',
    rings: [25, 50, 75, 100, 125, 150, 175, 200, 225, 250],
    caliber: 9.03,
  },
  duel: {
    label: '2.53 · 9 mm · Duell',
    reference: 250,
    edge: '5er-Außenrand · Ø 500 mm',
    rings: [50, 90, 130, 170, 210, 250],
    caliber: 9.03,
  },
  teiler: {
    label: '.22 l.r. · Teilermessung',
    reference: 100,
    edge: '7er-Außenrand · Ø 200 mm',
    rings: [25, 50, 75, 100, 125, 150, 175, 200, 225, 250],
    caliber: 5.6,
  },
};
let img = null,
  photo = '',
  center = null,
  radius = null,
  hits = [],
  mode = 'center',
  selected = -1,
  db = null,
  records = [],
  undoStack = [];
const profile = () => profiles[$('profile').value];
function status(s) {
  $('status').textContent = s;
}
function checkpoint() {
  undoStack.push({ center: center ? { ...center } : null, radius, hits: hits.map((h) => ({ ...h })) });
  if (undoStack.length > 30) undoStack.shift();
}
function invalidate() {
  $('confirmed').checked = false;
  $('saveMessage').textContent = '';
  selected = -1;
  update();
}
function setMode(m) {
  mode = m;
  selected = -1;
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('selected', b.dataset.mode === m));
  status(
    {
      center: 'Scheibenmittelpunkt antippen.',
      edge: 'Einen Punkt auf dem ' + profile().edge + ' antippen.',
      add: 'Mittelpunkt des fehlenden Einschusses antippen.',
      move: 'Erst eine Markierung antippen, dann den korrekten Mittelpunkt.',
      remove: 'Die zu entfernende Markierung antippen.',
    }[m],
  );
  draw();
}
function scoreDistance(mm, p, diameter) {
  for (let i = 0; i < p.rings.length; i++) if (mm - diameter / 2 <= p.rings[i] + 1e-8) return 10 - i;
  return 0;
}
function measurements() {
  if (!center || !radius) return [];
  return hits.map((h, i) => {
    const mm = (Math.hypot(h.x - center.x, h.y - center.y) * profile().reference) / radius;
    return { ...h, i, mm, t: mm * 100, ring: scoreDistance(mm, profile(), Number($('caliber').value)) };
  });
}
function statistics(ms) {
  const total = ms.reduce((s, h) => s + h.ring, 0);
  let spread = 0;
  for (let i = 0; i < ms.length; i++)
    for (let j = i + 1; j < ms.length; j++)
      spread = Math.max(spread, (Math.hypot(ms[i].x - ms[j].x, ms[i].y - ms[j].y) * profile().reference) / radius);
  return { total, spread, best: ms.length ? Math.min(...ms.map((h) => h.t)) : null };
}
function update() {
  const ms = measurements(),
    s = statistics(ms),
    teiler = $('profile').value === 'teiler';
  $('total').textContent = ms.length ? (teiler ? s.best.toFixed(1) + ' T' : s.total + ' Ringe') : '—';
  $('summary').textContent = ms.length
    ? (teiler ? 'Bester von ' + ms.length + ' markierten Treffern' : 'Von ' + ms.length * 10 + ' möglichen Ringen') +
      ' · Schätzung'
    : 'Mitte, Referenzring und Treffer festlegen.';
  $('count').textContent = hits.length;
  $('average').textContent = ms.length ? (s.total / ms.length).toFixed(2) : '—';
  $('spread').textContent = ms.length ? s.spread.toFixed(1) + ' mm' : '—';
  $('best').textContent = ms.length ? s.best.toFixed(1) + ' T' : '—';
  $('hits').replaceChildren();
  for (const h of ms) {
    const tr = document.createElement('tr');
    for (const value of [h.i + 1, h.ring, h.t.toFixed(1)]) {
      const td = document.createElement('td');
      td.textContent = value;
      tr.append(td);
    }
    const td = document.createElement('td'),
      b = document.createElement('button');
    b.textContent = '×';
    b.setAttribute('aria-label', 'Treffer ' + (h.i + 1) + ' entfernen');
    b.onclick = () => {
      checkpoint();
      hits.splice(h.i, 1);
      invalidate();
    };
    td.append(b);
    tr.append(td);
    $('hits').append(tr);
  }
  $('distribution').replaceChildren();
  if (ms.length && !teiler) {
    const counts = Array.from({ length: 11 }, (_, i) => ms.filter((h) => h.ring === i).length),
      max = Math.max(...counts, 1);
    for (let i = 0; i <= 10; i++) {
      const el = document.createElement('div'),
        bar = document.createElement('i'),
        n = document.createElement('span');
      n.textContent = counts[i] || '';
      bar.style.height = (counts[i] / max) * 48 + 'px';
      el.append(n, bar, document.createTextNode(String(i)));
      $('distribution').append(el);
    }
  }
  $('save').disabled = !(db && ms.length && $('confirmed').checked && $('name').value.trim());
  $('undo').disabled = !undoStack.length;
  draw();
}
function draw() {
  if (!img) return;
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(img, 0, 0, cv.width, cv.height);
  ctx.lineWidth = Math.max(1.5, cv.width / 600);
  if (center) {
    ctx.strokeStyle = '#45d8ff';
    ctx.beginPath();
    ctx.moveTo(center.x - 14, center.y);
    ctx.lineTo(center.x + 14, center.y);
    ctx.moveTo(center.x, center.y - 14);
    ctx.lineTo(center.x, center.y + 14);
    ctx.stroke();
    if (radius) {
      ctx.setLineDash([9, 7]);
      ctx.beginPath();
      ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if ($('overlay').checked) {
        ctx.strokeStyle = '#65d7c677';
        for (const mm of profile().rings) {
          const r = (mm * radius) / profile().reference;
          ctx.beginPath();
          ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  }
  const scores = measurements(),
    teiler = $('profile').value === 'teiler',
    bestIndex = scores.length ? scores.reduce((best, h) => (h.t < best.t ? h : best)).i : -1;
  hits.forEach((h, i) => {
    ctx.strokeStyle = selected === i || (teiler && i === bestIndex) ? '#ffca62' : '#36efab';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(
      h.x,
      h.y,
      Math.max(9, radius ? (radius * Number($('caliber').value)) / (2 * profile().reference) : 10),
      0,
      Math.PI * 2,
    );
    ctx.stroke();
    ctx.font = `bold ${Math.max(15, cv.width / 65)}px sans-serif`;
    ctx.fillText(
      (teiler && i === bestIndex ? '★ ' : '') + (i + 1) + (!teiler && scores[i] ? ' · ' + scores[i].ring : ''),
      h.x + 12,
      h.y - 12,
    );
  });
  drawLoupe();
}
function updateLayout() {
  const teiler = $('profile').value === 'teiler';
  document.body.classList.toggle('teiler', teiler);
  $('resultHeading').textContent = teiler ? '3 · Bester Teiler' : '3 · Ergebnis der Scheibe';
  $('hitList').open = !teiler;
  $('overlay').checked = !teiler;
  $('tabTeiler').classList.toggle('active', teiler && !$('measure').classList.contains('hidden'));
  $('tabPhoto').classList.toggle('active', !teiler && !$('measure').classList.contains('hidden'));
}
function profileUI() {
  updateLayout();
  const p = profile();
  $('edge').textContent = '② ' + p.edge;
  $('profileHelp').textContent =
    p.label + ' · Foto möglichst senkrecht zur Scheibe aufnehmen. Geschossdurchmesser bei Bedarf anpassen.';
  $('calibrationHelp').textContent =
    'Automatisch erkannt? Blauen Kreis und Ringüberlagerung prüfen. Korrektur über „Fein einstellen · Lupe“ und Pfeiltasten. Referenz: ' +
    p.edge +
    '. Der gesamte schwarze Spiegel muss sichtbar sein. Bei schrägem Foto neu fotografieren.';
}
$('profile').onchange = () => {
  undoStack = [];
  radius = null;
  $('caliber').value = profile().caliber;
  profileUI();
  invalidate();
  if (img) {
    if (!autoCalibrate(false)) setMode(center ? 'edge' : 'center');
  }
};
$('caliber').onchange = () => {
  const n = Number($('caliber').value);
  if (!Number.isFinite(n) || n < 4 || n > 15) $('caliber').value = profile().caliber;
  invalidate();
};
