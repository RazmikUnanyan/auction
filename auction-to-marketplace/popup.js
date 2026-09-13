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
  photoPickerEl.innerHTML = '<div id="photoPickerLabel">Выбери, какие фото обработать через Gemini (клик по фото):</div>';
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
    carListEl.innerHTML = '<div style="font-size:12px;color:#777;">Список пуст. Нажми "Собрать список".</div>';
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
  setStatus('Собираю список машин со страницы...');
  const tab = await getActiveTab();
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.__auctionScraper ? window.__auctionScraper() : null
    });
    if (!result || !result.cars || !result.cars.length) {
      setStatus('Не нашёл ни одной машины на этой странице. Открой список (watch list / результаты поиска) на CarMax Auctions.');
      cars = [];
      renderCarList();
      return;
    }
    cars = result.cars;
    selectedId = cars[0].id;
    selectedPhotoIndices = new Set(cars[0].images.slice(0, 3).map((_, i) => i));
    await chrome.storage.local.set({ carList: cars });
    renderCarList();
    setStatus(`Нашёл ${cars.length} машин(ы). Выбери нужную и жми "Открыть Marketplace".`);
  } catch (e) {
    setStatus('Ошибка: ' + e.message + '\nЭта страница не поддерживается расширением.');
  }
});

document.getElementById('openSettings').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

document.getElementById('process').addEventListener('click', async () => {
  if (!selectedId) {
    setStatus('Сначала собери список и выбери машину.');
    return;
  }
  if (!selectedPhotoIndices.size) {
    setStatus('Выбери хотя бы одно фото для обработки (клик по превью выше).');
    return;
  }
  const { geminiApiKey, watermarkText, replaceBackground } = await chrome.storage.local.get([
    'geminiApiKey', 'watermarkText', 'replaceBackground'
  ]);
  if (!geminiApiKey) {
    setStatus('Сначала укажи API-ключ Gemini в настройках (⚙ вверху).');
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
  setStatus('Обработка запущена в фоне — можно закрыть попап, работа не прервётся. Открой попап позже, чтобы увидеть прогресс.');
});

// Следим за прогрессом обработки, даже если попап открыли уже после старта.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !selectedId) return;

  const progressKey = `progress_${selectedId}`;
  if (changes[progressKey]) {
    const val = changes[progressKey].newValue;
    if (val === 'done') {
      setStatus('Готово! Описание сгенерировано, фото обработаны. Можно открывать Marketplace.');
    } else if (typeof val === 'string' && val.startsWith('error:')) {
      setStatus('Ошибка: ' + val.slice(6));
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
    setStatus('Сначала собери список и выбери машину.');
    return;
  }
  const { dashboardUrl } = await chrome.storage.local.get('dashboardUrl');
  if (!dashboardUrl) {
    setStatus('Сначала укажи адрес dashboard в настройках (⚙ вверху).');
    return;
  }
  const car = cars.find(c => c.id === selectedId);
  setStatus('Отправляю машину в dashboard...');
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
    setStatus('Готово! Машина сохранена в dashboard.');
  } catch (e) {
    setStatus('Ошибка отправки в dashboard: ' + e.message + '\nПроверь адрес в настройках и что dashboard доступен (не localhost, если сайт CarMax открыт не на этом же компьютере).');
  }
});

document.getElementById('post').addEventListener('click', async () => {
  if (!selectedId) {
    setStatus('Сначала собери список и выбери машину.');
    return;
  }
  const carData = cars.find(c => c.id === selectedId);
  await chrome.storage.local.set({ carData });
  setStatus('Открываю Facebook Marketplace...');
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
      setStatus('Обработка завершена. Можно открывать Marketplace.');
    }
  } else {
    renderCarList();
  }
})();
