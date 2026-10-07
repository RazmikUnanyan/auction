// CarMax Auctions (carmaxauctions.com) — эта страница показывает СПИСОК машин
// (watch list / результаты поиска), а не карточку одной машины. Поэтому
// scrape() возвращает { type: 'list', cars: [...] }, и пользователь потом
// выбирает нужную машину в popup перед отправкой в Marketplace.
//
// Если позже понадобится отдельная страница одной машины (VDP) — там,
// вероятно, будет больше фото и полное описание; для неё стоит дописать
// отдельную ветку scrapeSingle(), когда пришлёшь пример такой страницы.
console.log('[auction-to-marketplace] carmax.js loaded, v0.4.0');

function parseTitle(fullTitle) {
  // "2013 Kia Sorento SX" -> year, make, model+trim
  const match = fullTitle.match(/^(\d{4})\s+(\S+)\s+(.+)$/);
  if (!match) return { year: '', make: '', model: fullTitle, trim: '' };
  const [, year, make, rest] = match;
  const restWords = rest.trim().split(/\s+/);
  return {
    year,
    make,
    model: restWords[0] || '',
    trim: restWords.slice(1).join(' ')
  };
}

// Все заметки ("Add a note") внутри root — текстовые поля и уже сохранённые
// заметки с aria-label "note". Пустые и повторяющиеся отбрасываем, остальные
// склеиваем построчно — на дашборде они показываются как один текст.
function collectNotes(root) {
  const texts = Array.from(root.querySelectorAll('textarea, [aria-label*="note" i]:not(button)'))
    .map(el => (el.value || el.textContent || '').trim())
    .filter(Boolean);
  return Array.from(new Set(texts)).join('\n');
}

function scrapeList() {
  // Каждая карточка машины — блок с id, равным data-vehicle-id (видно в HTML
  // как <div class="MuiGrid2-root ..." id="70240684">), внутри которого
  // лежит вся инфа по машине.
  const vehicleButtons = Array.from(document.querySelectorAll('button[data-vehicle-id]'));
  const seenIds = new Set();
  const cars = [];

  for (const btn of vehicleButtons) {
    const id = btn.getAttribute('data-vehicle-id');
    if (!id || seenIds.has(id)) continue;

    const card = document.getElementById(id);
    if (!card) continue;
    seenIds.add(id);

    const titleLink = card.querySelector('button[data-click-text]');
    const fullTitle = titleLink ? titleLink.textContent.trim() : (btn.getAttribute('data-click-text') || '');
    const { year, make, model, trim } = parseTitle(fullTitle);

    const img = card.querySelector('img[alt]');
    const imageUrl = img ? img.src : '';

    const paragraphs = Array.from(card.querySelectorAll('p'));
    const mileageP = paragraphs.find(p => /\bmi\b/.test(p.textContent));
    const mileage = mileageP ? mileageP.textContent.replace(/[^\d]/g, '') : '';

    const specsP = paragraphs.find(p => p.textContent.includes('•') && !p.textContent.includes('Starts'));
    let drivetrain = '', transmission = '', engine = '';
    if (specsP) {
      const parts = specsP.textContent.split('•').map(s => s.trim());
      [drivetrain, transmission, engine] = parts;
    }

    const vinP = paragraphs.find(p => /\b[A-HJ-NPR-Z0-9]{17}\b/.test(p.textContent));
    const vinMatch = vinP ? vinP.textContent.match(/\b[A-HJ-NPR-Z0-9]{17}\b/) : null;
    const vin = vinMatch ? vinMatch[0] : '';

    const locationP = paragraphs.find(p => /,\s*[A-Z]{2}\s*$/.test(p.textContent.trim()));
    const location = locationP ? locationP.textContent.trim() : '';
    const notes = collectNotes(card);

    cars.push({
      id,
      title: fullTitle,
      year,
      make,
      model,
      trim,
      mileage,
      drivetrain,
      transmission,
      engine,
      vin,
      location,
      notes,
      images: imageUrl ? [imageUrl] : [],
      pageUrl: window.location.href,
      sourceUrl: window.location.href,
      source: 'carmax'
    });
  }

  return { type: 'list', cars };
}

// Детальная карточка машины (VDP modal), которая открывается поверх списка
// при клике на название машины. Тут есть полная галерея фото, повреждения
// и список опций — то, чего нет на странице списка.
function scrapeDetail() {
  const titleEl = document.getElementById('vehicle-header-heading');
  if (!titleEl) return null;

  const fullTitle = titleEl.textContent.trim();
  const { year, make, model, trim } = parseTitle(fullTitle);

  // VIN и локация (например "A/82 • Conroe, TX")
  const runDetails = document.querySelector('[class*="run-details-"]');
  let vin = '', location = '';
  if (runDetails) {
    const parts = Array.from(runDetails.querySelectorAll('p')).map(p => p.textContent.trim());
    // Обычно: ["A/82", "Conroe, TX", "5XYKW4...VIN..."]
    const vinMatch = parts.join(' ').match(/\b[A-HJ-NPR-Z0-9]{17}\b/);
    vin = vinMatch ? vinMatch[0] : '';
    const locPart = parts.find(p => /,\s*[A-Z]{2}\s*$/.test(p));
    const runPart = parts.find(p => /^[A-Z]?\/?\d+/.test(p) && p !== locPart);
    location = [runPart, locPart].filter(Boolean).join(' • ');
  }

  // Характеристики из dl.list-* (Miles / Transmission / Drive Type / Engine / Body / Ext/Int Color)
  const specs = {};
  document.querySelectorAll('dl dd').forEach(dd => {
    const spans = dd.querySelectorAll('span');
    if (spans.length >= 2) {
      const label = spans[0].textContent.trim().toLowerCase();
      const value = spans[1].textContent.trim();
      specs[label] = value;
    }
  });

  const mileage = (specs['miles'] || '').replace(/[^\d]/g, '');
  const transmission = specs['transmission'] || '';
  const drivetrain = specs['drive type'] || '';
  const engine = specs['engine'] || '';
  const body = specs['body'] || '';
  const color = specs['ext/int color'] || '';
  const [exteriorColor, interiorColor] = color.split('/').map(s => s && s.trim());

  // Повреждения
  const damage = Array.from(document.querySelectorAll('#vehicle-assessment .MuiCardContent-root')).map(card => {
    const ps = card.querySelectorAll('p');
    return ps.length >= 2 ? `${ps[0].textContent.trim()} — ${ps[1].textContent.trim()}` : null;
  }).filter(Boolean);

  // Опции/комплектация
  const features = Array.from(document.querySelectorAll('.feature-item-XZyjuv')).map(li => li.textContent.trim());

  // Ссылка на отчёт AutoCheck (например /autocheck/5XYKW4A24DG326754)
  const autocheckLink = document.querySelector('a[href*="/autocheck/"]');
  const autocheckUrl = autocheckLink ? new URL(autocheckLink.getAttribute('href'), window.location.origin).href : '';

  // Заметки ищем внутри модалки VDP, а не по всей странице — под ней лежит
  // список, где у других машин свои заметки.
  const notes = collectNotes(titleEl.closest('[role="dialog"]') || document);

  // MMR — обычно вписан вручную в заметку ("Add a note") вида "MMR 4125".
  let mmr = '';
  const mmrMatch = notes.match(/MMR\s*\$?([\d,]+)/i);
  if (mmrMatch) mmr = mmrMatch[1].replace(/,/g, '');

  // Полная галерея фото — берём превью-миниатюры и меняем размер на побольше.
  const images = Array.from(document.querySelectorAll('.thumb-list-w5nYOy img'))
    .map(img => img.src.replace(/width=\d+&(amp;)?height=\d+/, 'width=1600&height=1200'))
    .filter((v, i, arr) => arr.indexOf(v) === i);

  const descriptionParts = [];
  if (features.length) descriptionParts.push('Features: ' + features.slice(0, 12).join(', '));
  if (damage.length) descriptionParts.push('Noted damage: ' + damage.join('; '));
  const description = descriptionParts.join('\n');

  return {
    id: (location.match(/\d+/) || [''])[0] || fullTitle,
    title: fullTitle,
    year, make, model, trim,
    vin, location,
    mileage, transmission, drivetrain, engine, body,
    exteriorColor, interiorColor,
    damage, features,
    description,
    autocheckUrl,
    mmr,
    notes,
    images,
    pageUrl: window.location.href,
    sourceUrl: window.location.href,
    source: 'carmax'
  };
}

function scrape() {
  console.log('[auction-to-marketplace] scrape() called');
  const detail = scrapeDetail();
  if (detail) {
    console.log('[auction-to-marketplace] found detail car:', detail);
    return { type: 'single', cars: [detail] };
  }
  console.log('[auction-to-marketplace] no detail found, trying list scrape');
  return scrapeList();
}

window.__auctionScraper = scrape;
