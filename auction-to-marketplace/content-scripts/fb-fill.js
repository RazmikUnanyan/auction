// Автозаполнение формы "Создать объявление о транспортном средстве" на FB Marketplace.
//
// ВАЖНО: Facebook не всегда ставит aria-label напрямую на поле — часто это
// <label role="combobox" aria-labelledby="ID_ДРУГОГО_ЭЛЕМЕНТА">, где сам текст
// названия поля лежит в отдельном span/id. Поэтому ищем название поля и через
// aria-label/placeholder, и через aria-labelledby.
//
// Также форма пошаговая: Make/Model/Mileage/Price/Description и т.д. рендерятся
// в DOM только ПОСЛЕ того, как выбраны Vehicle Type и Year. Поэтому вместо
// одного фиксированного sleep используем поллинг (ждём появления поля).

const FIELD_LABELS = {
  vehicleType: ['vehicle type'],
  year: ['year'],
  make: ['make'],
  model: ['model'],
  mileage: ['mileage'],
  price: ['price'],
  description: ['description'],
  vin: ['vin'],
  bodyStyle: ['body style'],
  exteriorColor: ['exterior color'],
  transmission: ['transmission'],
  condition: ['vehicle condition', 'condition'],
  fuelType: ['fuel type']
};

function sleep(ms) {
  return new Promise(res => setTimeout(res, ms));
}

function resolveLabelledByText(el) {
  const ids = el.getAttribute('aria-labelledby');
  if (!ids) return '';
  return ids.split(/\s+/).map(id => {
    const labelEl = document.getElementById(id);
    return labelEl ? labelEl.textContent : '';
  }).join(' ');
}

function setNativeValue(element, value) {
  const proto = Object.getPrototypeOf(element);
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor && descriptor.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

function findFieldByLabel(labelWords) {
  const candidates = Array.from(document.querySelectorAll(
    'input, textarea, [role="combobox"], [contenteditable="true"]'
  ));
  for (const el of candidates) {
    const aria = (el.getAttribute('aria-label') || '').toLowerCase();
    const placeholder = (el.getAttribute('placeholder') || '').toLowerCase();
    const labelledBy = resolveLabelledByText(el).toLowerCase();
    const haystack = `${aria} ${placeholder} ${labelledBy}`;
    if (labelWords.some(w => haystack.includes(w))) {
      return el;
    }
  }
  return null;
}

// Ждём появления поля в DOM (форма подгружает новые поля по шагам).
async function waitForField(labelWords, timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = findFieldByLabel(labelWords);
    if (el) return el;
    await sleep(200);
  }
  return null;
}

async function fillTextField(labelWords, value) {
  if (value === undefined || value === null || value === '') return false;
  const el = await waitForField(labelWords);
  if (!el) {
    console.warn('[auction-fill] поле не найдено (timeout):', labelWords);
    return false;
  }
  el.focus();
  if (el.getAttribute('contenteditable') === 'true') {
    el.textContent = String(value);
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
  } else {
    setNativeValue(el, String(value));
  }
  await sleep(150);
  return true;
}

// Комбобокс на FB часто реализован как <label role="combobox"> (не <input>!).
// Клик по нему открывает выпадающий список [role="option"], где ищем текст,
// содержащий нужное значение, и кликаем по нему.
async function fillComboField(labelWords, value) {
  if (!value) return false;
  const el = await waitForField(labelWords);
  if (!el) {
    console.warn('[auction-fill] combobox не найден (timeout):', labelWords);
    return false;
  }
  el.click();
  await sleep(300);

  // Если внутри есть настоящий input (некоторые комбобоксы дают печатать) —
  // печатаем значение, чтобы отфильтровать список.
  const innerInput = el.tagName === 'INPUT' ? el : el.querySelector('input');
  if (innerInput) {
    setNativeValue(innerInput, String(value));
    await sleep(400);
  }

  // Ждём появления опций.
  let options = [];
  const optStart = Date.now();
  while (Date.now() - optStart < 3000) {
    options = Array.from(document.querySelectorAll('[role="option"], li[role="menuitem"]'));
    if (options.length) break;
    await sleep(150);
  }

  const match = options.find(o => o.textContent.trim().toLowerCase().includes(String(value).toLowerCase()));
  if (match) {
    match.click();
    await sleep(300);
    return true;
  }
  console.warn('[auction-fill] вариант не найден в выпадающем списке:', labelWords, value, 'доступные варианты:', options.map(o => o.textContent.trim()));
  return false;
}

async function urlToFile(url, index) {
  try {
    if (url.startsWith('data:')) {
      const resp = await fetch(url); // fetch() умеет читать data: URL напрямую
      const blob = await resp.blob();
      const ext = (blob.type.split('/')[1] || 'jpg').split('+')[0];
      return new File([blob], `car-photo-${index}.${ext}`, { type: blob.type || 'image/jpeg' });
    }
    const resp = await fetch(url);
    const blob = await resp.blob();
    const ext = (blob.type.split('/')[1] || 'jpg').split('+')[0];
    return new File([blob], `car-photo-${index}.${ext}`, { type: blob.type || 'image/jpeg' });
  } catch (e) {
    console.warn('[auction-fill] не удалось скачать фото:', url.slice(0, 60), e);
    return null;
  }
}

async function attachPhotos(imageUrls) {
  const fileInput = document.querySelector('input[type="file"][accept*="image"]');
  if (!fileInput) {
    console.warn('[auction-fill] input[type=file] для фото не найден — вставь фото вручную.');
    return false;
  }

  const files = [];
  for (let i = 0; i < imageUrls.length; i++) {
    const file = await urlToFile(imageUrls[i], i);
    if (file) files.push(file);
  }
  if (files.length === 0) return false;

  const dataTransfer = new DataTransfer();
  files.forEach(f => dataTransfer.items.add(f));

  try {
    fileInput.files = dataTransfer.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
  } catch (e) {
    console.warn('[auction-fill] прямое присвоение files не сработало, пробуем drop-эмуляцию', e);
  }

  const dropZone = document.querySelector('[aria-label*="Add Photos" i], [aria-label*="Add photos" i]') || fileInput.parentElement;
  if (dropZone) {
    const dropEvent = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer });
    dropZone.dispatchEvent(dropEvent);
  }

  return true;
}

async function fillForm() {
  const carData = await loadCarData();
  if (!carData) {
    console.warn('[auction-fill] нет данных о машине — собери их в popup или открой ссылку "Опубликовать в Facebook" из dashboard.');
    return;
  }

  await sleep(1500);

  if (carData.images && carData.images.length) {
    await attachPhotos(carData.images);
  }

  // Форма пошаговая: сначала Vehicle Type и Year, только после этого
  // подгружаются Make/Model и всё остальное.
  await fillComboField(FIELD_LABELS.vehicleType, 'Car/Truck');
  await fillComboField(FIELD_LABELS.year, carData.year);
  await fillComboField(FIELD_LABELS.make, carData.make);
  await fillComboField(FIELD_LABELS.model, carData.model);

  await fillTextField(FIELD_LABELS.mileage, carData.mileage);
  await fillTextField(FIELD_LABELS.price, carData.price);
  await fillTextField(FIELD_LABELS.vin, carData.vin);
  await fillTextField(FIELD_LABELS.description, carData.description || carData.title);

  console.log('[auction-fill] заполнение завершено. Проверь форму перед публикацией!');
}

// Данные о машине берём либо из popup (chrome.storage.local.carData — обычный
// сценарий "Собрать список → Открыть Marketplace"), либо, если вкладка
// открыта по ссылке из dashboard (?fillFromApp=<id>&apiBase=<url>), тянем
// их напрямую из API dashboard.
async function loadCarData() {
  const params = new URLSearchParams(window.location.search);
  const carId = params.get('fillFromApp');
  const apiBase = params.get('apiBase');

  if (carId && apiBase) {
    try {
      const resp = await fetch(`${apiBase}/api/cars/${carId}`);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const carData = await resp.json();
      console.log('[auction-fill] данные машины получены из dashboard:', carData);
      return carData;
    } catch (e) {
      console.error('[auction-fill] не удалось получить машину из dashboard:', e);
      return null;
    }
  }

  const { carData } = await chrome.storage.local.get('carData');
  return carData || null;
}

const observer = new MutationObserver(() => {
  const hasForm = document.querySelector('input[aria-label], [role="combobox"]');
  if (hasForm) {
    observer.disconnect();
    fillForm();
  }
});
observer.observe(document.body, { childList: true, subtree: true });
