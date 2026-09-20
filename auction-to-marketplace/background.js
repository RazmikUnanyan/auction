chrome.runtime.onInstalled.addListener(() => {
  console.log('Auction → FB Marketplace: установлено');
});

// Добавляет ?carId=<id> к ссылке на отчёт AutoCheck — быстрый путь для
// content-scripts/autocheck.js, чтобы не пришлось искать машину по VIN
// (см. resolveCarId() там же). Та же логика, что withCarId() в
// app/[locale]/cars/[id]/page.tsx на дашборде.
function withCarId(url, carId) {
  try {
    const u = new URL(url);
    u.searchParams.set('carId', carId);
    return u.toString();
  } catch {
    return url;
  }
}

// Фоновые вкладки с отчётом AutoCheck, открытые ЭТИМ воркером (не
// пользователем вручную) — только их можно закрывать по сигналу
// AUTOCHECK_DONE или по таймауту. tabId -> id таймера запасного закрытия.
const autoCheckTabTimers = new Map();

// Открывает отчёт AutoCheck в фоновой (неактивной) вкладке сразу после
// сохранения машины в дашборд — content-scripts/autocheck.js подключается
// туда сам (см. manifest.json, matches для carmaxauctions.com/autocheck и
// autocheck.com) и сам же парсит + отправляет данные, здесь ничего
// внедрять не нужно. Вкладку закрываем либо по сигналу AUTOCHECK_DONE от
// content script (быстрый путь), либо по запасному таймауту — на случай,
// если скрипт не подключился или страница не отрисовалась.
function fetchAutoCheckInBackground(autocheckUrl, carId) {
  chrome.tabs.create({ url: withCarId(autocheckUrl, carId), active: false }, (tab) => {
    if (!tab || !tab.id) return;
    const timer = setTimeout(() => closeAutoCheckTab(tab.id), 15000);
    autoCheckTabTimers.set(tab.id, timer);
  });
}

function closeAutoCheckTab(tabId) {
  if (!autoCheckTabTimers.has(tabId)) return; // не наша вкладка (например, пользователь сам открыл отчёт) — не трогаем
  clearTimeout(autoCheckTabTimers.get(tabId));
  autoCheckTabTimers.delete(tabId);
  chrome.tabs.remove(tabId).catch(() => {});
}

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
      const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
      if (!dashboardUrl) {
        sendResponse({ ok: false, error: chrome.i18n.getMessage('statusSetDashboardUrlFirst') });
        return;
      }
      if (!apiKey) {
        sendResponse({ ok: false, error: chrome.i18n.getMessage('statusSetApiKeyFirst') });
        return;
      }
      try {
        const resp = await fetch(`${dashboardUrl}/api/cars`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
          body: JSON.stringify(msg.car)
        });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const saved = await resp.json();
        sendResponse({ ok: true, id: saved.id });
        if (msg.car && msg.car.autocheckUrl) {
          fetchAutoCheckInBackground(msg.car.autocheckUrl, saved.id);
        }
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true; // держим канал открытым для асинхронного sendResponse
  }

  // Снимок инбокса Marketplace от content-scripts/fb-inbox.js -> дашборд
  // (POST /api/fb-inquiries). Сервер сам привязывает треды к машинам по названию.
  // SYNC_FB_LISTINGS — то же для цен объявлений (content-scripts/fb-selling.js).
  if (msg && (msg.type === 'SYNC_FB_INBOX' || msg.type === 'SYNC_FB_LISTINGS')) {
    (async () => {
      const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
      if (!dashboardUrl || !apiKey) {
        sendResponse({ ok: false, error: 'dashboard URL / API key not set' });
        return;
      }
      try {
        const resp = await fetch(`${dashboardUrl}/api/fb-inquiries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
          body: JSON.stringify(msg.type === 'SYNC_FB_LISTINGS' ? { listings: msg.listings } : { threads: msg.threads })
        });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        sendResponse({ ok: true, result: await resp.json() });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  if (msg && msg.type === 'AUTOCHECK_DONE' && sender.tab) {
    closeAutoCheckTab(sender.tab.id);
  }
});
