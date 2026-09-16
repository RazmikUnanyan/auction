const apiKeyEl = document.getElementById('apiKey');
const watermarkEl = document.getElementById('watermark');
const dashboardUrlEl = document.getElementById('dashboardUrl');
const replaceBackgroundEl = document.getElementById('replaceBackground');
const statusEl = document.getElementById('status');

async function load() {
  const { geminiApiKey, watermarkText, replaceBackground, dashboardUrl } = await chrome.storage.local.get([
    'geminiApiKey', 'watermarkText', 'replaceBackground', 'dashboardUrl'
  ]);
  if (geminiApiKey) apiKeyEl.value = geminiApiKey;
  if (watermarkText) watermarkEl.value = watermarkText;
  if (dashboardUrl) dashboardUrlEl.value = dashboardUrl;
  replaceBackgroundEl.checked = !!replaceBackground;
}

document.getElementById('save').addEventListener('click', async () => {
  await chrome.storage.local.set({
    geminiApiKey: apiKeyEl.value.trim(),
    watermarkText: watermarkEl.value.trim(),
    dashboardUrl: dashboardUrlEl.value.trim().replace(/\/$/, ''),
    replaceBackground: replaceBackgroundEl.checked
  });
  statusEl.textContent = chrome.i18n.getMessage('savedStatus');
  setTimeout(() => (statusEl.textContent = ''), 2000);
});

load();
