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
const STATUS_WORD = /^(active|pending|sold|listed|renew|boost|mark as|share|edit|delete|more|views?|clicks?|messages?|\d+\s)/i;
let lastListingsHash = '';
let sellingTimer = null;

// Разметку карточки не знаем, поэтому идём от цены: находим лист-элемент,
// чей текст — только цена, и поднимаемся по предкам, пока в тексте контейнера
// не появится заголовок (строка с годом, например "2019 Honda Civic").
// Так не зависим ни от вида ссылок, ни от классов. Контейнер, в котором больше
// одной цены, — уже не карточка, а весь список: на нём останавливаемся.
function parseFromPriceEl(el) {
  const price = Number(el.textContent.trim().match(PRICE_LINE)[1].replace(/,/g, ''));
  if (!price) return null;
  let node = el;
  for (let i = 0; i < 8 && node.parentElement; i++) {
    node = node.parentElement;
    const lines = (node.innerText || '').split('\n').map(x => x.trim()).filter(Boolean);
    if (lines.filter(l => PRICE_LINE.test(l)).length > 1) return null;
    const notPrice = l => !PRICE_LINE.test(l) && !STATUS_WORD.test(l);
    // Сначала строка, которая начинается с года и продолжается словом — как
    // заголовок автомобиля ("2015 Chevrolet Suburban"); иначе любая строка с годом.
    const title = lines.find(l => /^(19|20)\d{2}\s+[A-Za-z]/.test(l) && notPrice(l))
      || lines.find(l => /\b(19|20)\d{2}\b/.test(l) && notPrice(l));
    if (title) return { title, price };
  }
  return null;
}

function collectListings() {
  const seen = new Set();
  const listings = [];
  document.querySelectorAll('span, div').forEach(el => {
    if (el.children.length) return; // только листья
    if (!PRICE_LINE.test((el.textContent || '').trim())) return;
    const l = parseFromPriceEl(el);
    if (l && !seen.has(l.title + '|' + l.price)) {
      seen.add(l.title + '|' + l.price);
      listings.push(l);
    }
  });
  return listings;
}

// Диагностика для случая, когда ничего не нашли: сколько ценообразных
// элементов и ссылок на объявления есть на странице + текст первого, чтобы
// было видно, чем Facebook отличается от того, что ожидает разбор.
function logDiagnostics() {
  const priceEls = Array.from(document.querySelectorAll('span, div')).filter(e => !e.children.length && /\$\s?\d/.test(e.textContent || ''));
  console.warn('[fb-selling] listings not parsed. url:', location.href,
    '| item links:', document.querySelectorAll('a[href*="/marketplace/item/"]').length,
    '| elements with "$":', priceEls.length,
    '| first:', priceEls[0] ? JSON.stringify(priceEls[0].textContent.trim()) + ' in ' + JSON.stringify((priceEls[0].closest('a, [role="listitem"], li, div[role]') || priceEls[0].parentElement).innerText.slice(0, 200)) : null);
}

// Facebook подгружает список объявлений по мере прокрутки, поэтому до чтения
// прокручиваем страницу (и её внутренний скролл-контейнер) вниз, пока число
// найденных цен растёт, и возвращаем прокрутку назад. Делаем это только при
// принудительной синхронизации или в фоновой вкладке — иначе страница
// "прыгала" бы под пользователем, который на ней сидит.
function sleep(ms) {
  return new Promise(res => setTimeout(res, ms));
}

function scrollableContainers() {
  return Array.from(document.querySelectorAll('div')).filter(d => {
    const o = getComputedStyle(d).overflowY;
    return (o === 'auto' || o === 'scroll') && d.scrollHeight > d.clientHeight + 50;
  });
}

async function loadAllListings() {
  const boxes = scrollableContainers();
  let prev = -1;
  for (let i = 0; i < 10; i++) {
    const count = collectListings().length;
    if (count === prev) break;
    prev = count;
    window.scrollTo(0, document.body.scrollHeight);
    boxes.forEach(b => { b.scrollTop = b.scrollHeight; });
    await sleep(900);
  }
  window.scrollTo(0, 0);
  boxes.forEach(b => { b.scrollTop = 0; });
}

let syncing = false;

async function syncListings(force, done) {
  // Прокрутка сама дёргает MutationObserver — не запускаем синк поверх идущего.
  if (syncing) {
    if (done) done({ ok: false, kind: 'listings', error: 'busy' });
    return;
  }
  syncing = true;
  try {
    if (force || document.hidden) await loadAllListings();
  } finally {
    syncing = false;
  }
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

new MutationObserver(() => {
  clearTimeout(sellingTimer);
  sellingTimer = setTimeout(() => syncListings(false), 2500);
}).observe(document.body, { childList: true, subtree: true });

// Ручная синхронизация из попапа (общая кнопка "Синхронизировать").
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'FB_SYNC_NOW') {
    syncListings(true, sendResponse);
    return true;
  }
});
