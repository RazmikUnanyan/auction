// Читает свои объявления со страницы Marketplace → Listings
// (facebook.com/marketplace/seller/listings) и отправляет в дашборд: текущую
// цену (из неё строится история цены, FbPriceSnapshot) и статистику —
// Clicks / Saves / Messages (FbClickSnapshot).
//
// Страница — таблица (role="grid"), одна строка на объявление:
//   <th aria-colindex="N">Price | Clicks | Saves | Messages ...</th>
//   <tr role="row"><td aria-colindex="N">...</td>...</tr>
// Колонки ищем по тексту заголовка, а если интерфейс не на английском — по
// известным номерам (DEFAULT_COLS). Если Facebook снова поменяет вёрстку, в
// консоли страницы будет диагностика [fb-selling].

// Заголовок автомобиля начинается с года и слова: "2015 Chevrolet Suburban".
const VEHICLE_TITLE = /^(19|20)\d{2}\s+[A-Za-z]/;
const MONEY = /\$\s?([\d,]+(?:\.\d{1,2})?)/;
const DEFAULT_COLS = { item: 2, price: 3, clicks: 5, saves: 6, messages: 7 };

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

// "View listing: 2014 Jeep Grand" / "Select 2014 Jeep Grand" -> "2014 Jeep Grand".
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

// ID объявления: ссылка "Edit" (listing_id=...) или "Promote" (target_id=...).
function listingIdOf(row) {
  for (const a of row.querySelectorAll('a[href]')) {
    const m = a.getAttribute('href').match(/[?&](?:listing_id|target_id)=(\d{5,25})/) || a.getAttribute('href').match(/\/marketplace\/item\/(\d{5,25})/);
    if (m) return m[1];
  }
  return undefined;
}

function collectListings() {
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

function logDiagnostics() {
  console.warn('[fb-selling] listings not parsed. url:', location.href,
    '| rows:', rows().length,
    '| headers:', JSON.stringify(Array.from(document.querySelectorAll('[role="columnheader"]')).map(th => (th.innerText || '').trim())),
    '| first row:', rows()[0] ? JSON.stringify((rows()[0].innerText || '').slice(0, 300)) : null);
}

function sleep(ms) {
  return new Promise(res => setTimeout(res, ms));
}

// Таблица рендерится не сразу после загрузки — ждём появления строк.
async function waitForRows(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (rows().length) return true;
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
// число строк, потом возвращаемся наверх.
let loading = null;
function ensureLoaded() {
  if (!loading) {
    loading = (async () => {
      let prev = -1;
      let same = 0;
      for (let i = 0; i < 20; i++) {
        const n = rows().length;
        if (n === prev) {
          if (++same >= 2) break;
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
    })().finally(() => { loading = null; });
  }
  return loading;
}

async function syncListings(done) {
  await waitForRows();
  await ensureLoaded();
  const listings = collectListings();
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
