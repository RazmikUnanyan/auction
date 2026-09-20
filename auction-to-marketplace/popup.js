const statusEl = document.getElementById('status');
const carListEl = document.getElementById('carList');

let cars = [];
let selectedId = null;

function setStatus(text) {
  statusEl.textContent = text;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function renderCarList() {
  if (!cars.length) {
    carListEl.innerHTML = `<div class="empty">${chrome.i18n.getMessage('emptyCarList')}</div>`;
    return;
  }
  carListEl.innerHTML = '';
  cars.forEach(car => {
    const row = document.createElement('div');
    row.className = 'car-row' + (car.id === selectedId ? ' selected' : '');
    row.innerHTML = `
      <img src="${car.images[0] || ''}" alt="">
      <div class="info">
        <b>${car.year || '?'} ${car.make || ''} ${car.model || ''} ${car.trim || ''}</b><br>
        VIN: ${car.vin || '—'} · ${car.mileage || '?'} mi${car.mmr ? ' · MMR $' + car.mmr : ''}<br>
        ${car.location || ''}
      </div>
    `;
    row.addEventListener('click', () => {
      selectedId = car.id;
      renderCarList();
    });
    carListEl.appendChild(row);
  });
}

// Собирает машины со страницы активной вкладки. silent — при открытии попапа:
// на чужих вкладках (Facebook, дашборд) не показываем ошибки и не стираем
// последний сохранённый список.
async function collectCars({ silent = false } = {}) {
  if (!silent) setStatus(chrome.i18n.getMessage('statusCollectingList'));
  try {
    const tab = await getActiveTab();
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.__auctionScraper ? window.__auctionScraper() : null
    });
    if (!result || !result.cars || !result.cars.length) {
      if (silent) return;
      setStatus(chrome.i18n.getMessage('statusNoCarsFound'));
      cars = [];
      renderCarList();
      return;
    }
    cars = result.cars;
    selectedId = cars[0].id;
    await chrome.storage.local.set({ carList: cars });
    renderCarList();
    setStatus(chrome.i18n.getMessage('statusFoundCars', [String(cars.length)]));
  } catch (e) {
    if (!silent) setStatus(chrome.i18n.getMessage('statusScrapeError', [e.message]));
  }
}

// Следим за списком машин, даже если он поменялся из другого места (сейчас
// пишет только сам этот popup, но так переживаем и его переоткрытие).
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.carList) {
    cars = changes.carList.newValue || [];
    renderCarList();
  }
});

document.getElementById('sendToDashboard').addEventListener('click', async () => {
  if (!selectedId) {
    setStatus(chrome.i18n.getMessage('statusSelectCarFirst'));
    return;
  }
  const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
  if (!dashboardUrl) {
    setStatus(chrome.i18n.getMessage('statusSetDashboardUrlFirst'));
    return;
  }
  if (!apiKey) {
    setStatus(chrome.i18n.getMessage('statusSetApiKeyFirst'));
    return;
  }
  const car = cars.find(c => c.id === selectedId);
  setStatus(chrome.i18n.getMessage('statusSendingToDashboard'));
  try {
    const resp = await fetch(`${dashboardUrl}/api/cars`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify(car)
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const saved = await resp.json();
    car.dashboardId = saved.id;
    await chrome.storage.local.set({ carList: cars });
    setStatus(chrome.i18n.getMessage('statusSentToDashboard'));
  } catch (e) {
    setStatus(chrome.i18n.getMessage('statusSendError', [e.message]));
  }
});

document.getElementById('post').addEventListener('click', async () => {
  if (!selectedId) {
    setStatus(chrome.i18n.getMessage('statusSelectCarFirst'));
    return;
  }
  const carData = cars.find(c => c.id === selectedId);
  await chrome.storage.local.set({ carData });
  setStatus(chrome.i18n.getMessage('statusOpeningMarketplace'));
  chrome.tabs.create({ url: 'https://www.facebook.com/marketplace/create/vehicle' });
  window.close();
});

// Ручная синхронизация Marketplace: просим content scripts открытых вкладок
// (инбокс — fb-inbox.js, "Ваши объявления" — fb-selling.js) отправить данные
// прямо сейчас. Если ни одной такой вкладки нет — открываем обе, скрипты
// синхронизируются сами после загрузки.
document.getElementById('syncInbox').addEventListener('click', async () => {
  const tabs = await chrome.tabs.query({
    url: [
      'https://www.facebook.com/marketplace/inbox*',
      'https://www.facebook.com/messages/*',
      'https://www.facebook.com/marketplace/you/selling*'
    ]
  });
  if (!tabs.length) {
    chrome.tabs.create({ url: 'https://www.facebook.com/marketplace/inbox' });
    chrome.tabs.create({ url: 'https://www.facebook.com/marketplace/you/selling', active: false });
    setStatus(chrome.i18n.getMessage('statusInboxOpened'));
    return;
  }
  setStatus(chrome.i18n.getMessage('statusInboxSyncing'));
  const lines = [];
  for (const tab of tabs) {
    try {
      const r = await chrome.tabs.sendMessage(tab.id, { type: 'FB_SYNC_NOW' });
      if (r && r.ok && r.kind === 'inbox') {
        lines.push(chrome.i18n.getMessage('statusInboxSynced', [String(r.result.matched), String(r.total)]));
      } else if (r && r.ok && r.kind === 'listings') {
        const unmatched = r.result.unmatchedListings || [];
        lines.push(chrome.i18n.getMessage('statusListingsSynced', [String(r.result.priceUpdates), String(r.result.priceUnchanged), String(unmatched.length), String(r.total)])
          + (unmatched.length ? '\n→ ' + unmatched.slice(0, 3).map(t => '«' + t + '»').join(', ') : ''));
      } else if (r && (r.error === 'no-threads' || r.error === 'no-listings')) {
        lines.push(chrome.i18n.getMessage(r.error === 'no-threads' ? 'statusInboxNoThreads' : 'statusListingsNone'));
      } else {
        lines.push(chrome.i18n.getMessage('statusSendError', [(r && r.error) || '?']));
      }
    } catch (e) {
      // Вкладка открыта до установки/обновления расширения — скрипт не подключён.
      lines.push(chrome.i18n.getMessage('statusInboxReload'));
    }
  }
  setStatus(Array.from(new Set(lines)).join('\n'));
});

// Статус подключения к дашборду: подключение происходит само, когда пользователь
// открывает свой дашборд в этом браузере (см. PAIR в background.js).
(async () => {
  const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
  const el = document.getElementById('connection');
  if (dashboardUrl && apiKey) {
    el.className = '';
    el.textContent = chrome.i18n.getMessage('statusConnected');
  } else {
    el.className = 'off';
    el.textContent = chrome.i18n.getMessage('statusNotConnected');
  }
})();

// Восстановить последний собранный список при открытии попапа заново
(async () => {
  const { carList } = await chrome.storage.local.get('carList');
  if (carList && carList.length) {
    cars = carList;
    selectedId = cars[0].id;
  }
  renderCarList();
  // Список собирается сам при открытии попапа; если на вкладке машин нет,
  // остаётся последний сохранённый.
  await collectCars({ silent: true });
})();
