// Zoom, magnifier and fine adjustment.
// Scroll the resized canvas to the target centre; fall back to the image centre.
function zoomScroll(renderW, renderH, viewW, viewH, imageW, imageH, point) {
  const p = point || { x: imageW / 2, y: imageH / 2 };
  return {
    left: Math.max(0, Math.min(Math.max(0, renderW - viewW), (p.x / imageW) * renderW - viewW / 2)),
    top: Math.max(0, Math.min(Math.max(0, renderH - viewH), (p.y / imageH) * renderH - viewH / 2)),
  };
}
function applyZoom() {
  const value = Number($('zoom').value) || 100;
  $('zoomValue').textContent = value + ' %';
  cv.style.width = value + '%';
  if (!img) return;
  const stage = $('stage'),
    rect = cv.getBoundingClientRect(),
    offset = zoomScroll(rect.width, rect.height, stage.clientWidth, stage.clientHeight, cv.width, cv.height, center);
  stage.scrollLeft = offset.left;
  stage.scrollTop = offset.top;
}
function drawLoupe() {
  if (!img || !center || $('finePanel').classList.contains('hidden')) return;
  const l = $('loupe'),
    lc = l.getContext('2d'),
    edge = $('focus').value === 'edge',
    x = center.x + (edge ? radius || 0 : 0),
    y = center.y,
    sw = 80,
    sh = 45;
  lc.fillStyle = '#09121e';
  lc.fillRect(0, 0, l.width, l.height);
  lc.drawImage(img, x - sw / 2, y - sh / 2, sw, sh, 0, 0, l.width, l.height);
  lc.strokeStyle = '#45d8ff';
  lc.lineWidth = 1;
  lc.beginPath();
  lc.moveTo(l.width / 2 - 20, l.height / 2);
  lc.lineTo(l.width / 2 + 20, l.height / 2);
  lc.moveTo(l.width / 2, l.height / 2 - 20);
  lc.lineTo(l.width / 2, l.height / 2 + 20);
  lc.stroke();
  $('fineInfo').textContent =
    'Mitte: ' +
    center.x.toFixed(1) +
    ' / ' +
    center.y.toFixed(1) +
    ' Pixel · Radius: ' +
    (radius ? radius.toFixed(1) : '—') +
    ' Pixel · Referenz: ' +
    profile().edge;
}
$('fine').onclick = () => {
  if (!img) return;
  if (!center || !radius) {
    checkpoint();
    center = center || { x: cv.width / 2, y: cv.height / 2 };
    radius = radius || Math.min(cv.width, cv.height) * 0.35;
    invalidate();
    status('Manueller Startwert: Mitte und Kreis mit den Tasten passend einstellen, danach Treffer erkennen.');
  }
  $('finePanel').classList.remove('hidden');
  draw();
};
$('focus').onchange = drawLoupe;
document.querySelectorAll('[data-nudge]').forEach(
  (b) =>
    (b.onclick = () => {
      if (!img || !center || !radius) return;
      checkpoint();
      const step = Number($('step').value) || 2,
        n = b.dataset.nudge;
      if (n === 'left') center.x = Math.max(0, center.x - step);
      if (n === 'right') center.x = Math.min(cv.width, center.x + step);
      if (n === 'up') center.y = Math.max(0, center.y - step);
      if (n === 'down') center.y = Math.min(cv.height, center.y + step);
      if (n === 'smaller') radius = Math.max(20, radius - step);
      if (n === 'larger') radius = Math.min(2300, radius + step);
      invalidate();
    }),
);
$('fineDone').onclick = () => {
  $('finePanel').classList.add('hidden');
  setMode('add');
  status('Einstellung übernommen. Ringüberlagerung prüfen, danach Treffer erkennen oder korrigieren.');
};
$('name').oninput = update;
$('confirmed').onchange = update;
