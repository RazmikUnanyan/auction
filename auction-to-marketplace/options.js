const dashboardUrlEl = document.getElementById('dashboardUrl');
const apiKeyEl = document.getElementById('apiKey');
const statusEl = document.getElementById('status');

async function load() {
  const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
  if (dashboardUrl) dashboardUrlEl.value = dashboardUrl;
  if (apiKey) apiKeyEl.value = apiKey;
}

document.getElementById('save').addEventListener('click', async () => {
  await chrome.storage.local.set({
    dashboardUrl: dashboardUrlEl.value.trim().replace(/\/$/, ''),
    apiKey: apiKeyEl.value.trim()
  });
  statusEl.textContent = chrome.i18n.getMessage('savedStatus');
  setTimeout(() => (statusEl.textContent = ''), 2000);
});

load();
