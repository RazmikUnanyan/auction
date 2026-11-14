// Автозаполнение формы "Создать объявление о транспортном средстве" на FB Marketplace.
//
// ВАЖНО (обновлено после того, как Facebook перерисовал разметку формы):
// большинство простых полей (VIN/Model/Mileage/Price/Location/Description)
// теперь вообще НЕ имеют aria-label/aria-labelledby на самом input/textarea —
// подпись живёт только как видимый текст в <span> внутри обёртывающего их
// <label>. Поэтому ищем поле по ТОЧНОМУ тексту этого span'а (см.
// findLabelByText), а не по aria-атрибутам. Комбобоксы (Year/Make/Body
// style/цвета/Transmission/Fuel type/Vehicle condition и т.п.) остались
// <label role="combobox">, но текст подписи у них тоже не всегда в
// aria-label самого элемента — матчим по всему textContent лейбла.
//
// НИКОГДА не хардкодим DOM id вида "_r_1p_" — Facebook генерирует их заново
// при каждой загрузке страницы (React useId). Все поля ищем только по
// видимому тексту подписи/структуре DOM.
//
// Форма пошаговая: Make/Model/Mileage/Price/Description и т.д. рендерятся
// в DOM только ПОСЛЕ того, как выбраны Vehicle Type и Year. Поэтому вместо
// одного фиксированного sleep используем поллинг (ждём появления поля).
//
// FIELD_LABELS и словари сопоставления значений (BODY_STYLE_MAP и т.п.)
// вынесены в fb-field-mappings.js, который подключается перед этим файлом
// (см. manifest.json) и делится с ним общим global scope.

function sleep(ms) {
  return new Promise(res => setTimeout(res, ms));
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

function normalizeLabelText(s) {
  return (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// Находит <label>, внутри которого есть <span> с точным текстом подписи
// (например "VIN", "Model", "Mileage") — так теперь размечены простые поля
// формы. startsWith допускает варианты вроде "VIN (optional)"/"Model *".
function findLabelByText(labelText) {
  const target = normalizeLabelText(labelText);
  const spans = Array.from(document.querySelectorAll('label span'));
  const span = spans.find(s => {
    const text = normalizeLabelText(s.textContent);
    return text === target || text.startsWith(target);
  });
  return span ? span.closest('label') : null;
}

async function waitForLabelByText(labelText, timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const label = findLabelByText(labelText);
    if (label) return label;
    await sleep(200);
  }
  return null;
}

// Тип A/C по терминологии задачи — обычный <input>/<textarea>, обёрнутый в
// <label><span>Текст подписи</span>...<input/textarea></label>.
// Возвращает true при успехе, false если поле искали, но не нашли, и null
// если заполнять было нечего (нет значения — это не ошибка).
async function fillTextField(labelText, value) {
  if (value === undefined || value === null || value === '') return null;
  const label = await waitForLabelByText(labelText);
  if (!label) {
    console.warn('[auction-fill] поле не найдено (timeout):', labelText);
    return false;
  }
  const field = label.querySelector('input, textarea, [contenteditable="true"]');
  if (!field) {
    console.warn('[auction-fill] внутри лейбла не нашли input/textarea:', labelText);
    return false;
  }
  field.focus();
  if (field.getAttribute('contenteditable') === 'true') {
    field.textContent = String(value);
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  } else {
    setNativeValue(field, String(value));
  }
  await sleep(150);
  return true;
}

// Ищет среди опций дропдауна наиболее подходящую под value. Формулировки на
// CarMax/ADESA/Manheim не всегда дословно совпадают с опциями FB (например "4dr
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

// Ищет <label role="combobox"> (или любой [role="combobox"]), чей общий
// textContent содержит текст подписи — у комбобоксов подпись не всегда
// вынесена в отдельный span с ровно этим текстом (внутри часто ещё лежит
// текущее выбранное значение/плейсхолдер), поэтому тут — includes, а не
// точное совпадение, как в findLabelByText для простых полей.
function findComboboxByText(labelText) {
  const target = normalizeLabelText(labelText);
  const combos = Array.from(document.querySelectorAll('label[role="combobox"], [role="combobox"]'));
  return combos.find(c => normalizeLabelText(c.textContent).includes(target)) || null;
}

async function waitForComboboxByText(labelText, timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const combo = findComboboxByText(labelText);
    if (combo) return combo;
    await sleep(200);
  }
  return null;
}

// Тип B — кастомный combobox (<label role="combobox">, не <select>!). Клик
// по нему открывает выпадающий список role="listbox" с role="option" внутри,
// где fuzzy-матчим нужное значение и кликаем по найденной опции. Клик через
// .click() — обычный DOM-клик, срабатывает и на React-обработчиках.
async function fillComboField(labelText, value) {
  if (!value) return null;
  const combo = await waitForComboboxByText(labelText);
  if (!combo) {
    console.warn('[auction-fill] combobox не найден (timeout):', labelText);
    return false;
  }
  combo.click();
  await sleep(300);

  // Если внутри есть настоящий input (некоторые комбобоксы дают печатать) —
  // печатаем значение, чтобы отфильтровать список.
  const innerInput = combo.tagName === 'INPUT' ? combo : combo.querySelector('input');
  if (innerInput) {
    setNativeValue(innerInput, String(value));
    await sleep(400);
  }

  // Ждём появления опций (Facebook рендерит их асинхронно).
  let options = [];
  const optStart = Date.now();
  while (Date.now() - optStart < 3000) {
    options = Array.from(document.querySelectorAll('[role="option"], li[role="menuitem"]'));
    if (options.length) break;
    await sleep(150);
  }

  const match = findBestOption(options, value);
  if (!match) {
    console.warn('[auction-fill] вариант не найден в выпадающем списке:', labelText, value, 'доступные варианты:', options.map(o => o.textContent.trim()));
    // Закрываем список кликом мимо, чтобы он не перекрывал следующие поля.
    document.body.click();
    await sleep(150);
    return false;
  }
  match.click();
  await sleep(300);
  return true;
}

// ---- Ниже — механика ТОЛЬКО для чекбокса "clean title". У него, в отличие
// от остальных полей, судя по всему, разметка не поменялась (обычный
// input[type=checkbox]/[role=checkbox] с доступным aria-label/aria-labelledby),
// поэтому оставляем старый, более широкий substring-поиск по нескольким
// словам-вариантам, а не переводим его на findLabelByText/findComboboxByText.

function resolveLabelledByText(el) {
  const ids = el.getAttribute('aria-labelledby');
  if (!ids) return '';
  return ids.split(/\s+/).map(id => {
    const labelEl = document.getElementById(id);
    return labelEl ? labelEl.textContent : '';
  }).join(' ');
}

function findCheckboxByWords(labelWords) {
  const candidates = Array.from(document.querySelectorAll('input[type="checkbox"], [role="checkbox"]'));
  for (const el of candidates) {
    const aria = (el.getAttribute('aria-label') || '').toLowerCase();
    const labelledBy = resolveLabelledByText(el).toLowerCase();
    const haystack = `${aria} ${labelledBy}`;
    if (labelWords.some(w => haystack.includes(w))) {
      return el;
    }
  }
  return null;
}

async function waitForCheckboxByWords(labelWords, timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = findCheckboxByWords(labelWords);
    if (el) return el;
    await sleep(200);
  }
  return null;
}

// Чекбокс ("This vehicle has a clean title" и т.п.). shouldCheck решается
// заранее вызывающим кодом (см. isCleanTitle в fb-field-mappings.js) — здесь
// только механика клика. Если shouldCheck === false, сознательно ничего не
// делаем и оставляем дефолт FB (снято) — это лучше, чем случайно снять
// галочку, которую пользователь мог уже поставить руками.
async function setCheckboxField(labelWords, shouldCheck) {
  if (!shouldCheck) return null;
  const el = await waitForCheckboxByWords(labelWords);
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

// Фото с CDN без CORS (EDGE Pipeline) качает воркер расширения, см.
// FETCH_IMAGE_DATA_URL в background.js.
function needsBackgroundFetch(url) {
  try {
    return /(^|\.)autolookout\.net$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function fetchViaBackground(url) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: 'FETCH_IMAGE_DATA_URL', url }, (response) => {
      if (response && response.ok) resolve(response.dataUrl);
      else reject(new Error((response && response.error) || 'background fetch failed'));
    });
  });
}

async function urlToFile(url, index) {
  try {
    if (needsBackgroundFetch(url)) url = await fetchViaBackground(url);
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
  // подгружаются Make/Model и всё остальное. Year/Make остались
  // комбобоксами, а Model на текущей разметке FB — уже обычный текстовый
  // input (Type A), не combobox.
  await safeFill('vehicleType', () => fillComboField(FIELD_LABELS.vehicleType, 'Car/Truck'));
  await safeFill('year', () => fillComboField(FIELD_LABELS.year, carData.year));
  await safeFill('make', () => fillComboField(FIELD_LABELS.make, carData.make));
  await safeFill('model', () => fillTextField(FIELD_LABELS.model, carData.model));

  await safeFill('mileage', () => fillTextField(FIELD_LABELS.mileage, carData.mileage));
  await safeFill('price', () => fillTextField(FIELD_LABELS.price, carData.price));
  // normalizeBodyStyle/normalizeTransmission сводят "сырую" формулировку с
  // аукциона (например "Sport Utility (4 doors)") к короткому слову, которое
  // реально есть среди опций FB ("SUV") — без этого findBestOption не находит
  // пересечения слов и поле остаётся незаполненным (см. BODY_STYLE_MAP выше).
  // Если словарь не распознал значение, пробуем сырое — вдруг сматчится само.
  await safeFill('bodyStyle', () => fillComboField(FIELD_LABELS.bodyStyle, normalizeBodyStyle(carData.body) || carData.body));
  await safeFill('exteriorColor', () => fillComboField(FIELD_LABELS.exteriorColor, carData.exteriorColor));
  await safeFill('interiorColor', () => fillComboField(FIELD_LABELS.interiorColor, carData.interiorColor));
  await safeFill('transmission', () => fillComboField(FIELD_LABELS.transmission, normalizeTransmission(carData.transmission) || carData.transmission));
  await safeFill('fuelType', () => fillComboField(FIELD_LABELS.fuelType, normalizeFuelType(carData.fuelType) || carData.fuelType));
  await safeFill('vehicleCondition', () => fillComboField(FIELD_LABELS.vehicleCondition, carData.condition));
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
      // apiKey — не из URL (утекал бы в логи/историю facebook.com), а прямо
      // из хранилища расширения (доступно content script'у напрямую, как и
      // dashboardUrl в content-scripts/autocheck.js).
      const { apiKey } = await chrome.storage.local.get('apiKey');
      const resp = await fetch(`${apiBase}/api/cars/${carId}`, {
        headers: apiKey ? { 'Authorization': `Bearer ${apiKey}` } : {},
      });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const carData = await resp.json();

      // Дашборд может передать, какие именно фото пользователь отметил в
      // модалке "Отправить в Facebook" (?images=0,2,5) — индексы в исходном
      // carData.images. Без параметра шлём все фото машины, как раньше.
      const imagesParam = params.get('images');
      if (imagesParam && Array.isArray(carData.images)) {
        const indices = imagesParam.split(',').map((s) => parseInt(s, 10)).filter((n) => !Number.isNaN(n));
        if (indices.length) {
          carData.images = indices.map((i) => carData.images[i]).filter(Boolean);
        }
      }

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

// Связь машины с объявлением: если форма открыта из дашборда
// (?fillFromApp=<id>), ловим нажатие кнопки Publish и сообщаем background.js.
// Сам факт публикации тот подтверждает уходом вкладки со страницы создания
// объявления (Facebook после публикации переходит на объявление или на "Ваши
// объявления") и тогда помечает машину в дашборде как Listed с ID объявления
// (см. watchPublishedTab в background.js). Просто клик без ухода со страницы
// (например, Facebook не пропустил форму) ничего не меняет.
const PUBLISH_LABEL = /^(publish|publicar|опубликовать)$/i;
const publishCarId = new URLSearchParams(window.location.search).get('fillFromApp');
if (publishCarId) {
  document.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[role="button"], button') : null;
    if (!btn) return;
    const label = (btn.getAttribute('aria-label') || btn.textContent || '').trim();
    if (!PUBLISH_LABEL.test(label)) return;
    chrome.runtime.sendMessage({ type: 'FB_PUBLISH_CLICKED', carId: publishCarId }, () => void chrome.runtime.lastError);
  }, true);
}

const observer = new MutationObserver(() => {
  // [role="combobox"] всё ещё надёжный маркер того, что форма отрендерилась
  // (Vehicle Type/Year остались комбобоксами), даже несмотря на то, что
  // простые поля вроде Model/VIN больше не имеют aria-label.
  const hasForm = document.querySelector('[role="combobox"], input[aria-label]');
  if (hasForm) {
    observer.disconnect();
    fillForm();
  }
});
observer.observe(document.body, { childList: true, subtree: true });
