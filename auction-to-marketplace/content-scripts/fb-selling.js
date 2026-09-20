// Читает текущую цену своих объявлений на странице Marketplace → "Ваши
// объявления" (facebook.com/marketplace/you/selling) и отправляет в дашборд —
// там из этого строится история цены для графика "цена / спрос"
// (FbPriceSnapshot). Запись создаётся только когда цена изменилась.
//
// Как и в fb-inbox.js, разметка Facebook нестабильна, поэтому опираемся на
// устойчивое: ссылки на объявления /marketplace/item/<id> и текст карточки.
// В карточке ищем строку с ценой ("$12,500") и заголовок — строку без цены и
// без служебных слов. Если Facebook поменяет вёрстку — правьте
// parseListingCard(); логи в консоли страницы с префиксом [fb-selling].
// Если цену прочитать не удаётся, её можно ввести вручную в модалке графика.

const ITEM_HREF = /\/marketplace\/item\/(\d+)/;
const PRICE_LINE = /^(?:US)?\$\s?([\d,]+(?:\.\d{2})?)$/;
let lastListingsHash = '';
let sellingTimer = null;

function parseListingCard(a) {
  const m = a.getAttribute('href').match(ITEM_HREF);
  if (!m) return null;
  const lines = (a.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
  const priceLine = lines.find(l => PRICE_LINE.test(l));
  if (!priceLine) return null;
  const price = Number(priceLine.match(PRICE_LINE)[1].replace(/,/g, ''));
  const title = lines.find(l => l !== priceLine && !/^(active|pending|sold|listed|renew|boost|mark as)/i.test(l) && /\d{4}/.test(l));
  if (!title || !price) return null;
  return { itemId: m[1], title, price };
}

function collectListings() {
  const seen = new Set();
  const listings = [];
  document.querySelectorAll('a[href*="/marketplace/item/"]').forEach(a => {
    const l = parseListingCard(a);
    if (l && !seen.has(l.itemId)) {
      seen.add(l.itemId);
      listings.push({ title: l.title, price: l.price });
    }
  });
  return listings;
}

function syncListings(force, done) {
  const listings = collectListings();
  if (!listings.length) {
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
