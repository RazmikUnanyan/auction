chrome.runtime.onInstalled.addListener(() => {
  console.log('Auction → FB Marketplace: установлено');
});

// Отправка одной машины в dashboard — та же логика, что у кнопки
// "Отправить в Dashboard" в попапе (см. popup.js), но вызывается из
// content script (кнопка на детальной странице аукциона, см.
// content-scripts/save-to-dashboard-button.js). Делаем fetch именно
// здесь, а не в content script: у service worker'а точно есть доступ
// к host_permissions на адрес dashboard, независимо от CSP страницы
// аукциона.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'SAVE_CAR_TO_DASHBOARD') {
    (async () => {
      const { dashboardUrl } = await chrome.storage.local.get('dashboardUrl');
      if (!dashboardUrl) {
        sendResponse({ ok: false, error: chrome.i18n.getMessage('statusSetDashboardUrlFirst') });
        return;
      }
      try {
        const resp = await fetch(`${dashboardUrl}/api/cars`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(msg.car)
        });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const saved = await resp.json();
        sendResponse({ ok: true, id: saved.id });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true; // держим канал открытым для асинхронного sendResponse
  }
});
