// Club app (Vereins-App): today's dates and club calendar, navigation between the views, club news.
// Dates are built in (offline, 'Kalenderstand'); news are loaded from aktuelles.json on GitHub (main branch)
// and kept for offline use. News drafts stay in this browser until they are published on GitHub.
(() => {
  const panel = document.querySelector('#clubSchedule');
  const period = document.querySelector('#clubPeriod');
  const events = [
    ['2026-12-02', '2026-12-02', '', 'Aufsicht: Rudi Herleder'],
    ['2026-12-02', '2026-12-02', '19:00', 'Training Sportsch\u00fctzen (und Gastsch\u00fctzen)'],
    ['2026-12-04', '2026-12-04', '', 'Achtung! -> Kein Training!'],
    ['2026-12-04', '2026-12-04', '', 'Aufsicht: Andi Brand'],
    ['2026-12-04', '2026-12-04', '19:00', 'Weihnachtsschie\u00dfen Sportsch\u00fctzenabteilung'],
    ['2026-12-06', '2026-12-06', '10:00', 'GK Training (Nur f\u00fcr Abteilungsmitglieder)'],
    ['2026-12-07', '2026-12-07', '', 'Aufsicht: Peter Maier'],
    ['2026-12-07', '2026-12-07', '19:00', 'Training Unterhebel/ Mehrlader'],
    ['2026-12-09', '2026-12-09', '', 'Achtung! -> Kein Training!'],
    ['2026-12-09', '2026-12-09', '', 'Aufsicht: Gerd Rodig'],
    ['2026-12-09', '2026-12-09', '19:00', 'Weihnachtsschie\u00dfen Sportsch\u00fctzenabteilung'],
    ['2026-12-11', '2026-12-11', '', 'Achtung! -> Kein Training!'],
    ['2026-12-11', '2026-12-11', '', 'Aufsicht: Armin Irlacher'],
    ['2026-12-11', '2026-12-11', '19:00', 'Gaumeisterschaft KK-Standard'],
    ['2026-12-12', '2026-12-12', '19:00', 'Sportsch\u00fctzen Weihnachtsfeier 2025'],
    ['2026-12-14', '2026-12-14', '19:00', 'Gaumeisterschaft UH-C + KK-Mehrlader'],
    ['2026-12-16', '2026-12-16', '', 'Aufsicht: Flo R\u00f6hrl'],
    ['2026-12-16', '2026-12-16', '19:00', 'Training Sportsch\u00fctzen (und Gastsch\u00fctzen)'],
    ['2026-12-18', '2026-12-18', '', 'Achtung! -> Kein Training!'],
    ['2026-12-18', '2026-12-18', '', 'Aufsicht: Harald Gruber'],
    ['2026-12-18', '2026-12-18', '19:00', 'Vereinsmeisterschaft KK-Sportrevolver'],
    ['2026-12-20', '2026-12-20', '10:00', 'GK Training (Nur f\u00fcr Abteilungsmitglieder)'],
    ['2026-12-21', '2026-12-21', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2026-12-22', '2026-12-22', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2026-12-23', '2026-12-23', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2026-12-24', '2026-12-24', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2026-12-25', '2026-12-25', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2026-12-26', '2026-12-26', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2026-12-27', '2026-12-27', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2026-12-28', '2026-12-28', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2026-12-28', '2026-12-28', '19:00', 'Big-Bore-Shooting (Nur f\u00fcr Big-Bore-Mannschaft)'],
    ['2026-12-29', '2026-12-29', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2026-12-30', '2026-12-30', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2026-12-31', '2026-12-31', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2027-01-01', '2027-01-01', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2027-01-02', '2027-01-02', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2027-01-03', '2027-01-03', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2027-01-04', '2027-01-04', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2027-01-05', '2027-01-05', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2027-01-06', '2027-01-06', '', 'Achtung! -> Schie\u00dfstand geschlossen!'],
    ['2027-01-08', '2027-01-08', '19:00', 'Training Sportsch\u00fctzen (und Gastsch\u00fctzen)'],
    ['2027-01-09', '2027-01-09', '14:00', 'Gaumeisterschaft .44Mag und .45ACP in Hufschlag'],
    ['2027-01-11', '2027-01-11', '18:00', 'Waffensachkundelehrgang'],
    ['2027-01-12', '2027-01-12', '18:00', 'Waffensachkundelehrgang'],
    ['2027-01-13', '2027-01-13', '19:00', 'Training Sportsch\u00fctzen (und Gastsch\u00fctzen)'],
    ['2027-01-14', '2027-01-14', '18:00', 'Waffensachkundelehrgang'],
    ['2027-01-15', '2027-01-15', '19:00', 'Training Sportsch\u00fctzen (und Gastsch\u00fctzen)'],
    ['2027-01-17', '2027-01-17', '10:00', 'GK Training (Nur f\u00fcr Abteilungsmitglieder)'],
    ['2027-01-18', '2027-01-18', '18:00', 'Training Unterhebel/ Mehrlader'],
    ['2027-01-20', '2027-01-20', '', 'Achtung! -> Kein Training!'],
    ['2027-01-20', '2027-01-20', '19:00', 'Gaumeisterschaft GK-Revolver .357mag & GK-Pistole 9mm'],
    ['2027-01-22', '2027-01-22', '', 'Achtung! -> Kein Training!'],
    ['2027-01-22', '2027-01-22', '19:00', 'Gaumeisterschaft GK-Revolver .357mag & GK-Pistole 9mm'],
    ['2027-01-25', '2027-01-25', '19:00', 'Big-Bore-Shooting (Nur f\u00fcr Big-Bore-Mannschaft)'],
    ['2027-01-27', '2027-01-27', '', 'Achtung! -> Kein Training!'],
    ['2027-01-27', '2027-01-27', '19:00', 'Gaumeisterschaft KK-Sportpistole '],
    ['2027-01-29', '2027-01-29', '', 'Achtung! -> Kein Training!'],
    ['2027-01-29', '2027-01-29', '19:00', 'Gaumeisterschaft KK-Sportpistole '],
    ['2027-01-30', '2027-01-30', '10:00', 'Gaumeisterschaft Zimmerstutzen'],
    ['2027-01-31', '2027-01-31', '10:00', 'Gaumeisterschaft Zimmerstutzen Auflage'],
    ['2027-02-01', '2027-02-01', '19:00', 'Training Unterhebel/ Mehrlader'],
    ['2027-02-03', '2027-02-03', '', 'Achtung! -> Kein Training!'],
    ['2027-02-03', '2027-02-03', '19:00', 'Gaumeisterschaft KK-Sportpistole Auflage'],
    ['2027-02-05', '2027-02-05', '', 'Achtung! -> Kein Training!'],
    ['2027-02-05', '2027-02-05', '20:00', 'Gau und Vereinsmeisterschaft - .30-.38 Zentralfeuer'],
    ['2027-02-07', '2027-02-07', '10:00', 'GK Training (Nur f\u00fcr Abteilungsmitglieder)'],
    ['2027-02-08', '2027-02-08', '18:00', 'Training Unterhebel/ Mehrlader'],
    ['2027-02-10', '2027-02-10', '19:00', 'Training Sportsch\u00fctzen (und Gastsch\u00fctzen)'],
    ['2027-02-12', '2027-02-12', '19:00', 'Training Sportsch\u00fctzen (und Gastsch\u00fctzen)'],
    ['2027-02-15', '2027-02-15', '19:00', 'Gaumeisterschaft Perkussionsrevolver - / Pistole'],
    ['2027-02-17', '2027-02-17', '', 'Achtung! -> Kein Training!'],
    ['2027-02-17', '2027-02-17', '19:00', 'Gau und Vereinsmeisterschaft  OP-BSSB'],
    ['2027-02-19', '2027-02-19', '19:00', 'Training Sportsch\u00fctzen (und Gastsch\u00fctzen)'],
    ['2027-02-21', '2027-02-21', '10:00', 'GK Training (Nur f\u00fcr Abteilungsmitglieder)'],
    ['2027-02-22', '2027-02-22', '19:00', 'Big-Bore-Shooting (Nur f\u00fcr Big-Bore-Mannschaft)'],
    ['2027-02-24', '2027-02-24', '', 'Achtung! -> Kein Training!'],
    ['2027-02-24', '2027-02-24', '19:00', ' Gau und Vereinsmeisterschaft  GK-SpoPi'],
    ['2027-02-26', '2027-02-26', '19:00', 'Training Sportsch\u00fctzen (und Gastsch\u00fctzen)'],
  ];
  function refresh() {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
    const start = new Date(today + 'T12:00:00Z');
    const end = new Date(start);
    if (period.value === 'week') {
      start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
      end.setTime(start.getTime());
      end.setUTCDate(end.getUTCDate() + 6);
    } else if (period.value === 'month') {
      start.setUTCDate(1);
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
    }
    const first = start.toISOString().slice(0, 10),
      last = end.toISOString().slice(0, 10);
    const list = panel.querySelector('#clubList');
    list.replaceChildren();
    const headings = new Intl.DateTimeFormat('de-DE', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    let previousDay, entries;
    for (const [day, until, time, title] of events) {
      if (day > last || until < first) continue;
      if (day !== previousDay) {
        const heading = document.createElement('h3');
        heading.textContent = headings.format(new Date(day + 'T12:00:00Z'));
        entries = document.createElement('ul');
        list.append(heading, entries);
        previousDay = day;
      }
      const item = document.createElement('li');
      item.textContent = (time ? time + ' Uhr · ' : '') + title;
      entries.append(item);
    }
    if (!list.children.length && period.value === 'day') {
      const next = events.find(([day]) => day > first);
      if (next) {
        const empty = document.createElement('p');
        empty.className = 'todayEmpty';
        empty.textContent = 'Heute keine Termine.';
        const upcoming = document.createElement('div');
        upcoming.className = 'nextClubDate';
        const title = document.createElement('h3');
        title.textContent = 'Nächster Termin';
        const date = document.createElement('p');
        date.textContent = [headings.format(new Date(next[0] + 'T12:00:00Z')), next[2] ? next[2] + ' Uhr' : '', next[3]]
          .filter(Boolean)
          .join(' · ');
        upcoming.append(title, date);
        list.append(empty, upcoming);
      }
    }
    const available = first >= '2026-11-30' && last < '2027-03-01';
    panel.querySelector('#clubStatus').textContent =
      (list.textContent
        ? ''
        : available
          ? 'Keine Termine im gewählten Zeitraum. '
          : 'Für diesen Zeitraum bitte den Live-Kalender öffnen. ') + 'Kalenderstand 04.12.2026';
  }
  for (const button of panel.querySelectorAll('[data-period]'))
    button.onclick = () => {
      period.value = button.dataset.period;
      for (const other of panel.querySelectorAll('[data-period]'))
        other.setAttribute('aria-pressed', String(other === button));
      refresh();
    };
  refresh();
  period.addEventListener('change', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('offline', refresh);
})();
(() => {
  const id = (k) => document.getElementById(k);
  const showMeasurement = () => window.show(false);
  function show(page) {
    document.body.dataset.view = page;
    if (page === 'history') id('tabHistory').click();
    if (page === 'measure') showMeasurement();
    if (page === 'home' || page === 'dates') {
      id('scheduleTitle').textContent = page === 'home' ? 'Heute im Verein' : 'Vereinstermine';
      document.querySelector(page === 'home' ? '[data-period=day]' : '[data-period=week]').click();
    }
    document
      .querySelectorAll('#clubNav button')
      .forEach((b) => b.setAttribute('aria-current', b.dataset.go === page ? 'page' : 'false'));
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => show(b.dataset.go)));
  id('demoNext').onclick = () =>
    (id('demoResult').textContent =
      'Beispielmeldung: Alex Muster · Nr. 01234 · ' + id('demoDisziplin').value + '. Es wird keine E-Mail versendet.');
  id('demoDisziplin').onchange = () => (id('demoResult').textContent = '');
  const newsSource = 'https://raw.githubusercontent.com/florianroehrl91/TSV1863Trostberg/main/aktuelles.json';
  const publicKey = 'trostberg.publishedNews.v1';
  const draftKey = 'trostberg.newsDrafts.v1';
  const dateMinute = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  const fields = { title: 'newsTitle', body: 'newsBody', start: 'newsStart', end: 'newsEnd' };
  const form = id('announcementForm');
  const newsStatus = id('announcementStatus');
  let editing = null;

  function isNewsList(value) {
    return (
      Array.isArray(value) &&
      value.length <= 100 &&
      value.every(
        (item) =>
          item &&
          typeof item.title === 'string' &&
          item.title.trim().length > 0 &&
          item.title.length <= 100 &&
          typeof item.body === 'string' &&
          item.body.trim().length > 0 &&
          item.body.length <= 1500 &&
          typeof item.start === 'string' &&
          dateMinute.test(item.start) &&
          typeof item.end === 'string' &&
          dateMinute.test(item.end) &&
          item.start < item.end,
      )
    );
  }
  function storedList(key) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return isNewsList(value) ? value : null;
    } catch {
      return null;
    }
  }
  let published = storedList(publicKey) ?? [];
  let drafts = storedList(draftKey);
  function localMinute(date) {
    const values = Object.fromEntries(
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Europe/Berlin',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(date)
        .map((part) => [part.type, part.value]),
    );
    return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
  }
  function newsCard(item) {
    const article = document.createElement('article');
    const title = document.createElement('h3');
    const body = document.createElement('p');
    title.textContent = item.title;
    body.textContent = item.body;
    body.style.whiteSpace = 'pre-wrap';
    article.append(title, body);
    return article;
  }
  function renderPublished() {
    const now = localMinute(new Date());
    const active = published
      .filter((item) => item.start <= now && now < item.end)
      .sort((a, b) => b.start.localeCompare(a.start));
    id('publishedNews').replaceChildren(...active.map(newsCard));
    id('homeActions').hidden = !active.length;
  }
  function renderStartPreview() {
    const items = drafts ?? [];
    id('newsStartPreview').hidden = !items.length;
    id('newsStartPreviewCards').replaceChildren(...items.map(newsCard));
  }
  id('newsShowPreview').onclick = () => {
    if (!drafts?.length) {
      newsStatus.textContent = 'Noch keine Entwürfe vorhanden.';
      return;
    }
    show('home');
  };
  function resetEditor() {
    editing = null;
    form.reset();
    id('newsEnd').setCustomValidity('');
    id('newsSave').textContent = 'Entwurf hinzufügen';
  }
  function renderDrafts() {
    const list = id('newsDrafts');
    list.replaceChildren();
    for (const [index, item] of (drafts ?? published).entries()) {
      const card = newsCard(item);
      const time = document.createElement('small');
      time.textContent = item.start.replace('T', ' · ') + ' bis ' + item.end.replace('T', ' · ');
      const edit = document.createElement('button');
      edit.textContent = 'Bearbeiten';
      edit.onclick = () => {
        editing = index;
        for (const [key, field] of Object.entries(fields)) id(field).value = item[key];
        id('newsEnd').setCustomValidity('');
        id('newsSave').textContent = 'Änderung übernehmen';
        id('newsTitle').focus();
      };
      const remove = document.createElement('button');
      remove.textContent = 'Aus Entwurf entfernen';
      remove.onclick = () => saveDrafts((drafts ?? published).filter((_, i) => i !== index));
      card.append(time, document.createElement('br'), edit, ' ', remove);
      list.append(card);
    }
  }
  function saveDrafts(list) {
    drafts = list;
    renderStartPreview();
    resetEditor();
    id('newsPublishText').hidden = true;
    renderDrafts();
    try {
      localStorage.setItem(draftKey, JSON.stringify(drafts));
      newsStatus.textContent = 'Entwurf gespeichert. Für alle sichtbar erst nach der Veröffentlichung auf GitHub.';
    } catch {
      newsStatus.textContent = 'Entwurf für diese Sitzung übernommen.';
    }
  }
  form.addEventListener('input', () => id('newsEnd').setCustomValidity(''));
  form.onsubmit = (event) => {
    event.preventDefault();
    const item = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, id(field).value.trim()]));
    if (item.start >= item.end) {
      id('newsEnd').setCustomValidity('Das Ende muss nach dem Start liegen.');
      id('newsEnd').reportValidity();
      return;
    }
    const next = [...(drafts ?? published)];
    if (editing === null) next.push(item);
    else next[editing] = item;
    if (!isNewsList(next)) {
      newsStatus.textContent = 'Bitte Überschrift und Text eingeben. Maximal 100 Meldungen sind möglich.';
      return;
    }
    saveDrafts(next);
  };
  id('newsReset').onclick = resetEditor;
  id('newsExport').onclick = async () => {
    const output = id('newsPublishText');
    output.value = JSON.stringify(drafts ?? published, null, 2);
    output.hidden = false;
    output.select();
    try {
      await navigator.clipboard.writeText(output.value);
    } catch {
      output.focus();
      output.select();
    }
    newsStatus.textContent = 'Den Inhalt in aktuelles.json auf GitHub einsetzen und speichern.';
  };
  async function refreshPublished() {
    try {
      const response = await fetch(newsSource, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!response.ok) return;
      const items = await response.json();
      if (!isNewsList(items)) return;
      published = items;
      renderPublished();
      if (drafts === null && editing === null) renderDrafts();
      try {
        localStorage.setItem(publicKey, JSON.stringify(items));
      } catch {}
    } catch {
      // When offline, keep the last successfully loaded list.
    }
  }
  renderPublished();
  renderDrafts();
  renderStartPreview();
  refreshPublished();
  window.addEventListener('online', refreshPublished);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      renderPublished();
      refreshPublished();
    }
  });
  setInterval(renderPublished, 15000);
  show('home');
})();
