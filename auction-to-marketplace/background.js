chrome.runtime.onInstalled.addListener(() => {
  console.log('Auction → FB Marketplace: установлено');
});

// ---------- Синхронизация Marketplace (спрос + цена) — только по клику ----------
// По клику (попап или кнопка в дашборде) открываем в фоне
// (неактивными вкладками) входящие Marketplace и "Ваши объявления" — их
// content scripts (fb-inbox.js / fb-selling.js) сами читают страницу и шлют
// данные в дашборд, после чего вкладка закрывается (по завершению синка или
// по таймауту). Если нужная вкладка уже открыта — вместо новой просим её
// синхронизироваться сейчас. Нужен вход в Facebook; без dashboardUrl/apiKey в настройках ничего не делает.
const AUTO_SYNC_ALARM = 'fbAutoSync';
const FB_SYNC_TARGETS = [
  { kind: 'inbox', url: 'https://www.facebook.com/marketplace/inbox', patterns: ['https://www.facebook.com/marketplace/inbox*', 'https://www.facebook.com/messages/*'] },
  { kind: 'listings', url: 'https://www.facebook.com/marketplace/you/selling', patterns: ['https://www.facebook.com/marketplace/you/selling*'] }
];
const TAB_SYNC_TIMEOUT_MS = 100000;

// tabId -> { kind, timer } — только вкладки, открытые этим воркером.
const autoSyncTabs = new Map();

// Закрывает нашу фоновую вкладку. timedOut — вкладка не успела прислать данные
// (страница ничего не нашла или не загрузилась): сообщаем об этом ожидающей
// синхронизации из дашборда, чтобы она не висела до общего таймаута.
function closeAutoSyncTab(tabId, timedOut) {
  const entry = autoSyncTabs.get(tabId);
  if (!entry) return;
  clearTimeout(entry.timer);
  autoSyncTabs.delete(tabId);
  chrome.tabs.remove(tabId).catch(() => {});
  if (timedOut) {
    console.warn('[fb-sync] no data from the', entry.kind, 'tab within', TAB_SYNC_TIMEOUT_MS / 1000, 's');
    if (pendingSync) pendingSync.report(entry.kind, { timedOut: true });
  }
}

// Синхронизация по запросу из дашборда (кнопка "Синхронизировать Facebook",
// см. content-scripts/dashboard-bridge.js): запускаем ту же синхронизацию и
// ждём итог обеих частей (инбокс + цены), чтобы вернуть его в дашборд. Пока одна
// такая синхронизация идёт, повторные запросы получают тот же результат.
// Пока ждём, будим сервис-воркер (Chrome усыпляет его через ~30 с простоя, и
// тогда ответ дашборду потерялся бы).
let pendingSync = null;

function syncFromDashboard() {
  if (pendingSync) return pendingSync.promise;
  const results = {};
  let done;
  const promise = new Promise(res => { done = res; });
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  const finish = (extra) => {
    clearTimeout(timer);
    clearInterval(keepAlive);
    pendingSync = null;
    console.log('[fb-sync] finished', results);
    done({ ok: !extra, inbox: results.inbox, listings: results.listings, ...(extra || {}) });
  };
  const timer = setTimeout(() => finish(), 120000);
  pendingSync = {
    promise,
    report(kind, result) {
      results[kind] = result;
      if (results.inbox && results.listings) finish();
    }
  };
  console.log('[fb-sync] started from dashboard');
  chrome.storage.local.get(['dashboardUrl', 'apiKey']).then(({ dashboardUrl, apiKey }) => {
    if (!dashboardUrl || !apiKey) finish({ error: 'not-configured' });
    else runAutoSync();
  });
  return promise;
}

async function runAutoSync() {
  const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
  if (!dashboardUrl || !apiKey) return;
  for (const target of FB_SYNC_TARGETS) {
    const open = await chrome.tabs.query({ url: target.patterns });
    if (open.length) {
      // Вкладка уже открыта — просим её синхронизироваться сейчас. Если она
      // ответила, что данных нет (или скрипт не подключён), сообщаем сразу.
      chrome.tabs.sendMessage(open[0].id, { type: 'FB_SYNC_NOW' }).then((r) => {
        if (r && !r.ok && pendingSync) pendingSync.report(target.kind, { error: r.error || 'failed' });
      }).catch((err) => {
        if (pendingSync) pendingSync.report(target.kind, { error: String(err && err.message || err) });
      });
      continue;
    }
    chrome.tabs.create({ url: target.url, active: false }, (tab) => {
      if (!tab || !tab.id) return;
      console.log('[fb-sync] opened background tab for', target.kind);
      autoSyncTabs.set(tab.id, { kind: target.kind, timer: setTimeout(() => closeAutoSyncTab(tab.id, true), TAB_SYNC_TIMEOUT_MS) });
    });
  }
}

// Синхронизация с Facebook — строго по клику (кнопка в попапе или в дашборде),
// никакого расписания. Старый будильник, созданный прошлыми версиями, снимаем.
chrome.alarms.clear(AUTO_SYNC_ALARM);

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

  // Автоподключение к дашборду (см. content-scripts/dashboard-bridge.js).
  // PAIR_CHECK — сохранённый ключ действует и принадлежит текущему аккаунту дашборда?
  if (msg && msg.type === 'PAIR_CHECK') {
    (async () => {
      const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
      if (!dashboardUrl || !apiKey || dashboardUrl.replace(/\/$/, '') !== String(msg.origin || '').replace(/\/$/, '')) {
        sendResponse({ paired: false });
        return;
      }
      try {
        const resp = await fetch(`${dashboardUrl}/api/extension/whoami`, { headers: { Authorization: `Bearer ${apiKey}` } });
        if (!resp.ok) { sendResponse({ paired: false }); return; }
        const { email } = await resp.json();
        sendResponse({ paired: !msg.email || email === msg.email });
      } catch (e) {
        sendResponse({ paired: false, error: 'network' }); // нет связи — ключ не трогаем
      }
    })();
    return true;
  }

  // PAIR — запомнить адрес и ключ, присланные со страницы дашборда. Принимаем
  // только если адрес совпадает с адресом вкладки-отправителя: чужая страница
  // не сможет подменить, куда расширение отправляет данные.
  if (msg && msg.type === 'PAIR') {
    let tabOrigin = '';
    try { tabOrigin = new URL(sender.tab && sender.tab.url || '').origin; } catch (e) { /* нет вкладки */ }
    const url = String(msg.dashboardUrl || '').replace(/\/$/, '');
    if (!sender.tab || !url || !msg.apiKey || tabOrigin !== url) {
      sendResponse({ ok: false, error: 'origin-mismatch' });
      return;
    }
    chrome.storage.local.set({ dashboardUrl: url, apiKey: String(msg.apiKey) }).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg && msg.type === 'DASHBOARD_SYNC_FB') {
    syncFromDashboard().then(sendResponse);
    return true;
  }

  // Запрос к дашборду от имени content script: со страницы CarMax/AutoCheck
  // Chrome не пускает fetch на localhost (Local Network Access), а воркеру можно.
  // Разрешаем только адрес дашборда, сохранённый в настройках расширения.
  if (msg && msg.type === 'DASHBOARD_FETCH') {
    (async () => {
      try {
        const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
        if (!dashboardUrl || !apiKey || !String(msg.path || '').startsWith('/api/')) {
          sendResponse({ ok: false, status: 0, error: 'not-configured' });
          return;
        }
        const resp = await fetch(`${dashboardUrl.replace(/\/$/, '')}${msg.path}`, {
          method: msg.method || 'GET',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: msg.body === undefined ? undefined : JSON.stringify(msg.body),
        });
        const json = await resp.json().catch(() => null);
        sendResponse({ ok: resp.ok, status: resp.status, json });
      } catch (e) {
        sendResponse({ ok: false, status: 0, error: String(e) });
      }
    })();
    return true;
  }

  if (msg && msg.type === 'AUTOCHECK_DONE' && sender.tab) {
    closeAutoCheckTab(sender.tab.id);
  }
});
