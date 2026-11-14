// EDGE Pipeline (www.edgepipeline.com) — карточка одной машины вида
// https://www.edgepipeline.com/components/vehicle/detail/<auction>/<stock>.
// EDGE — общая площадка для многих независимых аукционов (166 Auto Auction и
// т.п.); название и город аукциона берём со страницы.
//
// Блок с данными рендерит Vue уже после загрузки страницы, поэтому кнопку
// сохранения показывает save-to-dashboard-button.js по MutationObserver.
// Атрибуты вида data-v-3d0530ea генерируются сборкой и меняются — их не
// используем, только обычные классы (.overview, .cell.vin, .section.details)
// и текстовые метки полей ("Trim", "Color", ...).
console.log('[auction-to-marketplace] edgepipeline.js loaded, v1.0.0');

function textOf(sel, root = document) {
  const el = root.querySelector(sel);
  return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
}

// "--", "N/A" и пустые значения на EDGE означают "нет данных".
function clean(value) {
  const v = String(value || '').trim();
  return /^(--|n\/a|none)?$/i.test(v) ? '' : v;
}

// Значение ячейки в шапке карточки: <div class="cell vin"><label>VIN:</label> <span>…</span></div>.
function cellValue(name) {
  const cell = document.querySelector(`#vdp .overview .cell.${name}`);
  if (!cell) return '';
  const spans = Array.from(cell.querySelectorAll('span')).filter(s => !s.classList.contains('print-only'));
  const span = spans[spans.length - 1];
  return clean(span ? span.textContent.replace(/\s+/g, ' ') : '');
}

// Поля разделов "Vehicle Details", "Auction", "Declarations":
// <div class="field"><label>Trim</label> <span>Reserve</span></div>.
function readFields() {
  const fields = {};
  document.querySelectorAll('#vdp .sections .field').forEach(field => {
    const label = textOf('label', field);
    const value = clean(textOf('span', field));
    if (label && value && !(label in fields)) fields[label] = value;
  });
  return fields;
}

// "2018 Lincoln MKX Reserve FWD 4D SUV 3.7 6cyl. Gasoline": год и марка —
// первые слова, модель — всё между маркой и комплектацией (если комплектация
// известна), иначе одно слово после марки.
function parseTitle(title, trim) {
  const m = (title || '').match(/^(\d{4})\s+(\S+)\s+(.+)$/);
  if (!m) return { year: '', make: '', model: '' };
  const [, year, make, rest] = m;
  let model = rest.split(/\s+/)[0];
  if (trim) {
    const idx = rest.toLowerCase().indexOf(' ' + trim.toLowerCase());
    if (idx > 0) model = rest.slice(0, idx).trim();
  }
  return { year, make, model };
}

// Фото на CDN autolookout.net; размер зашит в предпоследний сегмент пути
// как base64 строки ";resolution:WxH;". Берём кадры из миниатюр галереи
// (там все фото, в основной ленте — только загруженные) и подменяем размер
// на 1600x1200.
function readImages() {
  const big = btoa(';resolution:1600x1200;');
  const urls = Array.from(document.querySelectorAll('#vdp .gallery img'))
    .map(img => img.src)
    .filter(src => /autolookout\.net\//.test(src))
    .map(src => src.replace(/\/([A-Za-z0-9+=]+)\/([^/]+)$/, (whole, token, name) => {
      try {
        return /^;resolution:/.test(atob(token)) ? `/${big}/${name}` : whole;
      } catch {
        return whole;
      }
    }));
  return Array.from(new Set(urls)).slice(0, 40);
}

// Run "1-0014" → "1/14" (дорожка/номер), как Lane/Run у других аукционов
// (см. parseLine в car-dashboard/lib/car-line.ts).
function laneRun(run) {
  const m = (run || '').match(/^(\d{1,3})\s*-\s*(\d+)$/);
  return m ? `${Number(m[1])}/${Number(m[2])}` : '';
}

function scrapeDetail() {
  const title = textOf('#vdp h1.description');
  if (!title) return null;

  const fields = readFields();
  const trim = fields['Trim'] || '';
  const { year, make, model } = parseTitle(title, trim);

  const vin = (cellValue('vin') || fields['VIN'] || '').replace(/\s+/g, '').toUpperCase();
  const mileage = (cellValue('odometer').match(/[\d,]+/) || [''])[0].replace(/,/g, '');
  const mmr = cellValue('mmr').replace(/[^\d]/g, '');

  const displacement = fields['Displacement'] || '';
  const cylinders = fields['Cylinders'] || '';
  const engine = [displacement && `${displacement}L`, cylinders && `${cylinders} Cyl`].filter(Boolean).join(' ');

  const auction = textOf('#auction_header .company') || fields['Auction'] || '';
  const city = textOf('#auction_header h4') || fields['Location'] || '';
  const location = [laneRun(cellValue('run-number') || fields['Run Number']), [auction, city].filter(Boolean).join(', ')]
    .filter(Boolean).join(' • ');

  // Повреждения и важные отметки — в damage (для ИИ-анализа): пункты
  // Condition Report, объявления аукциона, статус титула, рама, на ходу ли.
  const damage = [];
  document.querySelectorAll('#vdp .section.condition-report li, #vdp .section.condition-report .field').forEach(el => {
    const text = el.textContent.replace(/\s+/g, ' ').trim();
    if (text) damage.push(text);
  });
  const announcements = cellValue('announcements');
  if (announcements) damage.push(`Announcements: ${announcements}`);
  const lights = cellValue('lights');
  if (lights && !/^pending$/i.test(lights)) damage.push(`Lights: ${lights}`);
  for (const key of ['Title Status', 'Frame', 'Drivable']) {
    if (fields[key]) damage.push(`${key}: ${fields[key]}`);
  }

  const features = Array.from(document.querySelectorAll('#vdp .section.options li'))
    .map(li => li.textContent.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 30);
  const description = features.length ? 'Features: ' + features.slice(0, 12).join(', ') : '';

  const interior = (fields['Interior Color / Material'] || '').split('/')[0].trim();

  return {
    id: vin || title,
    title,
    year, make, model, trim,
    vin, location,
    mileage,
    transmission: fields['Transmission'] || '',
    drivetrain: fields['Drive Train'] || '',
    engine,
    fuelType: fields['Fuel Type'] || '',
    body: fields['Body Style'] || '',
    exteriorColor: fields['Color'] || '',
    interiorColor: interior,
    price: '',
    mmr,
    damage: Array.from(new Set(damage)),
    features,
    description,
    // AutoCheck на EDGE открывается модалкой внутри сайта, а не отдельной
    // ссылкой — забрать отчёт автоматически пока нельзя.
    autocheckUrl: '',
    notes: '',
    images: readImages(),
    pageUrl: window.location.href,
    sourceUrl: window.location.href,
    source: 'edgepipeline'
  };
}

function scrape() {
  const detail = scrapeDetail();
  if (detail) return { type: 'single', cars: [detail] };
  return { type: 'list', cars: [] };
}

window.__auctionScraper = scrape;
window.__auctionHasSingleCar = () => !!document.querySelector('#vdp h1.description');
