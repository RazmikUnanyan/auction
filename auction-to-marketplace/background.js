chrome.runtime.onInstalled.addListener(() => {
  console.log('Auction Flip: установлено');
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
    reportSyncPart(entry.kind, { timedOut: true });
  }
}

// ---------- Состояние синхронизации, запущенной из дашборда ----------
// Раньше это состояние (pendingSync/results) жило только в памяти service
// worker'а, а дашборд ждал единственный ответ на chrome.runtime.sendMessage
// до 2 минут через один открытый канал ("keep-alive" был просто периодическим
// вызовом chrome.runtime.getPlatformInfo()). Chrome MV3 может убить воркер
// после ~30 с простоя даже несмотря на такой keep-alive; если это происходит
// посреди синхронизации — вся память стирается, открытый канал дашборда
// никогда не получает ответ, и кнопка "зависает" молча (см. FbSyncButton.tsx).
//
// Поэтому состояние теперь в chrome.storage.session — переживает перезапуск
// воркера (сбрасывается только при закрытии браузера), и дашборд не ждёт
// один долгий ответ, а короткими сообщениями опрашивает статус (см.
// DASHBOARD_SYNC_FB_STATUS ниже и CAR_DASHBOARD_SYNC_FB_STATUS в
// content-scripts/dashboard-bridge.js) — каждый такой запрос сам будит
// воркер при необходимости и завершается мгновенно, так что пережить
// перезапуск воркера между опросами не проблема.
const FB_SYNC_STATE_KEY = 'fbSyncState';
const FB_SYNC_MAX_WAIT_MS = 120000;

async function getSyncState() {
  const stored = await chrome.storage.session.get(FB_SYNC_STATE_KEY);
  return stored[FB_SYNC_STATE_KEY] || null;
}
function setSyncState(state) {
  return chrome.storage.session.set({ [FB_SYNC_STATE_KEY]: state });
}

async function startSyncFromDashboard() {
  const existing = await getSyncState();
  if (existing && existing.active) return; // уже идёт — не запускаем повторно
  console.log('[fb-sync] started from dashboard');
  await setSyncState({ active: true, startedAt: Date.now(), results: {}, final: null });
  const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
  if (!dashboardUrl || !apiKey) {
    await setSyncState({ active: false, startedAt: Date.now(), results: {}, final: { ok: false, error: 'not-configured' } });
    return;
  }
  runAutoSync();
}

// Вызывается из обработчиков SYNC_FB_INBOX/SYNC_FB_LISTINGS (см. ниже) и из
// closeAutoSyncTab (по таймауту) — каждый раз читает свежее состояние из
// storage, а не из памяти воркера, дописывает результат этой части и, когда
// готовы обе, завершает синхронизацию. Если синхронизация не запускалась из
// дашборда (active нет) — просто ничего не делает, это тихий no-op.
async function reportSyncPart(kind, result) {
  const state = await getSyncState();
  if (!state || !state.active) return;
  const results = { ...state.results, [kind]: result };
  if (results.inbox && results.listings) {
    console.log('[fb-sync] finished', results);
    await setSyncState({ ...state, active: false, results, final: { ok: true, inbox: results.inbox, listings: results.listings } });
  } else {
    await setSyncState({ ...state, results });
  }
}

// Опрашивается с дашборда каждые несколько секунд (см. FbSyncButton.tsx).
// ok: null — синхронизация ещё идёт; иначе — окончательный результат.
async function getSyncStatus() {
  const state = await getSyncState();
  if (!state) return { ok: false, error: 'not-started' };
  if (state.final) return state.final;
  if (Date.now() - state.startedAt > FB_SYNC_MAX_WAIT_MS) {
    const final = { ok: false, inbox: state.results.inbox, listings: state.results.listings, error: 'timeout' };
    await setSyncState({ ...state, active: false, final });
    return final;
  }
  return { ok: null };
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
        if (r && !r.ok) reportSyncPart(target.kind, { error: r.error || 'failed' });
      }).catch((err) => {
        reportSyncPart(target.kind, { error: String(err && err.message || err) });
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
    // Ссылка Manheim на отчёт подписана (параметр cs=...) — не трогаем её,
    // машину autocheck.js найдёт по VIN.
    if (u.hostname === 'vehiclehistservice.manheim.com') return url;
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
// ---------- Связь машины с объявлением в момент публикации ----------
// fb-fill.js шлёт FB_PUBLISH_CLICKED, когда пользователь жмёт Publish в форме,
// открытой из дашборда. Запоминаем вкладку (в storage.session — воркер может
// перезапуститься, пока Facebook публикует) и ждём, когда она уйдёт со
// страницы создания объявления: это и есть подтверждение публикации. Если
// новый адрес — само объявление (/marketplace/item/<id>), передаём и его ID.
const PUBLISH_WAIT_MS = 10 * 60 * 1000;
const CREATE_PAGE = /facebook\.com\/marketplace\/create\//;

async function getPendingPublishes() {
  const { pendingPublishes } = await chrome.storage.session.get('pendingPublishes');
  return pendingPublishes || {};
}

async function markCarPublished(carId, listingId) {
  const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
  if (!dashboardUrl || !apiKey) return;
  try {
    const resp = await fetch(`${dashboardUrl}/api/cars/${encodeURIComponent(carId)}/fb-listing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify(listingId ? { listingId } : {})
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    console.log('[fb-publish] машина отмечена опубликованной', carId, listingId || '(без ID)');
  } catch (e) {
    console.warn('[fb-publish] не удалось отметить публикацию:', e.message);
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url) return;
  const pending = await getPendingPublishes();
  const entry = pending[tabId];
  if (!entry) return;
  if (Date.now() - entry.clickedAt > PUBLISH_WAIT_MS) {
    delete pending[tabId];
    await chrome.storage.session.set({ pendingPublishes: pending });
    return;
  }
  if (CREATE_PAGE.test(changeInfo.url)) return;
  delete pending[tabId];
  await chrome.storage.session.set({ pendingPublishes: pending });
  const m = changeInfo.url.match(/facebook\.com\/marketplace\/item\/(\d+)/);
  // Ушли не на Facebook (закрыли форму, набрав другой адрес) — не публикация.
  if (!m && !/^https:\/\/www\.facebook\.com\//.test(changeInfo.url)) return;
  await markCarPublished(entry.carId, m ? m[1] : null);
  // Обычно Facebook уходит на "Ваши объявления", а не на само объявление —
  // тогда ID ищем по названию машины в данных, которые эта вкладка загрузит
  // (FB_LISTING_IDS от content-scripts/fb-listing-ids.js).
  if (!m && entry.title) {
    const { awaitingListingIds = {} } = await chrome.storage.session.get('awaitingListingIds');
    awaitingListingIds[tabId] = { carId: entry.carId, title: entry.title, since: Date.now() };
    await chrome.storage.session.set({ awaitingListingIds });
    await resolveAwaitingListingId(tabId);
  }
});

// ---------- ID объявления по названию, если его не было в адресе ----------
// Пока вкладка публикует или ждёт ID, копим все пары ID → название, которые
// она увидела (в т.ч. ответ Facebook на сам Publish), — в storage.session,
// чтобы пережить перезапуск воркера.
const MAX_TAB_LISTINGS = 300;

const normListingTitle = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Подходит объявление, в названии которого есть все слова "год марка модель"
// машины (как matchCarByTitle в дашборде). Из подходящих — самое новое: ID
// Marketplace растут со временем, а у только что опубликованного он последний.
function pickListingId(listings, carTitle) {
  const words = normListingTitle(carTitle).split(' ').filter(Boolean);
  if (!words.length) return null;
  let best = null;
  for (const l of listings) {
    const have = new Set(normListingTitle(l.title).split(' '));
    if (!words.every(w => have.has(w))) continue;
    if (!best || BigInt(l.id) > BigInt(best)) best = l.id;
  }
  return best;
}

async function resolveAwaitingListingId(tabId) {
  const { awaitingListingIds = {}, tabListingIds = {} } = await chrome.storage.session.get(['awaitingListingIds', 'tabListingIds']);
  const entry = awaitingListingIds[tabId];
  if (!entry) return;
  if (Date.now() - entry.since > PUBLISH_WAIT_MS) {
    delete awaitingListingIds[tabId];
    delete tabListingIds[tabId];
    await chrome.storage.session.set({ awaitingListingIds, tabListingIds });
    return;
  }
  const id = pickListingId(tabListingIds[tabId] || [], entry.title);
  if (!id) return;
  delete awaitingListingIds[tabId];
  delete tabListingIds[tabId];
  await chrome.storage.session.set({ awaitingListingIds, tabListingIds });
  await markCarPublished(entry.carId, id);
}

async function rememberTabListingIds(tabId, listings) {
  const [{ awaitingListingIds = {}, tabListingIds = {} }, pending] = await Promise.all([
    chrome.storage.session.get(['awaitingListingIds', 'tabListingIds']),
    getPendingPublishes()
  ]);
  if (!pending[tabId] && !awaitingListingIds[tabId]) return;
  const known = tabListingIds[tabId] || [];
  const fresh = listings.filter(l => l && /^\d{5,25}$/.test(String(l.id)) && typeof l.title === 'string' && !known.some(k => k.id === l.id))
    .map(l => ({ id: String(l.id), title: l.title.slice(0, 200) }));
  if (!fresh.length) return;
  tabListingIds[tabId] = known.concat(fresh).slice(-MAX_TAB_LISTINGS);
  await chrome.storage.session.set({ tabListingIds });
  await resolveAwaitingListingId(tabId);
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const [pending, { awaitingListingIds = {}, tabListingIds = {} }] = await Promise.all([
    getPendingPublishes(),
    chrome.storage.session.get(['awaitingListingIds', 'tabListingIds'])
  ]);
  if (!pending[tabId] && !awaitingListingIds[tabId] && !tabListingIds[tabId]) return;
  delete pending[tabId];
  delete awaitingListingIds[tabId];
  delete tabListingIds[tabId];
  await chrome.storage.session.set({ pendingPublishes: pending, awaitingListingIds, tabListingIds });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'FB_PUBLISH_CLICKED' && sender.tab && typeof msg.carId === 'string') {
    (async () => {
      const pending = await getPendingPublishes();
      pending[sender.tab.id] = { carId: msg.carId, title: typeof msg.title === 'string' ? msg.title : null, clickedAt: Date.now() };
      await chrome.storage.session.set({ pendingPublishes: pending });
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg && msg.type === 'FB_LISTING_IDS' && sender.tab && Array.isArray(msg.listings)) {
    rememberTabListingIds(sender.tab.id, msg.listings);
    return;
  }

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
        reportSyncPart(msg.type === 'SYNC_FB_LISTINGS' ? 'listings' : 'inbox', result);
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
        reportSyncPart(msg.type === 'SYNC_FB_LISTINGS' ? 'listings' : 'inbox', { error: e.message });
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
        // credentials: 'omit' — проверяем именно ключ, кука дашборда тут только мешает.
        const resp = await fetch(`${dashboardUrl}/api/extension/whoami`, { headers: { Authorization: `Bearer ${apiKey}` }, credentials: 'omit' });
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
    startSyncFromDashboard().then(() => sendResponse({ ok: true, started: true }));
    return true;
  }

  // Опрос статуса запущенной DASHBOARD_SYNC_FB синхронизации — см. комментарий
  // у getSyncState() выше про то, почему дашборд опрашивает, а не ждёт.
  if (msg && msg.type === 'DASHBOARD_SYNC_FB_STATUS') {
    getSyncStatus().then(sendResponse);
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
