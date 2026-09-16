const statusEl = document.getElementById('status');
const carListEl = document.getElementById('carList');
const photoPickerEl = document.getElementById('photoPicker');

let cars = [];
let selectedId = null;
let selectedPhotoIndices = new Set();

function setStatus(text) {
  statusEl.textContent = text;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function renderPhotoPicker() {
  const car = cars.find(c => c.id === selectedId);
  if (!car || !car.images || !car.images.length) {
    photoPickerEl.innerHTML = '';
    return;
  }
  photoPickerEl.innerHTML = `<div id="photoPickerLabel">${chrome.i18n.getMessage('photoPickerLabel')}</div>`;
  const grid = document.createElement('div');
  grid.style.display = 'contents';
  car.images.forEach((src, i) => {
    const cell = document.createElement('div');
    cell.className = 'photo-pick' + (selectedPhotoIndices.has(i) ? ' checked' : '');
    cell.innerHTML = `<img src="${src}" alt=""><div class="check-badge">✓</div>`;
    cell.addEventListener('click', () => {
      if (selectedPhotoIndices.has(i)) selectedPhotoIndices.delete(i);
      else selectedPhotoIndices.add(i);
      renderPhotoPicker();
    });
    photoPickerEl.appendChild(cell);
  });
}

function renderCarList() {
  if (!cars.length) {
    carListEl.innerHTML = `<div style="font-size:12px;color:#777;">${chrome.i18n.getMessage('emptyCarList')}</div>`;
    photoPickerEl.innerHTML = '';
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
      if (selectedId !== car.id) {
        selectedId = car.id;
        // По умолчанию отмечаем первые 3 фото новой выбранной машины.
        selectedPhotoIndices = new Set(car.images.slice(0, 3).map((_, i) => i));
      }
      renderCarList();
      renderPhotoPicker();
    });
    carListEl.appendChild(row);
  });
  renderPhotoPicker();
}

document.getElementById('grab').addEventListener('click', async () => {
  setStatus(chrome.i18n.getMessage('statusCollectingList'));
  const tab = await getActiveTab();
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.__auctionScraper ? window.__auctionScraper() : null
    });
    if (!result || !result.cars || !result.cars.length) {
      setStatus(chrome.i18n.getMessage('statusNoCarsFound'));
      cars = [];
      renderCarList();
      return;
    }
    cars = result.cars;
    selectedId = cars[0].id;
    selectedPhotoIndices = new Set(cars[0].images.slice(0, 3).map((_, i) => i));
    await chrome.storage.local.set({ carList: cars });
    renderCarList();
    setStatus(chrome.i18n.getMessage('statusFoundCars', [String(cars.length)]));
  } catch (e) {
    setStatus(chrome.i18n.getMessage('statusScrapeError', [e.message]));
  }
});

document.getElementById('openSettings').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

document.getElementById('process').addEventListener('click', async () => {
  if (!selectedId) {
    setStatus(chrome.i18n.getMessage('statusSelectCarFirst'));
    return;
  }
  if (!selectedPhotoIndices.size) {
    setStatus(chrome.i18n.getMessage('statusSelectPhotoFirst'));
    return;
  }
  const { geminiApiKey, watermarkText, replaceBackground } = await chrome.storage.local.get([
    'geminiApiKey', 'watermarkText', 'replaceBackground'
  ]);
  if (!geminiApiKey) {
    setStatus(chrome.i18n.getMessage('statusSetApiKeyFirst'));
    return;
  }

  await chrome.runtime.sendMessage({
    type: 'PROCESS_CAR',
    carId: selectedId,
    apiKey: geminiApiKey,
    watermarkText,
    replaceBackground,
    selectedIndices: Array.from(selectedPhotoIndices)
  });
  setStatus(chrome.i18n.getMessage('statusProcessingStarted'));
});

// Следим за прогрессом обработки, даже если попап открыли уже после старта.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !selectedId) return;

  const progressKey = `progress_${selectedId}`;
  if (changes[progressKey]) {
    const val = changes[progressKey].newValue;
    if (val === 'done') {
      setStatus(chrome.i18n.getMessage('statusProcessingDone'));
    } else if (typeof val === 'string' && val.startsWith('error:')) {
      setStatus(chrome.i18n.getMessage('statusErrorPrefix', [val.slice(6)]));
    } else {
      setStatus(val);
    }
  }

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
  const { dashboardUrl } = await chrome.storage.local.get('dashboardUrl');
  if (!dashboardUrl) {
    setStatus(chrome.i18n.getMessage('statusSetDashboardUrlFirst'));
    return;
  }
  const car = cars.find(c => c.id === selectedId);
  setStatus(chrome.i18n.getMessage('statusSendingToDashboard'));
  try {
    const resp = await fetch(`${dashboardUrl}/api/cars`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

// Восстановить последний собранный список при открытии попапа заново
(async () => {
  const { carList } = await chrome.storage.local.get('carList');
  if (carList && carList.length) {
    cars = carList;
    selectedId = cars[0].id;
    selectedPhotoIndices = new Set(cars[0].images.slice(0, 3).map((_, i) => i));
    renderCarList();

    const { [`progress_${selectedId}`]: progress } = await chrome.storage.local.get(`progress_${selectedId}`);
    if (progress && progress !== 'done') {
      setStatus(progress);
    } else if (progress === 'done') {
      setStatus(chrome.i18n.getMessage('statusProcessingDoneRestore'));
    }
  } else {
    renderCarList();
  }
})();
