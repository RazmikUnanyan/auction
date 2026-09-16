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
//
// FIELD_LABELS и словари сопоставления значений (BODY_STYLE_MAP и т.п.)
// вынесены в fb-field-mappings.js, который подключается перед этим файлом
// (см. manifest.json) и делится с ним общим global scope.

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

const DEFAULT_FIELD_SELECTOR = 'input, textarea, [role="combobox"], [contenteditable="true"]';

function findFieldByLabel(labelWords, selector = DEFAULT_FIELD_SELECTOR) {
  const candidates = Array.from(document.querySelectorAll(selector));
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
async function waitForField(labelWords, timeoutMs = 6000, selector) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = findFieldByLabel(labelWords, selector);
    if (el) return el;
    await sleep(200);
  }
  return null;
}

// Возвращает true при успехе, false если поле искали, но не нашли/не
// сматчили вариант, и null если заполнять было нечего (нет значения —
// это не ошибка, просто у машины нет этих данных).
async function fillTextField(labelWords, value) {
  if (value === undefined || value === null || value === '') return null;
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

// Ищет среди опций дропдауна наиболее подходящую под value. Формулировки на
// CarMax/ADESA не всегда дословно совпадают с опциями FB (например "4dr
// Sedan" с аукциона vs "Sedan" в списке FB, или наоборот), поэтому вместо
// простого "включает подстроку" считаем очки: точное совпадение >
// совпадение подстрокой в любую сторону > пересечение слов. Возвращает null,
// если лучший вариант слишком слабый, чтобы ему доверять.
function findBestOption(options, value) {
  const target = String(value).trim().toLowerCase();
  if (!target) return null;

  let best = null;
  let bestScore = 0;
  for (const o of options) {
    const text = o.textContent.trim().toLowerCase();
    if (!text) continue;

    let score = 0;
    if (text === target) {
      score = 100;
    } else if (text.includes(target) || target.includes(text)) {
      score = 70;
    } else {
      const targetWords = new Set(target.split(/\W+/).filter(Boolean));
      const textWords = new Set(text.split(/\W+/).filter(Boolean));
      const overlap = [...targetWords].filter(w => textWords.has(w)).length;
      const union = new Set([...targetWords, ...textWords]).size;
      score = union ? Math.round((overlap / union) * 60) : 0;
    }

    if (score > bestScore) {
      bestScore = score;
      best = o;
    }
  }
  // Порог ниже 30 — совпадение слишком шаткое, лучше не трогать поле.
  return bestScore >= 30 ? best : null;
}

// Комбобокс на FB часто реализован как <label role="combobox"> (не <input>!).
// Клик по нему открывает выпадающий список [role="option"], где fuzzy-матчим
// нужное значение и кликаем по найденной опции.
async function fillComboField(labelWords, value) {
  if (!value) return null;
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

  const match = findBestOption(options, value);
  if (match) {
    match.click();
    await sleep(300);
    return true;
  }
  console.warn('[auction-fill] вариант не найден в выпадающем списке:', labelWords, value, 'доступные варианты:', options.map(o => o.textContent.trim()));
  return false;
}

// Чекбокс ("This vehicle has a clean title" и т.п.). shouldCheck решается
// заранее вызывающим кодом (см. isCleanTitle в fb-field-mappings.js) — здесь
// только механика клика. Если shouldCheck === false, сознательно ничего не
// делаем и оставляем дефолт FB (снято) — это лучше, чем случайно снять
// галочку, которую пользователь мог уже поставить руками.
async function setCheckboxField(labelWords, shouldCheck) {
  if (!shouldCheck) return null;
  const el = await waitForField(labelWords, 6000, 'input[type="checkbox"], [role="checkbox"]');
  if (!el) {
    console.warn('[auction-fill] чекбокс не найден (timeout):', labelWords);
    return false;
  }
  const isChecked = el.tagName === 'INPUT' ? el.checked : el.getAttribute('aria-checked') === 'true';
  if (!isChecked) {
    el.click();
    await sleep(150);
  }
  return true;
}

// Донабираем недостающие поля через NHTSA vPIC (бесплатный публичный API,
// декодирует VIN до марки/модели/года/кузова/топлива/КПП). Используем его
// только чтобы ЗАПОЛНИТЬ ПРОБЕЛЫ — данные, уже собранные скрапером/dashboard,
// всегда в приоритете (они точнее для конкретного лота).
async function decodeVin(vin) {
  if (!vin || vin.length !== 17) return null;
  try {
    const resp = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/decodevinvalues/${encodeURIComponent(vin)}?format=json`);
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    const r = data && data.Results && data.Results[0];
    if (!r) return null;
    return {
      year: r.ModelYear || '',
      make: r.Make || '',
      model: r.Model || '',
      trim: r.Trim || r.Series || '',
      body: normalizeBodyStyle(r.BodyClass),
      fuelType: normalizeFuelType(r.FuelTypePrimary),
      transmission: normalizeTransmission(r.TransmissionStyle),
    };
  } catch (e) {
    console.warn('[auction-fill] не удалось декодировать VIN через vPIC:', e);
    return null;
  }
}

// Заполняет в target только те поля source, которых в target ещё нет
// (пустая строка/undefined/null) — то есть только пробелы, не перезаписывая
// уже собранные данные.
function fillGaps(target, source) {
  const merged = { ...target };
  for (const key of Object.keys(source)) {
    if (!merged[key] && source[key]) merged[key] = source[key];
  }
  return merged;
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
  let carData = await loadCarData();
  if (!carData) {
    console.warn('[auction-fill] нет данных о машине — собери их в popup или открой ссылку "Опубликовать в Facebook" из dashboard.');
    return;
  }

  if (carData.vin) {
    const decoded = await decodeVin(carData.vin);
    if (decoded) {
      carData = fillGaps(carData, decoded);
    }
  }

  await sleep(1500);

  // Оборачиваем каждое поле отдельно: падение на одном (неожиданная ошибка,
  // не просто "не нашли поле" — та уже обработана внутри fillTextField/
  // fillComboField/setCheckboxField) не должно останавливать заполнение
  // остальных. failedFields собирает только реальные неудачи — попытку
  // заполнить пустым значением (null) не считаем ошибкой.
  const failedFields = [];
  async function safeFill(label, fn) {
    try {
      const result = await fn();
      if (result === false) failedFields.push(label);
    } catch (e) {
      console.error(`[auction-fill] ошибка при заполнении поля "${label}":`, e);
      failedFields.push(label);
    }
  }

  if (carData.images && carData.images.length) {
    await safeFill('photos', () => attachPhotos(carData.images));
  }

  // Форма пошаговая: сначала Vehicle Type и Year, только после этого
  // подгружаются Make/Model и всё остальное.
  await safeFill('vehicleType', () => fillComboField(FIELD_LABELS.vehicleType, 'Car/Truck'));
  await safeFill('year', () => fillComboField(FIELD_LABELS.year, carData.year));
  await safeFill('make', () => fillComboField(FIELD_LABELS.make, carData.make));
  await safeFill('model', () => fillComboField(FIELD_LABELS.model, carData.model));

  await safeFill('mileage', () => fillTextField(FIELD_LABELS.mileage, carData.mileage));
  await safeFill('price', () => fillTextField(FIELD_LABELS.price, carData.price));
  await safeFill('vin', () => fillTextField(FIELD_LABELS.vin, carData.vin));
  await safeFill('bodyStyle', () => fillComboField(FIELD_LABELS.bodyStyle, carData.body));
  await safeFill('exteriorColor', () => fillComboField(FIELD_LABELS.exteriorColor, carData.exteriorColor));
  await safeFill('interiorColor', () => fillComboField(FIELD_LABELS.interiorColor, carData.interiorColor));
  await safeFill('transmission', () => fillComboField(FIELD_LABELS.transmission, carData.transmission));
  await safeFill('fuelType', () => fillComboField(FIELD_LABELS.fuelType, carData.fuelType));
  await safeFill('condition', () => fillComboField(FIELD_LABELS.condition, carData.condition));
  await safeFill('cleanTitle', () => setCheckboxField(FIELD_LABELS.cleanTitle, isCleanTitle(carData.aiTitleStatus)));
  await safeFill('description', () => fillTextField(FIELD_LABELS.description, carData.description || carData.title));

  if (failedFields.length) {
    console.warn('[auction-fill] не удалось заполнить поля:', failedFields.join(', '));
  }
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
