// Синк входящих Marketplace в дашборд — чтобы видеть спрос по каждой машине
// (см. FbInquiry в car-dashboard/prisma/schema.prisma).
//
// Facebook не даёт API для личных объявлений, поэтому читаем сам список
// диалогов на странице facebook.com/marketplace/inbox. Разметка (проверено на
// реальном HTML): каждый диалог — <div role="button" tabindex="0"> без ссылок и
// без id; внутри строка-заголовок "Имя · 2016 Ford Explorer", превью последнего
// сообщения и время ("2:36 PM" / "Sat" / "Sep 12"). Диалоги без "· Название"
// (у них нет объявления) пропускаем. Если Facebook поменяет вёрстку — правьте
// collectThreads(); логи страницы с префиксом [fb-inbox].
//
// Приватность: наружу уходят ТОЛЬКО инициалы покупателя, название объявления,
// хэш-ключ диалога и время. Полные имена и текст сообщений из браузера не
// уходят (ключ диалога — хэш от имени+объявления, по нему имя не восстановить).
// Отправка идёт через background.js (SYNC_FB_INBOX).

let lastSentHash = '';
let debounceTimer = null;

// "John Smith" -> "J.S."
function toInitials(name) {
  const letters = name.trim().split(/\s+/)
    .map(w => Array.from(w.replace(/^[^\p{L}\p{N}]+/u, ''))[0])
    .filter(Boolean).slice(0, 2).map(c => c.toUpperCase());
  return letters.length ? letters.join('.') + '.' : null;
}

// Стабильный ключ диалога: в разметке id диалога нет, поэтому хэш от
// "имя|объявление" (djb2). Один и тот же покупатель по тому же объявлению — один диалог.
function threadKey(name, title) {
  const str = (name + '|' + title).toLowerCase();
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return 'h' + (h >>> 0).toString(36);
}

// Время в списке диалогов -> Date: "2:36 PM" (сегодня), "Sat"/"Saturday"
// (ближайший такой день недели в прошлом), "Yesterday", "Sep 12" / "Sep 12, 2025".
// Точность — до дня; не распознали — null (сервер тогда возьмёт время синхронизации).
function parseFbTime(text, now = new Date()) {
  const t = (text || '').trim();
  let m = t.match(/^(\d{1,2}):(\d{2})\s?(AM|PM)$/i);
  if (m) {
    const d = new Date(now);
    let h = Number(m[1]) % 12;
    if (/pm/i.test(m[3])) h += 12;
    d.setHours(h, Number(m[2]), 0, 0);
    if (d > now) d.setDate(d.getDate() - 1);
    return d;
  }
  if (/^yesterday$/i.test(t)) {
    const d = new Date(now);
    d.setDate(d.getDate() - 1);
    d.setHours(12, 0, 0, 0);
    return d;
  }
  const idx = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(t.slice(0, 3).toLowerCase());
  if (idx >= 0 && /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/i.test(t)) {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() - idx + 7) % 7 || 7));
    return d;
  }
  m = t.match(/^([A-Za-z]{3,9})\.?\s(\d{1,2})(?:,\s(\d{4}))?$/);
  if (m) {
    const d = new Date(`${m[1]} ${m[2]}, ${m[3] || now.getFullYear()} 12:00:00`);
    if (!isNaN(d)) {
      if (d > now) d.setFullYear(d.getFullYear() - 1);
      return d;
    }
  }
  return null;
}

const HEADER = /^(.+?) · (.+)$/;

// Заголовок "Имя · Объявление" читаем через textContent, а не innerText:
// Facebook кладёт разделитель в отдельный span (<span aria-hidden="true"> · </span>
// в обёртке с невидимым пробелом), и innerText разрывает строку — имя и
// "· Объявление" оказываются на разных строках. textContent их склеивает.
function headerOf(row) {
  const seps = Array.from(row.querySelectorAll('span[aria-hidden="true"]')).filter(e => e.textContent.trim() === '·');
  if (seps.length !== 1) return null; // не строка диалога (или контейнер сразу нескольких)
  const box = seps[0].closest('div');
  if (!box) return null;
  const m = box.textContent.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().match(HEADER);
  return m ? { fullName: m[1].trim(), listingTitle: m[2].trim() } : null;
}

function collectThreads() {
  const seen = new Set();
  const threads = [];
  document.querySelectorAll('[role="button"][tabindex]').forEach(row => {
    const h = headerOf(row);
    if (!h) return;
    const threadId = threadKey(h.fullName, h.listingTitle);
    if (seen.has(threadId)) return;
    seen.add(threadId);
    // Время — последняя строка строки диалога ("2:36 PM" / "Sat" / "Sep 12").
    const lines = (row.innerText || '').split('\n').map(x => x.replace(/\u00a0/g, ' ').trim()).filter(Boolean);
    const at = parseFbTime(lines[lines.length - 1]);
    threads.push({
      threadId,
      buyerName: toInitials(h.fullName),
      listingTitle: h.listingTitle,
      lastMessageAt: at ? at.toISOString() : null
    });
  });
  return threads;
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

// force — игнорировать "ничего не изменилось" (ручная синхронизация из попапа).
// done(result) — необязательный колбэк с итогом для попапа.
async function syncNow(force, done) {
  if (force || (document.hidden && Date.now() - lastLoadAt > 300000)) await ensureLoaded(() => collectThreads().length);
  const threads = collectThreads();
  if (!threads.length) {
    if (done) done({ ok: false, kind: 'inbox', error: 'no-threads' });
    return;
  }
  const hash = JSON.stringify(threads);
  if (!force && hash === lastSentHash) return;
  chrome.runtime.sendMessage({ type: 'SYNC_FB_INBOX', threads }, (resp) => {
    if (chrome.runtime.lastError) {
      console.warn('[fb-inbox]', chrome.runtime.lastError.message);
      if (done) done({ ok: false, kind: 'inbox', error: chrome.runtime.lastError.message });
      return;
    }
    if (resp && resp.ok) {
      lastSentHash = hash;
      console.log('[fb-inbox] synced', resp.result);
      if (done) done({ ok: true, kind: 'inbox', result: resp.result, total: threads.length });
    } else {
      console.warn('[fb-inbox] sync failed:', resp && resp.error);
      if (done) done({ ok: false, kind: 'inbox', error: resp && resp.error });
    }
  });
}

// Список тредов подгружается и дорисовывается (скролл, новые сообщения) —
// пересинхронизируем с задержкой после последнего изменения DOM.
function scheduleSync() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => syncNow(false), 2500);
}

new MutationObserver(scheduleSync).observe(document.body, { childList: true, subtree: true });
scheduleSync();

// Ручная синхронизация из попапа (кнопка "Синхронизировать").
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'FB_SYNC_NOW') {
    syncNow(true, sendResponse);
    return true;
  }
});
