// Читает свои объявления со страницы Marketplace → Listings
// (facebook.com/marketplace/seller/listings) и отправляет в дашборд: текущую
// цену (из неё строится история цены, FbPriceSnapshot) и статистику —
// Clicks / Saves / Messages (FbClickSnapshot).
//
// Поддерживаются две вёрстки:
//  1) новая — таблица (role="grid"), одна строка на объявление:
//       <th aria-colindex="N">Price | Clicks | Saves | Messages ...</th>
//       <tr role="row"><td aria-colindex="N">...</td>...</tr>
//     Колонки ищем по тексту заголовка, а если интерфейс не на английском —
//     по известным номерам (DEFAULT_COLS).
//  2) старая — карточки "Ваши объявления" (facebook.com/marketplace/you/selling,
//     у части аккаунтов она ещё осталась; похожие карточки и в Grid view):
//       <div role="button" aria-label="2018 Ford Focus"> ... $7,275 ...
//       "34 clicks on listing" ... "Active · Listed on 9/19"
//     Там есть только цена и клики; сообщения дашборд тогда берёт из инбокса.
// Если Facebook снова поменяет вёрстку, в консоли страницы будет диагностика
// [fb-selling].

// Заголовок автомобиля начинается с года и слова: "2015 Chevrolet Suburban".
const VEHICLE_TITLE = /^(19|20)\d{2}\s+[A-Za-z]/;
const MONEY = /\$\s?([\d,]+(?:\.\d{1,2})?)/;
const DEFAULT_COLS = { item: 2, price: 3, clicks: 5, saves: 6, messages: 7 };

// ---------- Таблица (новая вёрстка) ----------

// { item, price, clicks, saves, messages } -> aria-colindex.
function columnMap() {
  const cols = { ...DEFAULT_COLS };
  document.querySelectorAll('[role="columnheader"][aria-colindex]').forEach(th => {
    const text = (th.innerText || '').trim().toLowerCase();
    const key = Object.keys(DEFAULT_COLS).find(k => text.startsWith(k));
    if (key) cols[key] = Number(th.getAttribute('aria-colindex'));
  });
  return cols;
}

function rows() {
  return Array.from(document.querySelectorAll('tr[role="row"]')).filter(r => r.querySelector('[role="gridcell"]'));
}

const cell = (row, i) => row.querySelector(`[role="gridcell"][aria-colindex="${i}"]`);

function num(el) {
  const m = el && (el.innerText || '').match(/\d[\d,]*/);
  return m ? Number(m[0].replace(/,/g, '')) : undefined;
}

// "View listing: 2014 Jeep Grand" / "Edit title for 2014 Jeep Grand" -> "2014 Jeep Grand".
function titleOf(row, itemCell) {
  const view = row.querySelector('[aria-label^="View listing: "]');
  if (view) return view.getAttribute('aria-label').slice('View listing: '.length).trim();
  const edit = row.querySelector('[aria-label^="Edit title for "]');
  if (edit) return edit.getAttribute('aria-label').slice('Edit title for '.length).trim();
  const line = itemCell && (itemCell.innerText || '').split('\n').map(s => s.trim()).find(Boolean);
  return line || '';
}

// Цена: aria-label кнопки "Edit price for X, currently $9,625.00" — самое
// надёжное (только текущая цена); иначе первая сумма в ячейке.
function priceOf(priceCell) {
  if (!priceCell) return undefined;
  const btn = priceCell.querySelector('[aria-label*="currently"]');
  const m = (btn && btn.getAttribute('aria-label').match(/currently\s+(?:US)?\$\s?([\d,]+(?:\.\d{1,2})?)/i))
    || (priceCell.innerText || '').match(MONEY);
  return m ? Math.round(Number(m[1].replace(/,/g, ''))) : undefined;
}

// ID объявления: ссылки "Edit" / "View messages" (listing_id=...), "Promote"
// (target_id=...) или на само объявление (/marketplace/item/<id>) — внутри
// строки/карточки или вокруг неё.
function listingIdOf(root) {
  const links = Array.from(root.querySelectorAll('a[href]'));
  const outer = root.closest('a[href]');
  if (outer) links.push(outer);
  for (const a of links) {
    const href = a.getAttribute('href');
    const m = href.match(/[?&](?:listing_id|target_id)=(\d{5,25})/) || href.match(/\/marketplace\/item\/(\d{5,25})/);
    if (m) return m[1];
  }
  return undefined;
}

function collectTable() {
  const cols = columnMap();
  const out = [];
  for (const row of rows()) {
    const itemCell = cell(row, cols.item);
    const title = titleOf(row, itemCell);
    if (!VEHICLE_TITLE.test(title)) continue;
    // Проданные пропускаем — у них цена/спрос уже не меняются.
    if (itemCell && /^Sold$/m.test(itemCell.innerText || '')) continue;
    const price = priceOf(cell(row, cols.price));
    if (!price) continue;
    out.push({
      title,
      price,
      clicks: num(cell(row, cols.clicks)),
      saves: num(cell(row, cols.saves)),
      messages: num(cell(row, cols.messages)),
      listingId: listingIdOf(row)
    });
  }
  return out;
}

// ---------- Карточки (старая вёрстка) ----------

// Строка с одной только ценой: "$12,500", "US$12,500", "$ 12500".
const PRICE_LINE = /^(?:US)?\$\s?([\d,]+(?:\.\d{2})?)$/;

// Собственный текст элемента без вложенных тегов. После снижения цены Facebook
// вкладывает старую в тот же span: <span>$5,625<span>$6,000</span></span>.
function ownText(el) {
  return Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
}

// Зачёркнутая цена — СТАРАЯ, текущей она не является.
function isStruck(el) {
  for (let n = el, i = 0; n && i < 4; n = n.parentElement, i++) {
    if ((getComputedStyle(n).textDecorationLine || '').includes('line-through')) return true;
  }
  return false;
}

// aria-label карточки: "2018 Ford Focus" или "View listing: 2018 Ford Focus".
const cardTitle = card => (card.getAttribute('aria-label') || '').replace(/^View listing:\s*/, '').trim();

function cards() {
  return Array.from(document.querySelectorAll('[role="button"][aria-label]'))
    .filter(c => !c.closest('tr[role="row"]') && VEHICLE_TITLE.test(cardTitle(c)) && c.querySelector('span, div'));
}

// Одна карточка -> { title, price, clicks?, listingId? } или null. Если
// зачёркивание прочитать не удалось и цен две, берём меньшую (старая цена
// после снижения всегда выше). Проданные пропускаем.
function parseCard(card) {
  const text = card.innerText || '';
  if (/^Sold\b/m.test(text)) return null;
  const prices = Array.from(card.querySelectorAll('span, div'))
    .filter(e => PRICE_LINE.test(ownText(e)) && !isStruck(e))
    .map(e => Number(ownText(e).match(PRICE_LINE)[1].replace(/,/g, '')))
    .filter(Boolean);
  if (!prices.length) return null;
  // "34 clicks on listing" — просмотры страницы объявления за последние 14 дней.
  const m = text.match(/(\d[\d,]*)\s+clicks?\s+on\s+listing/i);
  return {
    title: cardTitle(card),
    price: Math.round(Math.min(...prices)),
    clicks: m ? Number(m[1].replace(/,/g, '')) : undefined,
    listingId: listingIdOf(card)
  };
}

const collectCards = () => cards().map(parseCard).filter(Boolean);

// ---------- Сбор ----------

const hasTable = () => rows().length > 0;
const collectVisible = () => (hasTable() ? collectTable() : collectCards());

// Копим объявления по ID (или названию): таблица может быть виртуальной и
// держать в DOM только видимые строки, поэтому собираем на каждом шаге
// прокрутки. Из дублей карточек оставляем меньшую цену (см. parseCard).
function merge(acc, listings) {
  for (const l of listings) {
    const key = l.listingId || l.title;
    const prev = acc.get(key);
    if (!prev || l.saves !== undefined || l.price < prev.price) acc.set(key, l);
  }
  return acc;
}

function logDiagnostics() {
  console.warn('[fb-selling] listings not parsed. url:', location.href,
    '| rows:', rows().length,
    '| cards:', cards().length,
    '| headers:', JSON.stringify(Array.from(document.querySelectorAll('[role="columnheader"]')).map(th => (th.innerText || '').trim())),
    '| first row:', rows()[0] ? JSON.stringify((rows()[0].innerText || '').slice(0, 300)) : null);
}

function sleep(ms) {
  return new Promise(res => setTimeout(res, ms));
}

// Страница рендерится не сразу после загрузки — ждём строк таблицы или карточек.
async function waitForListings(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (hasTable() || cards().length) return true;
    await sleep(500);
  }
  return false;
}

function scrollableBoxes() {
  return Array.from(document.querySelectorAll('div')).filter(d => {
    const o = getComputedStyle(d).overflowY;
    return (o === 'auto' || o === 'scroll') && d.scrollHeight > d.clientHeight + 50;
  });
}

// Длинные списки Facebook догружает при прокрутке — крутим вниз, пока растёт
// число собранных объявлений, потом возвращаемся наверх.
let loading = null;
function loadAll() {
  if (!loading) {
    loading = (async () => {
      const acc = merge(new Map(), collectVisible());
      let prev = -1;
      let same = 0;
      for (let i = 0; i < 20; i++) {
        const n = acc.size;
        if (n === prev) {
          if (++same >= 2) break;
        } else {
          same = 0;
        }
        prev = n;
        window.scrollTo(0, document.body.scrollHeight);
        scrollableBoxes().forEach(b => { b.scrollTop = b.scrollHeight; });
        await sleep(900);
        merge(acc, collectVisible());
      }
      window.scrollTo(0, 0);
      scrollableBoxes().forEach(b => { b.scrollTop = 0; });
      return Array.from(acc.values());
    })().finally(() => { loading = null; });
  }
  return loading;
}

async function syncListings(done) {
  await waitForListings();
  const listings = await loadAll();
  if (!listings.length) {
    logDiagnostics();
    done({ ok: false, kind: 'listings', error: 'no-listings' });
    return;
  }
  chrome.runtime.sendMessage({ type: 'SYNC_FB_LISTINGS', listings }, (resp) => {
    if (chrome.runtime.lastError) {
      console.warn('[fb-selling]', chrome.runtime.lastError.message);
      done({ ok: false, kind: 'listings', error: chrome.runtime.lastError.message });
      return;
    }
    if (resp && resp.ok) {
      console.log('[fb-selling] synced', resp.result);
      done({ ok: true, kind: 'listings', result: resp.result, total: listings.length });
    } else {
      console.warn('[fb-selling] sync failed:', resp && resp.error);
      done({ ok: false, kind: 'listings', error: resp && resp.error });
    }
  });
}

// Синхронизация по клику: FB_SYNC_NOW из попапа или от background.js, когда
// вкладка уже была открыта.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'FB_SYNC_NOW') {
    syncListings(sendResponse);
    return true;
  }
});

// Фоновая вкладка, которую открыл background.js для синхронизации из
// дашборда, синхронизируется сама сразу после загрузки (вкладку он потом
// закрывает). Открытую пользователем вкладку не трогаем — только по клику.
chrome.runtime.sendMessage({ type: 'FB_IS_AUTO_SYNC_TAB' }, (resp) => {
  if (chrome.runtime.lastError) return;
  if (resp && resp.auto) syncListings(() => {});
});
