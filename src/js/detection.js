// Automatic evaluation: target, straightening and hits.
function runDetection() {
  ctx.drawImage(img, 0, 0, cv.width, cv.height);
  let result = $('detector').value === 'ai' ? detectHolesAI() : null;
  if (!result)
    result = detectHoles(
      ctx.getImageData(0, 0, cv.width, cv.height).data,
      cv.width,
      cv.height,
      center,
      radius,
      Number($('caliber').value),
      profile().reference,
    );
  hits = result.hits.slice(0, 500);
  return result;
}
function autoCalibrate(withHits) {
  if (!img) return false;
  let note = '';
  if (straightenPending) {
    straightenPending = false;
    try {
      note = straightenPhoto() || '';
    } catch (e) {
      note = '';
    }
  }
  const small = document.createElement('canvas'),
    scale = Math.min(1, 600 / Math.max(cv.width, cv.height));
  small.width = Math.round(cv.width * scale);
  small.height = Math.round(cv.height * scale);
  const sc = small.getContext('2d');
  sc.drawImage(img, 0, 0, small.width, small.height);
  const pixels = sc.getImageData(0, 0, small.width, small.height).data,
    outer = findTarget(pixels, small.width, small.height) || findTargetByEdges(pixels, small.width, small.height),
    result = outer ? refineInnerRings(pixels, small.width, small.height, outer, profile().reference) : null;
  if (!result) {
    draw();
    status(
      note +
        'Kein ausreichend runder, vollständiger Spiegel erkannt. Den gesamten schwarzen Kreis frontal mit hellem Rand fotografieren oder „Fein einstellen · Lupe“ verwenden. Vorhandene Messpunkte bleiben erhalten.',
    );
    return false;
  }
  checkpoint();
  center = { x: (result.center.x * cv.width) / small.width, y: (result.center.y * cv.height) / small.height };
  radius = (result.radius * (cv.width / small.width + cv.height / small.height)) / 2;
  // Second pass on the full-resolution photo: the scaled-down search only gives a starting point.
  if (scale < 1) {
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const fine = refineInnerRings(
      ctx.getImageData(0, 0, cv.width, cv.height).data,
      cv.width,
      cv.height,
      { center, radius },
      profile().reference,
    );
    if (fine.innerVerified) {
      center = fine.center;
      radius = fine.radius;
      result.innerVerified = true;
      result.ringsUsed = fine.ringsUsed;
    }
  }
  let found = null;
  if (withHits) found = runDetection();
  invalidate();
  setMode('add');
  status(
    note +
      (result.innerVerified
        ? 'Mitte anhand von ' + result.ringsUsed + ' inneren Ringlinien geprüft. '
        : 'Nur Außenrand erkannt; Mitte mit Lupe kontrollieren. ') +
      profile().edge +
      ' automatisch gesetzt. ' +
      (found ? hits.length + ' Trefferkandidaten' + (found.ai ? ' (KI)' : '') + '. ' : '') +
      'Blauen Kreis, Ringe und Treffer kontrollieren; bei Bedarf mit Lupe und Tasten korrigieren.',
  );
  return true;
}
$('auto').onclick = () => {
  if (!img) return;
  if (hits.length && !confirm('Scheibe neu erkennen und Treffermarkierungen ersetzen?')) return;
  autoCalibrate(true);
};
$('detect').onclick = () => {
  if (!img) return;
  if (!center || !radius) {
    autoCalibrate(true);
    return;
  }
  if (hits.length && !confirm('Vorhandene Markierungen durch die Erkennung ersetzen?')) return;
  checkpoint();
  const result = runDetection();
  invalidate();
  setMode('add');
  status(
    hits.length +
      ' Trefferkandidaten im schwarzen Spiegel. ' +
      (result.groups ? result.groups + ' Bereiche versuchsweise getrennt. ' : '') +
      'Alle Markierungen prüfen und fehlende Treffer ergänzen. Direkt am schwarzen Rand liegende Löcher gegebenenfalls manuell ergänzen.',
  );
};
