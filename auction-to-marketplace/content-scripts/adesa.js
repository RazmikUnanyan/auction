// ADESA (marketplace.adesa.com) — карточка одной машины вида
// https://marketplace.adesa.com/details/<id>.
//
// ВАЖНО: сайт использует styled-components, и его CSS-классы (вида "sc-gLgtkK",
// "grWwWb") генерируются заново при каждой сборке сайта — они РАЗНЫЕ на разных
// страницах/в разные дни. Поэтому здесь принципиально НЕ используем такие
// классы для поиска блоков — только стабильные data-qa атрибуты и текстовые
// метки ("Exterior:", "Seller:" и т.п.), которые не должны меняться от сборки
// к сборке.
console.log('[auction-to-marketplace] adesa.js loaded, v2.0.0');

function textOf(sel, root = document) {
  const el = root.querySelector(sel);
  return el ? el.textContent.trim() : '';
}

// Ищет <div> с точным текстом label (например "Exterior:") и возвращает
// текст следующего элемента-соседа (там обычно и лежит значение).
function valueAfterLabel(label) {
  const labelEl = Array.from(document.querySelectorAll('div')).find(
      d => d.children.length === 0 && d.textContent.trim() === label
  );
  if (!labelEl) return '';
  const sibling = labelEl.nextElementSibling;
  return sibling ? sibling.textContent.trim() : '';
}

function scrapeDetail() {
  const titleEl = document.querySelector('[data-qa="vehicle-title"]');
  if (!titleEl) return null;

  // "vehicle-title" содержит два <div>: "2018 GMC Yukon" и отдельно "SLT" (комплектация).
  // Ищем по позиции детей, а не по классам — это стабильно между сборками сайта.
  const titleParts = Array.from(titleEl.children).map(el => el.textContent.trim());
  const fullTitle = titleParts.join(' ');
  const [yearMakeModel, ...trimParts] = titleParts;
  const trim = trimParts.join(' ');
  const match = (yearMakeModel || '').match(/^(\d{4})\s+(\S+)\s+(.+)$/);
  const year = match ? match[1] : '';
  const make = match ? match[2] : '';
  const model = match ? match[3] : '';

  const vin = textOf('[data-qa="vin-text"]');
  const priceText = textOf('[data-qa="bid-amount"]');
  const price = priceText.replace(/[^\d.]/g, '');

  // Строка вида "FWD\n  1.5L 4 Cyl Auto " / "Gas" / "91,341 mi" — три <span>
  // внутри одного родителя. Находим её не по классу родителя, а по самому
  // span'у с пробегом (у него всегда есть текст вида "123,456 mi").
  let drivetrain = '', engine = '', transmission = '', fuelType = '', mileage = '';
  const mileageSpan = Array.from(document.querySelectorAll('span')).find(
      s => s.children.length === 0 && /\b[\d,]+\s*mi\b/.test(s.textContent)
  );
  if (mileageSpan) {
    mileage = (mileageSpan.textContent.match(/([\d,]+)\s*mi/) || [, ''])[1].replace(/,/g, '');
    const block = mileageSpan.parentElement;
    const spans = Array.from(block.querySelectorAll('span'))
        .map(s => s.textContent.trim())
        .filter(Boolean);
    const specLine = spans[0] || '';
    const dtMatch = specLine.match(/\b(FWD|RWD|AWD|4WD|2WD)\b/);
    drivetrain = dtMatch ? dtMatch[1] : '';
    const engineMatch = specLine.match(/([\d.]+L\s*\d*\s*Cyl)/i);
    engine = engineMatch ? engineMatch[1] : '';
    const transMatch = specLine.match(/\b(Auto|Manual|CVT)\b/i);
    transmission = transMatch ? transMatch[1] : '';
    fuelType = spans.find(s => /^(gas|diesel|hybrid|electric)$/i.test(s)) || '';
  }

  // "Exterior: White" / "Interior: Tan" / "Seller: CARVANA Wholesale" —
  // находим по точному тексту лейбла, значение — соседний элемент.
  const exteriorColor = valueAfterLabel('Exterior:');
  const interiorColor = valueAfterLabel('Interior:');
  const seller = valueAfterLabel('Seller:');

  // Фото — с CDN vexgateway.fastly.carvana.io, путь вида /vex-<ID>/details/feature-*.jpg.
  // На странице может быть блок "похожие объявления" с фото ДРУГИХ машин на том же
  // CDN — поэтому сначала собираем все подходящие картинки, а затем оставляем
  // только те, что относятся к САМОМУ ЧАСТОМУ vex-<ID> (это и есть текущая машина).
  const rawImages = Array.from(document.querySelectorAll('img'))
      .map(img => img.src)
      .filter(src => src && /vexgateway\.fastly\.carvana\.io\/vex-\d+\/details\//i.test(src));

  const vexIdCounts = {};
  rawImages.forEach(src => {
    const m = src.match(/vex-(\d+)\//);
    if (m) vexIdCounts[m[1]] = (vexIdCounts[m[1]] || 0) + 1;
  });
  const mainVexId = Object.entries(vexIdCounts).sort((a, b) => b[1] - a[1])[0]?.[0];

  const images = rawImages
      .filter(src => !mainVexId || src.includes(`/vex-${mainVexId}/`))
      .map(src => src.replace(/([?&]width=)\d+/, '$11200'))
      .filter((v, i, arr) => arr.indexOf(v) === i);

  // Ссылка на отчёт AutoCheck/History.
  const autocheckLink = document.querySelector('a[href*="auto-check" i], a[href*="autocheck" i]')
      || Array.from(document.querySelectorAll('a')).find(a => /history report|autocheck/i.test(a.textContent));
  const autocheckUrl = autocheckLink ? new URL(autocheckLink.getAttribute('href'), window.location.origin).href : '';

  // Заметки покупателя, если на странице есть поле заметки — ищем по
  // placeholder/aria-label, а не по классам (см. комментарий в начале файла).
  const notes = Array.from(document.querySelectorAll('textarea[placeholder*="note" i], textarea[aria-label*="note" i], [data-qa*="note" i]'))
      .map(el => (el.value || el.textContent || '').trim())
      .filter((v, i, arr) => v && arr.indexOf(v) === i)
      .join('\n');

  return {
    id: vin || fullTitle,
    title: fullTitle,
    year, make, model, trim,
    vin,
    price,
    mileage, drivetrain, engine, transmission, fuelType,
    exteriorColor, interiorColor,
    location: seller,
    notes,
    images,
    autocheckUrl,
    pageUrl: window.location.href,
    sourceUrl: window.location.href,
    source: 'adesa'
  };
}

function scrape() {
  const detail = scrapeDetail();
  if (detail) {
    return { type: 'single', cars: [detail] };
  }
  return { type: 'list', cars: [] };
}

window.__auctionScraper = scrape;