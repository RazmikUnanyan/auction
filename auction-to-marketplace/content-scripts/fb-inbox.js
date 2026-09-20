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

// Список диалогов у Facebook подгружается по мере прокрутки И "виртуальный":
// строки, ушедшие за экран, удаляются из разметки. Поэтому мало прокрутить вниз
// и прочитать в конце (остались бы только верхние, самые свежие диалоги) —
// прокручиваем шагами и на КАЖДОМ шаге добавляем найденные диалоги в общий набор.
// Заканчиваем, когда дошли до конца и 4 проверки подряд ничего нового не появилось.
// Делаем это только при принудительной синхронизации (кнопка) или в фоновой
// вкладке (не чаще раза в 5 минут) — иначе страница "прыгала" бы под пользователем.
function sleep(ms) {
  return new Promise(res => setTimeout(res, ms));
}

// Первая строка диалога на странице (или null, если список ещё не отрисован).
function firstThreadRow() {
  return Array.from(document.querySelectorAll('[role="button"][tabindex]')).find(r => headerOf(r)) || null;
}

// Все прокручиваемые предки строки диалога — от ближайшего к внешнему. Именно
// они содержат список диалогов, поэтому прокручиваем их, а не "какой-нибудь"
// скролл-контейнер страницы (справа на странице есть ещё панель переписки).
function scrollChain(row) {
  const chain = [];
  for (let n = row && row.parentElement; n; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY;
    if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 20) chain.push(n);
  }
  return chain.length ? chain : [document.scrollingElement || document.documentElement];
}

const describe = el => (el.tagName || '?').toLowerCase() + (el.id ? '#' + el.id : '') + ' h=' + el.clientHeight + '/' + el.scrollHeight;

let loading = null;
let lastLoadAt = 0; // время последней автопрокрутки

function loadAllThreads() {
  if (!loading) {
    loading = (async () => {
      const acc = new Map();
      const add = () => collectThreads().forEach(t => acc.set(t.threadId, t));

      // Ждём, пока список вообще отрисуется (в фоновой вкладке он появляется не сразу).
      for (let i = 0; i < 20 && !firstThreadRow(); i++) await sleep(500);
      add();
      let chain = scrollChain(firstThreadRow());
      console.log('[fb-inbox] scrolling list container:', chain.map(describe).join(' <- '));
      chain.forEach(b => { b.scrollTop = 0; });
      await sleep(400);
      add();

      let idle = 0;
      for (let i = 0; i < 100 && idle < 4; i++) {
        const before = acc.size;
        chain = scrollChain(firstThreadRow()); // строки при прокрутке заменяются — пересчитываем цепочку
        const step = Math.max(200, Math.floor(chain[0].clientHeight * 0.8));
        chain.forEach(b => { b.scrollTop += step; });
        const bottom = chain.every(b => b.scrollTop + b.clientHeight >= b.scrollHeight - 5);
        await sleep(bottom ? 1200 : 450); // у нижнего края даём время подгрузиться следующей порции
        add();
        if (acc.size > before) idle = 0;
        else if (bottom) idle++;
      }
      chain.forEach(b => { b.scrollTop = 0; });
      lastLoadAt = Date.now();
      console.log('[fb-inbox] loaded', acc.size, 'threads while scrolling');
      return Array.from(acc.values());
    })().finally(() => { loading = null; });
  }
  return loading;
}

// force — игнорировать "ничего не изменилось" (ручная синхронизация из попапа).
// done(result) — необязательный колбэк с итогом для попапа.
async function syncNow(force, done) {
  const full = force || (document.hidden && Date.now() - lastLoadAt > 300000);
  const threads = full ? await loadAllThreads() : collectThreads();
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

// Синхронизация только по клику (FB_SYNC_NOW) — без автоотправки при изменении страницы.

// Ручная синхронизация из попапа (кнопка "Синхронизировать").
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'FB_SYNC_NOW') {
    syncNow(true, sendResponse);
    return true;
  }
});

// Если вкладку открыло расширение (синхронизация из дашборда) — синхронизируемся
// сразу; на обычной странице Facebook ничего не отправляем.
chrome.runtime.sendMessage({ type: 'FB_TAB_READY' }, (r) => {
  if (chrome.runtime.lastError || !r || !r.sync) return;
  syncNow(true, (res) => {
    if (res && !res.ok) chrome.runtime.sendMessage({ type: 'FB_TAB_FAILED', error: res.error });
  });
});
