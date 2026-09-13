// ЧЕРНОВИК. ADESA — дилерский портал за логином, у него вряд ли есть
// публичный JSON-LD, так что почти наверняка понадобятся точные DOM-селекторы.
// Пришли HTML карточки лота (Сохранить страницу целиком) — впишу сюда
// реальные селекторы вместо заглушек ниже.

function text(sel) {
  const el = document.querySelector(sel);
  return el ? el.textContent.trim() : '';
}

function scrape() {
  return {
    // TODO: заменить на реальные селекторы ADESA
    title: text('h1'),
    make: '',      // TODO
    model: '',     // TODO
    year: '',      // TODO
    vin: text('[class*="vin"]'),           // TODO уточнить
    mileage: text('[class*="odometer"]'),  // TODO уточнить
    price: text('[class*="bid"], [class*="price"]'), // TODO уточнить
    description: '',
    images: Array.from(document.querySelectorAll('img'))
      .map(img => img.src)
      .filter(src => src && (src.includes('adesa') || src.includes('lot')))
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .slice(0, 20),
    sourceUrl: location.href,
    source: 'adesa'
  };
}

window.__auctionScraper = scrape;
