// Manheim (home.manheim.com / search.manheim.com) — карточка машины (VDP)
// открывается внутри SPA по хэш-адресу вида #/details/<VIN>/OVE (или
// /Simulcast), без перезагрузки страницы — поэтому кнопку сохранения
// показывает save-to-dashboard-button.js по MutationObserver.
//
// Данные берём из двух мест:
//  1. Скрытый блок [data-test-id="stockwave-info"] — внутри JSON всей
//     карточки (год/марка/модель, пробег, MMR, ставки, цвета, комплектация,
//     площадка, ссылка на Condition Report). Самый полный и точный источник.
//  2. Видимая разметка со стабильными data-testid/data-test-id — запасной
//     вариант для основных полей (если JSON-блока нет), плюс то, чего в JSON
//     нет: повреждения из Condition Report, личные заметки, ссылка на AutoCheck.
// Сгенерированные классы вида "css-1n0r1w2" / "sc-dUYLmH" не используем —
// они меняются от сборки к сборке.
console.log('[auction-to-marketplace] manheim.js loaded, v1.0.0');

function textOf(sel, root = document) {
  const el = root.querySelector(sel);
  return el ? el.textContent.trim() : '';
}

function readListingJson() {
  const el = document.querySelector('[data-test-id="stockwave-info"]');
  if (!el) return {};
  try {
    return JSON.parse(el.textContent);
  } catch {
    return {};
  }
}

function digits(text) {
  return String(text || '').replace(/[^\d]/g, '');
}

function parseTitle(fullTitle) {
  // "2021 Chevrolet Trax LS 1LS" -> year, make, model + trim
  const match = (fullTitle || '').match(/^(\d{4})\s+(\S+)\s+(\S+)\s*(.*)$/);
  if (!match) return { year: '', make: '', model: fullTitle || '', trim: '' };
  const [, year, make, model, trim] = match;
  return { year, make, model, trim };
}

// Lane/Run — есть только у машин, которые идут через живой аукцион
// (Simulcast / in-lane). У OVE / Manheim Express (timed sale) их нет.
// Набор полей в JSON для lane/run пока не видели вживую, поэтому пробуем
// несколько вариантов, а затем — текст "Lane 12 / Run 45" на странице.
function readLaneRun(json) {
  const sale = json.sale || {};
  const lane = sale.laneNumber ?? sale.lane ?? json.laneNumber ?? json.lane;
  const run = sale.runNumber ?? sale.run ?? json.runNumber ?? json.run;
  if (lane != null && run != null && /^\w{1,4}$/.test(String(lane)) && /^\d+$/.test(String(run))) {
    return `${lane}/${run}`;
  }
  const header = document.querySelector('[data-testid="vdp-title-text"]');
  const scope = header ? header.closest('main, section, [class*="vdp"]') || document.body : document.body;
  const m = scope.textContent.match(/\bLane\s*#?\s*([A-Z]{0,3}\d{0,3})\s*[\/,•-]?\s*Run\s*#?\s*(\d+)/i);
  return m && m[1] ? `${m[1].toUpperCase()}/${m[2]}` : '';
}

// Повреждения из Condition Report: "Front Windshield — Severe Damage".
function readDamage(json) {
  const damage = Array.from(document.querySelectorAll('.damage-row-item')).map(row => {
    const part = textOf('.description-column', row);
    // В ячейке состояния несколько пунктов бывают отдельными блоками
    // ("Small Dent" + "Acceptable Paint Repair") — склеиваем через запятую.
    const cell = row.querySelector('.damage-cell-condition') || row;
    const lines = Array.from(cell.querySelectorAll('div'))
      .filter(d => d.children.length === 0)
      .map(d => d.textContent.trim())
      .filter((v, i, arr) => v && arr.indexOf(v) === i);
    const condition = lines.length ? lines.join(', ') : textOf('.condition-column', row);
    return part && condition ? `${part} — ${condition}` : part || condition;
  }).filter(Boolean);
  if (json.frameDamage || json.hasFrameDamage) damage.unshift('Frame damage reported');
  return Array.from(new Set(damage));
}

// Комплектация: сначала опции (installedReason != "Standard"), потом
// стандартное оборудование — по общему названию (generics), без повторов.
function readFeatures(json) {
  const equipment = (json.designatedDescriptionEnrichment || {}).installedEquipment || [];
  const sorted = [...equipment].sort((a, b) => (a.installedReason === 'Standard') - (b.installedReason === 'Standard'));
  const names = [];
  for (const item of sorted) {
    for (const g of item.generics || []) {
      if (g && g.name && !names.includes(g.name)) names.push(g.name);
    }
  }
  return names.slice(0, 30);
}

// Фото: главное фото листинга + кадры галереи Fyuse (снимки и кадры 360°
// в 1080p). Миниатюры (_thumb), превью видео и низкое разрешение пропускаем.
function readImages(json) {
  const main = json.mainImage && json.mainImage.largeUrl;
  const listing = (json.images || []).map(i => i.largeUrl).filter(Boolean);
  const gallery = Array.from(document.querySelectorAll('img[src*="i.fyuse.com"]'))
    .map(img => img.src)
    .filter(src => /\/snaps\/|\/1080p\//.test(src) && !/_thumb\b|\/tags\//.test(src));
  return [main, ...listing, ...gallery].filter((v, i, arr) => v && arr.indexOf(v) === i).slice(0, 40);
}

// Личные заметки ("Private Notes") — то, что пользователь сам написал к машине.
function readNotes() {
  const texts = Array.from(document.querySelectorAll('#add-note-textarea, [data-testid*="note" i]:not(label):not(button)'))
    .map(el => (el.value || el.textContent || '').trim())
    .filter(Boolean);
  return Array.from(new Set(texts)).join('\n');
}

function readAutoCheck() {
  const link = document.querySelector('[data-test-id="autocheck-view-report-link"] a[href]');
  const value = (key) => textOf(`[data-test-id="autocheck-value-${key}"]`);
  const parts = [
    value('accidents') && `${value('accidents')} accident(s)`,
    value('owners') && `${value('owners')} owner(s)`,
    value('score') && `score ${value('score')}`,
  ].filter(Boolean);
  return {
    autocheckUrl: link ? new URL(link.getAttribute('href'), window.location.origin).href : '',
    summary: parts.length ? `AutoCheck: ${parts.join(', ')}` : '',
  };
}

function scrapeDetail() {
  const titleEl = document.querySelector('[data-testid="vdp-title-text"]');
  if (!titleEl) return null;

  const json = readListingJson();
  const fullTitle = (json.designatedDescriptionEnrichment || {}).manheimStandardDescription?.shortDescription
    || titleEl.getAttribute('title') || titleEl.textContent.trim();
  const parsed = parseTitle(fullTitle);
  const year = String(json.year || parsed.year || '');
  const make = json.make || parsed.make;
  const model = (json.models && json.models[0]) || parsed.model;
  const trim = (json.trims && json.trims[0]) || parsed.trim;

  const vinText = textOf('[data-testid="vdp-vin"]').replace(/\s+/g, '');
  const vin = json.vin || (vinText.match(/[A-HJ-NPR-Z0-9]{17}/) || [''])[0];

  const mileage = json.odometer != null ? String(json.odometer) : digits(textOf('[data-testid="card-view-odometer-info"]'));
  const drivetrain = json.driveTrain || textOf('[data-testid="card-view-drive-train"]');
  const engine = [json.engineDisplacement || textOf('[data-testid="card-view-engine-displacement"]'),
    json.engineType || textOf('[data-testid="card-view-engine-type"]')].filter(Boolean).join(' ');
  const transmission = json.transmission || textOf('[data-testid="card-view-engine-transmission"]');
  const notSpecified = (v) => (v && !/^not specified$/i.test(v) ? v : '');
  const exteriorColor = notSpecified(json.exteriorColor);
  const interiorColor = notSpecified(json.interiorColor);
  const body = json.bodyStyle || '';

  // MMR — среднее (Avg MMR, уже с поправками на пробег/состояние).
  const mmrNumber = json.mmrPrice || json.averageMMRValuation || digits(textOf('.mmr-valuation__average-value'));
  const mmr = mmrNumber ? String(Math.round(Number(mmrNumber))) : '';
  // Цена — текущая ставка, как и у ADESA.
  const price = json.bidPrice ? String(json.bidPrice) : digits(textOf('.current-bid__text'));

  const pickup = json.pickupLocation
    || [json.locationCity, json.locationState].filter(Boolean).join(', ')
    || textOf('.find-at-auction__pickup-location');
  const location = [readLaneRun(json), pickup].filter(Boolean).join(' • ');

  const damage = readDamage(json);
  const features = readFeatures(json);
  const autocheck = readAutoCheck();
  const commentsHeader = document.querySelector('.seller-comments__header');
  const sellerComments = (json.comments || (commentsHeader ? textOf('.expandable-text__body', commentsHeader.parentElement) : '')).trim();
  const announcements = (json.announcements || []).filter(a => a && !/green light/i.test(a));

  const descriptionParts = [];
  if (features.length) descriptionParts.push('Features: ' + features.slice(0, 12).join(', '));
  if (damage.length) descriptionParts.push('Noted damage: ' + damage.join('; '));
  if (json.conditionGrade) descriptionParts.push('Condition grade: ' + json.conditionGrade);
  if (announcements.length) descriptionParts.push('Announcements: ' + announcements.join('; '));
  if (sellerComments) descriptionParts.push('Seller comments: ' + sellerComments);
  if (autocheck.summary) descriptionParts.push(autocheck.summary);
  if (json.buyNowPrice) descriptionParts.push('Buy Now: $' + Number(json.buyNowPrice).toLocaleString('en-US'));

  return {
    id: vin || fullTitle,
    title: fullTitle,
    year, make, model, trim,
    vin, location,
    mileage, transmission, drivetrain, engine, body,
    exteriorColor, interiorColor,
    price, mmr,
    damage, features,
    description: descriptionParts.join('\n'),
    autocheckUrl: autocheck.autocheckUrl,
    notes: readNotes(),
    images: readImages(json),
    pageUrl: window.location.href,
    sourceUrl: window.location.href,
    source: 'manheim'
  };
}

function scrape() {
  const detail = scrapeDetail();
  if (detail) return { type: 'single', cars: [detail] };
  return { type: 'list', cars: [] };
}

window.__auctionScraper = scrape;
// Дешёвая проверка для кнопки сохранения (save-to-dashboard-button.js):
// таймер аукциона меняет DOM каждую секунду, полный scrape() на каждое
// изменение огромной страницы был бы слишком дорогим.
window.__auctionHasSingleCar = () => !!document.querySelector('[data-testid="vdp-title-text"]');
