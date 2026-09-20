chrome.runtime.onInstalled.addListener(() => {
  console.log('Auction → FB Marketplace: установлено');
});

// ---------- Автосинхронизация Marketplace (спрос + цена) ----------
// Раз в AUTO_SYNC_MINUTES (и после запуска браузера) открываем в фоне
// (неактивными вкладками) входящие Marketplace и "Ваши объявления" — их
// content scripts (fb-inbox.js / fb-selling.js) сами читают страницу и шлют
// данные в дашборд, после чего вкладка закрывается (по завершению синка или
// по таймауту). Если нужная вкладка уже открыта — вместо новой просим её
// синхронизироваться сейчас. Работает, пока запущен Chrome и выполнен вход в
// Facebook; без dashboardUrl/apiKey в настройках ничего не делает.
const AUTO_SYNC_ALARM = 'fbAutoSync';
const AUTO_SYNC_MINUTES = 120;
const FB_SYNC_TARGETS = [
  { url: 'https://www.facebook.com/marketplace/inbox', patterns: ['https://www.facebook.com/marketplace/inbox*', 'https://www.facebook.com/messages/*'] },
  { url: 'https://www.facebook.com/marketplace/you/selling', patterns: ['https://www.facebook.com/marketplace/you/selling*'] }
];

// tabId -> id таймера запасного закрытия (только вкладки, открытые этим воркером).
const autoSyncTabs = new Map();

function closeAutoSyncTab(tabId) {
  if (!autoSyncTabs.has(tabId)) return;
  clearTimeout(autoSyncTabs.get(tabId));
  autoSyncTabs.delete(tabId);
  chrome.tabs.remove(tabId).catch(() => {});
}

// Синхронизация по запросу из дашборда (кнопка "Синхронизировать Facebook",
// см. content-scripts/dashboard-bridge.js): запускаем ту же синхронизацию и
// ждём итог обеих частей (инбокс + цены), чтобы вернуть его в дашборд. Пока одна
// такая синхронизация идёт, повторные запросы получают тот же результат.
let pendingSync = null;

function syncFromDashboard() {
  if (pendingSync) return pendingSync.promise;
  const results = {};
  let done;
  const promise = new Promise(res => { done = res; });
  const finish = () => {
    clearTimeout(timer);
    pendingSync = null;
    done({ ok: true, inbox: results.inbox, listings: results.listings });
  };
  const timer = setTimeout(finish, 45000);
  pendingSync = {
    promise,
    report(kind, result) {
      results[kind] = result;
      if (results.inbox && results.listings) finish();
    }
  };
  chrome.storage.local.get(['dashboardUrl', 'apiKey']).then(({ dashboardUrl, apiKey }) => {
    if (!dashboardUrl || !apiKey) {
      clearTimeout(timer);
      pendingSync = null;
      done({ ok: false, error: 'not-configured' });
      return;
    }
    runAutoSync();
  });
  return promise;
}

async function runAutoSync() {
  const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
  if (!dashboardUrl || !apiKey) return;
  for (const target of FB_SYNC_TARGETS) {
    const open = await chrome.tabs.query({ url: target.patterns });
    if (open.length) {
      chrome.tabs.sendMessage(open[0].id, { type: 'FB_SYNC_NOW' }).catch(() => {});
      continue;
    }
    chrome.tabs.create({ url: target.url, active: false }, (tab) => {
      if (!tab || !tab.id) return;
      autoSyncTabs.set(tab.id, setTimeout(() => closeAutoSyncTab(tab.id), 25000));
    });
  }
}

// Создаём будильник при каждом старте воркера, если его ещё нет (сами будильники
// переживают перезапуск воркера, а вот onInstalled срабатывает не всегда).
chrome.alarms.get(AUTO_SYNC_ALARM, (alarm) => {
  if (!alarm) chrome.alarms.create(AUTO_SYNC_ALARM, { delayInMinutes: 1, periodInMinutes: AUTO_SYNC_MINUTES });
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTO_SYNC_ALARM) runAutoSync();
});
chrome.runtime.onStartup.addListener(runAutoSync);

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
        const result = await resp.json();
        sendResponse({ ok: true, result });
        if (pendingSync) pendingSync.report(msg.type === 'SYNC_FB_LISTINGS' ? 'listings' : 'inbox', result);
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
      if (sender.tab) setTimeout(() => closeAutoSyncTab(sender.tab.id), 500);
    })();
    return true;
  }

  if (msg && msg.type === 'DASHBOARD_SYNC_FB') {
    syncFromDashboard().then(sendResponse);
    return true;
  }

  if (msg && msg.type === 'AUTOCHECK_DONE' && sender.tab) {
    closeAutoCheckTab(sender.tab.id);
  }
});
