// Читает текущую цену своих объявлений на странице Marketplace → "Ваши
// объявления" (facebook.com/marketplace/you/selling) и отправляет в дашборд —
// там из этого строится история цены для графика "цена / спрос"
// (FbPriceSnapshot). Запись создаётся только когда цена изменилась.
//
// Как и в fb-inbox.js, разметка Facebook нестабильна, поэтому разбор не
// привязан к классам и ссылкам — см. parseFromPriceEl(). Если Facebook поменяет
// вёрстку и цены перестанут читаться, в консоли страницы будет диагностика
// [fb-selling]; цену всегда можно ввести вручную в модалке графика.

// Строка с одной только ценой: "$12,500", "US$12,500", "$ 12500".
const PRICE_LINE = /^(?:US)?\$\s?([\d,]+(?:\.\d{2})?)$/;
// Заголовок автомобиля начинается с года и слова: "2015 Chevrolet Suburban".
const VEHICLE_TITLE = /^(19|20)\d{2}\s+[A-Za-z]/;
let lastListingsHash = '';

// Разметка карточки на "Ваших объявлениях" (проверено на реальном HTML):
//   <div role="button" aria-label="2018 Ford Focus">   <- вся карточка
//     ... <span>2018 Ford Focus</span>
//     ... <span dir="auto">$7,275</span>               <- текущая цена
//     ... "Active · Listed on 9/19" / "Sold · Listed on ..."
// После снижения цены Facebook добавляет рядом старую (вложенная в тот же
// span): <span>$5,625<span><span>$86,000</span></span></span> — текущая цена
// это собственный текст внешнего span'а, а вложенная старая зачёркнута.

// Собственный текст элемента без вложенных тегов ("$5,625" из примера выше).
function ownText(el) {
  return Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
}

// Зачёркнутая цена — СТАРАЯ; текущей она не является, игнорируем.
function isStruck(el) {
  for (let n = el, i = 0; n && i < 4; n = n.parentElement, i++) {
    if ((getComputedStyle(n).textDecorationLine || '').includes('line-through')) return true;
  }
  return false;
}

function priceEls(root) {
  return Array.from(root.querySelectorAll('span, div')).filter(e => PRICE_LINE.test(ownText(e)) && !isStruck(e));
}

const priceOf = el => Number(ownText(el).match(PRICE_LINE)[1].replace(/,/g, ''));

// Одна карточка -> { title, price } или null. Заголовок берём из aria-label
// карточки (он точный), цену — среди её неперечёркнутых цен; если пометку
// зачёркивания прочитать не удалось и цен две, берём меньшую (старая цена
// после снижения всегда выше). Проданные (Sold) и не-автомобили пропускаем.
function parseCard(card) {
  const title = (card.getAttribute('aria-label') || '').trim();
  if (!VEHICLE_TITLE.test(title)) return null;
  if (/^Sold\b/m.test(card.innerText || '')) return null;
  const prices = priceEls(card).map(priceOf).filter(Boolean);
  if (!prices.length) return null;
  // "34 clicks on listing" — просмотры страницы объявления за последние 14 дней.
  const m = (card.innerText || '').match(/(\d[\d,]*)\s+clicks?\s+on\s+listing/i);
  // ID объявления — из ссылки на него внутри карточки или вокруг неё, если
  // Facebook её отрисовал; обычно ссылки нет, и ID берём по названию из данных
  // страницы (fb-listing-ids.js). Дашборд дописывает его машине без ID.
  const link = card.querySelector('a[href*="/marketplace/item/"]') || card.closest('a[href*="/marketplace/item/"]');
  const idMatch = link && link.getAttribute('href').match(/\/marketplace\/item\/(\d+)/);
  const listingId = idMatch ? idMatch[1] : (typeof fbListingIdForTitle === 'function' ? fbListingIdForTitle(title) : null);
  return { title, price: Math.min(...prices), clicks: m ? Number(m[1].replace(/,/g, '')) : undefined, listingId: listingId || undefined };
}

function collectListings() {
  const byTitle = new Map();
  document.querySelectorAll('[role="button"][aria-label]').forEach(card => {
    if (!VEHICLE_TITLE.test(card.getAttribute('aria-label') || '')) return;
    if (!card.querySelector('span, div')) return;
    const l = parseCard(card);
    if (l && (!byTitle.has(l.title) || l.price < byTitle.get(l.title).price)) byTitle.set(l.title, l);
  });
  return Array.from(byTitle.values());
}

// Диагностика для случая, когда ничего не нашли: сколько ценообразных
// элементов и ссылок на объявления есть на странице + текст первого, чтобы
// было видно, чем Facebook отличается от того, что ожидает разбор.
function logDiagnostics() {
  const priceEls = Array.from(document.querySelectorAll('span, div')).filter(e => /\$\s?\d/.test(ownText(e)));
  console.warn('[fb-selling] listings not parsed. url:', location.href,
    '| cards [aria-label]:', document.querySelectorAll('[role="button"][aria-label]').length,
    '| elements with "$":', priceEls.length,
    '| first:', priceEls[0] ? JSON.stringify(priceEls[0].textContent.trim()) + ' in ' + JSON.stringify((priceEls[0].closest('a, [role="listitem"], li, div[role]') || priceEls[0].parentElement).innerText.slice(0, 200)) : null);
}

// Facebook подгружает длинные списки по мере прокрутки, поэтому перед чтением
// прокручиваем страницу (и её внутренние скролл-контейнеры) вниз, пока растёт
// число найденных элементов, и возвращаем прокрутку наверх. Делаем это только
// при принудительной синхронизации (кнопка) или в фоновой вкладке — иначе
// страница "прыгала" бы под пользователем, который на ней сидит.
function sleep(ms) {
  return new Promise(res => setTimeout(res, ms));
}

function scrollableBoxes() {
  return Array.from(document.querySelectorAll('div')).filter(d => {
    const o = getComputedStyle(d).overflowY;
    return (o === 'auto' || o === 'scroll') && d.scrollHeight > d.clientHeight + 50;
  });
}

let loading = null;
let lastLoadAt = 0; // время последней автопрокрутки: без кнопки — не чаще раза в 5 минут

function ensureLoaded(count) {
  if (!loading) {
    loading = (async () => {
      let prev = -1;
      let same = 0;
      for (let i = 0; i < 20; i++) {
        const n = count();
        if (n === prev) {
          if (++same >= 2) break; // дважды подряд без прироста — всё загружено
        } else {
          same = 0;
        }
        prev = n;
        window.scrollTo(0, document.body.scrollHeight);
        scrollableBoxes().forEach(b => { b.scrollTop = b.scrollHeight; });
        await sleep(900);
      }
      window.scrollTo(0, 0);
      scrollableBoxes().forEach(b => { b.scrollTop = 0; });
      lastLoadAt = Date.now();
    })().finally(() => { loading = null; });
  }
  return loading;
}

async function syncListings(force, done) {
  if (force || (document.hidden && Date.now() - lastLoadAt > 300000)) await ensureLoaded(() => collectListings().length);
  const listings = collectListings();
  if (!listings.length) {
    logDiagnostics();
    if (done) done({ ok: false, kind: 'listings', error: 'no-listings' });
    return;
  }
  const hash = JSON.stringify(listings);
  if (!force && hash === lastListingsHash) return;
  chrome.runtime.sendMessage({ type: 'SYNC_FB_LISTINGS', listings }, (resp) => {
    if (chrome.runtime.lastError) {
      console.warn('[fb-selling]', chrome.runtime.lastError.message);
      if (done) done({ ok: false, kind: 'listings', error: chrome.runtime.lastError.message });
      return;
    }
    if (resp && resp.ok) {
      lastListingsHash = hash;
      console.log('[fb-selling] synced', resp.result);
      if (done) done({ ok: true, kind: 'listings', result: resp.result, total: listings.length });
    } else {
      console.warn('[fb-selling] sync failed:', resp && resp.error);
      if (done) done({ ok: false, kind: 'listings', error: resp && resp.error });
    }
  });
}

// Синхронизация только по клику (FB_SYNC_NOW) — без автоотправки при изменении страницы.

// Ручная синхронизация из попапа (общая кнопка "Синхронизировать").
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'FB_SYNC_NOW') {
    syncListings(true, sendResponse);
    return true;
  }
});
