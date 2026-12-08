// App version (from src/version.json, written in by the build) and the update notice.
// The installed app checks version.json on the server; a different build means a newer version is online.
function versionText() {
  const [y, m, d] = APP_VERSION.date.split('-');
  return 'Version ' + APP_VERSION.version + ' · ' + d + '.' + m + '.' + y + ' · Build ' + APP_VERSION.build;
}
$('appVersion').textContent = versionText();
$('footerVersion').textContent = versionText() + '.';
async function checkForUpdate() {
  if (location.protocol === 'file:') return; // standalone file: no server to ask
  try {
    const response = await fetch('version.json', { cache: 'no-store' });
    if (!response.ok) return;
    const online = await response.json();
    if (online.build && online.build !== APP_VERSION.build) $('updateBanner').classList.remove('hidden');
  } catch {
    // offline: try again later
  }
}
$('updateReload').onclick = () => location.reload();
setTimeout(checkForUpdate, 3000);
setInterval(checkForUpdate, 30 * 60 * 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkForUpdate();
});
