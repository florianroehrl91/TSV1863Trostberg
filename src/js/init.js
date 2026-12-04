// Start-up.
if (HOLE_NET) {
  $('detectorRow').classList.remove('hidden');
  $('detector').value = localStorage.getItem('detector') === 'ai' ? 'ai' : 'rules';
}
$('detector').onchange = () => {
  try {
    localStorage.setItem('detector', $('detector').value);
  } catch (e) {}
};
profileUI();
openDB()
  .then(update)
  .catch((e) => {
    $('saveMessage').textContent =
      'Speichern hier nicht verfügbar. Bitte in einem regulären Browser öffnen. ' + e.message;
  });
$('logo').src = ASSETS.logo;
$('sample').onclick = () => {
  $('profile').value = 'teiler';
  $('caliber').value = 5.6;
  profileUI();
  loadPhoto(ASSETS.sample22).catch((e) => status('Beispiel nicht geladen: ' + e.message));
};
