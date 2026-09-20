// Синк входящих Marketplace (раздел Selling) в дашборд — чтобы видеть спрос по
// каждой машине (см. FbInquiry в car-dashboard/prisma/schema.prisma).
//
// Facebook не даёт API для личных объявлений, поэтому читаем сам список
// тредов на странице. Разметка FB нестабильна (классы генерируются), потому
// опираемся только на устойчивое: ссылки на треды вида /marketplace/t/<id>/
// или /messages/t/<id>/ и текст строки треда. Строка треда Marketplace
// выглядит как "Имя · Название объявления" + превью последнего сообщения.
// Если FB поменяет формат — правьте parseThreadRow(); в консоли страницы
// логи с префиксом [fb-inbox].
//
// Работает только пока вкладка инбокса открыта: открыл раз в день — данные
// обновились. Отправка идёт через background.js (SYNC_FB_INBOX).

const THREAD_HREF = /\/(?:marketplace|messages)\/t\/(\d+)/;
let lastSentHash = '';
let debounceTimer = null;

// В дашборд уходят только инициалы покупателя ("John Smith" -> "J.S."), полные
// имена не покидают браузер.
function toInitials(name) {
  const letters = name.trim().split(/\s+/)
    .map(w => Array.from(w.replace(/^[^\p{L}\p{N}]+/u, ''))[0])
    .filter(Boolean).slice(0, 2).map(c => c.toUpperCase());
  return letters.length ? letters.join('.') + '.' : null;
}

function parseThreadRow(a) {
  const m = a.getAttribute('href').match(THREAD_HREF);
  if (!m) return null;
  const lines = (a.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
  const header = lines.find(l => l.includes(' · '));
  if (!header) return null; // не Marketplace-тред (обычный чат без названия объявления)
  const idx = header.indexOf(' · ');
  const buyerName = toInitials(header.slice(0, idx));
  const listingTitle = header.slice(idx + 3).trim();
  if (!listingTitle) return null;
  // Превью — следующая после заголовка строка; хвостовое время ("2h", "Mon") отбрасываем.
  const rest = lines.slice(lines.indexOf(header) + 1);
  const lastMessage = rest.find(l => !/^\d+\s?[smhdwy]$/i.test(l) && !/^(mon|tue|wed|thu|fri|sat|sun|yesterday)$/i.test(l)) || null;
  return { threadId: m[1], buyerName, listingTitle, lastMessage };
}

function collectThreads() {
  const seen = new Set();
  const threads = [];
  document.querySelectorAll('a[href*="/t/"]').forEach(a => {
    const t = parseThreadRow(a);
    if (t && !seen.has(t.threadId)) {
      seen.add(t.threadId);
      threads.push(t);
    }
  });
  return threads;
}

// force — игнорировать "ничего не изменилось" (ручная синхронизация из попапа).
// done(result) — необязательный колбэк с итогом для попапа.
function syncNow(force, done) {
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
