// ---- Live camera with aiming guide ----
// Shows the camera image with a guide ring and checks a few times per second whether the black mark
// is complete, centred, large enough and seen straight on. Capturing hands the full frame to loadPhoto.
const live = { stream: null, timer: 0, track: null, torch: false, ready: false };
function liveStatus(text, good) {
  const el = $('liveHint');
  el.textContent = text;
  el.classList.toggle('good', !!good);
}
function liveRect() {
  const v = $('liveVideo'),
    vw = v.videoWidth,
    vh = v.videoHeight,
    bw = v.clientWidth,
    bh = v.clientHeight;
  if (!vw || !vh) return null;
  const s = Math.min(bw / vw, bh / vh);
  return { x: (bw - vw * s) / 2, y: (bh - vh * s) / 2, w: vw * s, h: vh * s, s };
}
function liveGuide() {
  const r = liveRect(),
    o = $('liveOverlay');
  o.width = o.clientWidth;
  o.height = o.clientHeight;
  const g = o.getContext('2d');
  g.clearRect(0, 0, o.width, o.height);
  if (!r) return null;
  const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 },
    rad = Math.min(r.w, r.h) * 0.34;
  g.lineWidth = 3;
  g.strokeStyle = live.ready ? '#36efab' : '#ffffffcc';
  g.setLineDash([12, 8]);
  g.beginPath();
  g.arc(c.x, c.y, rad, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  g.beginPath();
  g.moveTo(c.x - 14, c.y);
  g.lineTo(c.x + 14, c.y);
  g.moveTo(c.x, c.y - 14);
  g.lineTo(c.x, c.y + 14);
  g.stroke();
  return { r, c, rad };
}
function liveCheck() {
  const v = $('liveVideo');
  if (!v.videoWidth) return;
  const guide = liveGuide();
  if (!guide) return;
  const small = document.createElement('canvas'),
    k = Math.min(1, 320 / Math.max(v.videoWidth, v.videoHeight));
  small.width = Math.round(v.videoWidth * k);
  small.height = Math.round(v.videoHeight * k);
  const sc = small.getContext('2d', { willReadFrequently: true });
  sc.drawImage(v, 0, 0, small.width, small.height);
  const pix = sc.getImageData(0, 0, small.width, small.height).data;
  const e = findEllipse(pix, small.width, small.height);
  live.ready = false;
  if (!e) {
    liveStatus('Schwarzen Kreis vollständig in den Ring bringen.');
    liveGuide();
    return;
  }
  const minDim = Math.min(small.width, small.height),
    size = e.a / (minDim * 0.34),
    off = Math.hypot(e.x - small.width / 2, e.y - small.height / 2) / minDim,
    tilt = Math.round((Math.acos(Math.min(1, e.b / e.a)) * 180) / Math.PI);
  if (size < 0.75) liveStatus('Näher heran – der schwarze Kreis soll den Ring ausfüllen.');
  else if (size > 1.2) liveStatus('Etwas weiter weg – der helle Rand muss rundum sichtbar sein.');
  else if (off > 0.08) liveStatus('Scheibe mittig ausrichten.');
  else if (tilt > 12) liveStatus('Handy parallel zur Scheibe halten (ca. ' + tilt + '° schräg).');
  else {
    live.ready = true;
    liveStatus('Scheibe erkannt' + (tilt > 8 ? ' (leicht schräg, wird entzerrt)' : '') + ' – jetzt auslösen.', true);
  }
  liveGuide();
}
async function openLiveCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    status('Live-Kamera wird hier nicht unterstützt. „Foto aufnehmen“ verwenden.');
    $('camera').click();
    return;
  }
  $('liveView').classList.remove('hidden');
  liveStatus('Kamera wird gestartet …');
  try {
    live.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    });
  } catch (err) {
    closeLiveCamera();
    status(
      'Kamera nicht verfügbar (' +
        (err.name === 'NotAllowedError' ? 'Zugriff verweigert' : err.message) +
        '). „Foto aufnehmen“ verwenden.',
    );
    return;
  }
  const v = $('liveVideo');
  v.srcObject = live.stream;
  live.track = live.stream.getVideoTracks()[0];
  const caps = live.track.getCapabilities ? live.track.getCapabilities() : {};
  $('liveTorch').classList.toggle('hidden', !caps.torch);
  await v.play().catch(() => {});
  live.timer = setInterval(liveCheck, 350);
}
function closeLiveCamera() {
  clearInterval(live.timer);
  live.timer = 0;
  if (live.stream) live.stream.getTracks().forEach((t) => t.stop());
  live.stream = null;
  live.track = null;
  live.torch = false;
  live.ready = false;
  $('liveVideo').srcObject = null;
  $('liveView').classList.add('hidden');
}
async function captureLive() {
  const v = $('liveVideo');
  if (!v.videoWidth) return;
  let data = null;
  // A real still photo has more resolution than a video frame where the browser supports it.
  if (typeof ImageCapture !== 'undefined' && live.track) {
    try {
      const blob = await new ImageCapture(live.track).takePhoto();
      data = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = rej;
        fr.readAsDataURL(blob);
      });
    } catch (e) {
      data = null;
    }
  }
  if (!data) {
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    data = c.toDataURL('image/jpeg', 0.95);
  }
  closeLiveCamera();
  try {
    await loadPhoto(data);
  } catch (err) {
    status('Foto nicht geladen: ' + err.message);
  }
}
$('liveCamera').onclick = openLiveCamera;
$('liveCancel').onclick = closeLiveCamera;
$('liveShoot').onclick = captureLive;
$('liveTorch').onclick = async () => {
  if (!live.track) return;
  live.torch = !live.torch;
  try {
    await live.track.applyConstraints({ advanced: [{ torch: live.torch }] });
  } catch (e) {
    live.torch = false;
  }
  $('liveTorch').classList.toggle('active', live.torch);
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && live.stream) closeLiveCamera();
});
addEventListener('resize', () => {
  if (live.stream) liveGuide();
});
