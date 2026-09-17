const dashboardUrlEl = document.getElementById('dashboardUrl');
const statusEl = document.getElementById('status');

async function load() {
  const { dashboardUrl } = await chrome.storage.local.get(['dashboardUrl']);
  if (dashboardUrl) dashboardUrlEl.value = dashboardUrl;
}

document.getElementById('save').addEventListener('click', async () => {
  await chrome.storage.local.set({
    dashboardUrl: dashboardUrlEl.value.trim().replace(/\/$/, '')
  });
  statusEl.textContent = chrome.i18n.getMessage('savedStatus');
  setTimeout(() => (statusEl.textContent = ''), 2000);
});

load();
