// Schießbuch: saving, history, backup export and import.
function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('trostberg-schiessbuch-v1', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('results', { keyPath: 'id' });
    r.onsuccess = () => {
      db = r.result;
      resolve();
    };
    r.onerror = () => reject(r.error);
  });
}
function transaction(fn, write = false) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('results', write ? 'readwrite' : 'readonly'),
      req = fn(tx.objectStore('results'));
    let value;
    req.onsuccess = () => (value = req.result);
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || Error('Speichern abgebrochen'));
  });
}
function show(history) {
  $('history').classList.toggle('hidden', !history);
  $('measure').classList.toggle('hidden', history);
  $('tabHistory').classList.toggle('active', history);
  $('tabPhoto').classList.toggle('active', !history);
  $('tabTeiler').classList.toggle('active', !history && $('profile').value === 'teiler');
  $('tabPhoto').classList.toggle('active', !history && $('profile').value !== 'teiler');
  if (history && db) refresh().catch((e) => ($('historyStatus').textContent = e.message));
}
$('tabTeiler').onclick = () => {
  if ($('profile').value !== 'teiler') {
    $('profile').value = 'teiler';
    $('profile').onchange();
  }
  $('corrections').open = false;
  show(false);
};
$('tabPhoto').onclick = () => {
  if ($('profile').value === 'teiler') {
    $('profile').value = 'precision';
    $('profile').onchange();
  }
  show(false);
};
$('tabHistory').onclick = () => show(true);
async function refresh() {
  records = await transaction((s) => s.getAll());
  records.sort((a, b) => b.date.localeCompare(a.date));
  $('entries').replaceChildren();
  if (!records.length) {
    $('entries').textContent = 'Noch keine Trainings gespeichert.';
    return;
  }
  for (const r of records) {
    const el = document.createElement('div'),
      title = document.createElement('strong'),
      p = document.createElement('p'),
      open = document.createElement('button'),
      del = document.createElement('button');
    el.className = 'entry';
    title.textContent = r.name + ' · ' + (r.profile === 'teiler' ? r.best.toFixed(1) + ' T' : r.total + ' Ringe');
    p.className = 'muted';
    p.textContent =
      new Date(r.date).toLocaleString('de-DE') +
      ' · ' +
      profiles[r.profile].label +
      ' · ' +
      r.hits.length +
      ' Treffer' +
      (r.note ? ' · ' + r.note : '');
    open.textContent = 'Foto und Auswertung öffnen';
    open.onclick = async () => {
      try {
        $('profile').value = r.profile;
        $('caliber').value = r.caliber;
        profileUI();
        await loadPhoto(r.photo, false);
        center = { ...r.center };
        radius = r.radius;
        hits = r.hits.map((h) => ({ ...h }));
        $('name').value = r.name;
        $('note').value = r.note;
        invalidate();
        document.querySelector('#clubNav [data-go=measure]').click();
        status('Gespeicherte Auswertung geöffnet. Erneutes Speichern erstellt einen neuen Eintrag.');
      } catch (e) {
        $('historyStatus').textContent = 'Öffnen fehlgeschlagen: ' + e.message;
      }
    };
    del.textContent = 'Löschen';
    del.onclick = async () => {
      if (confirm('Training von ' + r.name + ' löschen?'))
        try {
          await transaction((s) => s.delete(r.id), true);
          await refresh();
        } catch (e) {
          $('historyStatus').textContent = e.message;
        }
    };
    el.append(title, p, open, del);
    $('entries').append(el);
  }
}
$('save').onclick = async () => {
  const ms = measurements();
  if (!db || !ms.length || !$('confirmed').checked || !$('name').value.trim()) return;
  const s = statistics(ms),
    r = {
      id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
      date: new Date().toISOString(),
      name: $('name').value.trim(),
      note: $('note').value.trim(),
      profile: $('profile').value,
      caliber: Number($('caliber').value),
      photo,
      center: { ...center },
      radius,
      hits: hits.map((h) => ({ ...h })),
      total: s.total,
      best: s.best,
      status: 'unvalidated',
    };
  try {
    await transaction((st) => st.put(r), true);
    $('confirmed').checked = false;
    update();
    $('saveMessage').textContent = 'Training mit Foto gespeichert. Regelmäßig eine Sicherung exportieren.';
  } catch (e) {
    $('saveMessage').textContent = 'Nicht gespeichert: ' + e.message;
  }
};
function download(data, name) {
  const u = URL.createObjectURL(new Blob([data], { type: 'application/json' })),
    a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
$('export').onclick = async () => {
  if (!db) return;
  try {
    const data = await transaction((s) => s.getAll());
    download(
      JSON.stringify({ format: 'trostberg-schiessbuch', version: 1, records: data }),
      'Trostberg_Sicherung_' + new Date().toISOString().slice(0, 10) + '.json',
    );
  } catch (e) {
    $('historyStatus').textContent = 'Export fehlgeschlagen: ' + e.message;
  }
};
function validRecord(r) {
  const pt = (p) =>
    p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x <= 1600 && p.y <= 1600;
  if (
    !r ||
    !Object.hasOwn(profiles, r.profile) ||
    typeof r.id !== 'string' ||
    r.id.length > 150 ||
    typeof r.name !== 'string' ||
    r.name.length > 100 ||
    typeof r.note !== 'string' ||
    r.note.length > 250 ||
    !Number.isFinite(Date.parse(r.date)) ||
    !Number.isFinite(r.caliber) ||
    r.caliber < 4 ||
    r.caliber > 15 ||
    !Number.isFinite(r.radius) ||
    r.radius < 20 ||
    r.radius > 2300 ||
    !pt(r.center) ||
    !Array.isArray(r.hits) ||
    !r.hits.length ||
    r.hits.length > 500 ||
    !r.hits.every(pt) ||
    typeof r.photo !== 'string' ||
    !r.photo.startsWith('data:image/jpeg;base64,') ||
    r.photo.length > 12000000
  )
    return false;
  const ms = r.hits.map(
    (h) => (Math.hypot(h.x - r.center.x, h.y - r.center.y) * profiles[r.profile].reference) / r.radius,
  );
  return (
    Number.isFinite(r.best) &&
    Math.abs(Math.min(...ms) * 100 - r.best) < 0.001 &&
    r.total === ms.reduce((s, mm) => s + scoreDistance(mm, profiles[r.profile], r.caliber), 0)
  );
}
$('restore').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f || !db) return;
  try {
    if (f.size > 100 * 1024 * 1024) throw Error('Sicherung größer als 100 MB.');
    const data = JSON.parse(await f.text());
    if (
      data.format !== 'trostberg-schiessbuch' ||
      data.version !== 1 ||
      !Array.isArray(data.records) ||
      data.records.length > 500 ||
      !data.records.every(validRecord)
    )
      throw Error('Ungültige oder inkompatible Sicherung.');
    const existing = new Set(await transaction((s) => s.getAllKeys()));
    let added = 0;
    await new Promise((resolve, reject) => {
      const tx = db.transaction('results', 'readwrite'),
        s = tx.objectStore('results');
      for (const r of data.records)
        if (!existing.has(r.id)) {
          s.add(r);
          existing.add(r.id);
          added++;
        }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    await refresh();
    $('historyStatus').textContent = added + ' neue Trainings importiert. Vorhandene Einträge bleiben erhalten.';
  } catch (err) {
    $('historyStatus').textContent = 'Import fehlgeschlagen: ' + err.message;
  } finally {
    e.target.value = '';
  }
};
