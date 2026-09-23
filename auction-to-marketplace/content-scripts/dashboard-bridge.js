// Мост дашборд <-> расширение. Подключается на страницах самого дашборда
// (см. manifest.json) и позволяет кнопке "Синхронизировать Facebook" в
// дашборде запустить синхронизацию и получить итог, не открывая вкладок
// вручную. Обычный window.postMessage: страница дашборда не имеет доступа к
// chrome.runtime, а этот content script имеет.
//
// Протокол (все сообщения только внутри своего окна и origin):
//   страница -> мост:  { type: 'CAR_DASHBOARD_PING' }      "есть ли расширение?"
//   мост -> страница:  { type: 'CAR_DASHBOARD_EXTENSION_READY' }
//   страница -> мост:  { type: 'CAR_DASHBOARD_SYNC_FB' }   "запусти синхронизацию"
//   мост -> страница:  { type: 'CAR_DASHBOARD_SYNC_FB_RESULT', ok, started, error }
//   страница -> мост:  { type: 'CAR_DASHBOARD_SYNC_FB_STATUS' }   "как дела с синхронизацией?"
//   мост -> страница:  { type: 'CAR_DASHBOARD_SYNC_FB_STATUS_RESULT', ok, inbox, listings, error }
//   (ok: null — ещё идёт; страница опрашивает статус, пока не получит true/false —
//   синхронизация может занять до пары минут, а держать один канал открытым
//   на это время ненадёжно, см. background.js)
//   Автоподключение (пользователю ничего вводить не нужно):
//   страница -> мост:  { type: 'CAR_DASHBOARD_PAIR_CHECK', id, origin, email }   "подключено ли к этому аккаунту?"
//   мост -> страница:  { type: 'CAR_DASHBOARD_PAIR_STATUS', id, paired, error }
//   страница -> мост:  { type: 'CAR_DASHBOARD_PAIR', id, apiKey, dashboardUrl }   "запомни адрес и ключ"
//   мост -> страница:  { type: 'CAR_DASHBOARD_PAIR_DONE', id, ok }

function announceReady() {
  window.postMessage({ type: 'CAR_DASHBOARD_EXTENSION_READY' }, window.location.origin);
}

window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data) return;

  if (e.data.type === 'CAR_DASHBOARD_PING') {
    announceReady();
    return;
  }

  if (e.data.type === 'CAR_DASHBOARD_PAIR_CHECK' || e.data.type === 'CAR_DASHBOARD_PAIR') {
    const isCheck = e.data.type === 'CAR_DASHBOARD_PAIR_CHECK';
    const replyType = isCheck ? 'CAR_DASHBOARD_PAIR_STATUS' : 'CAR_DASHBOARD_PAIR_DONE';
    const reply = (payload) => window.postMessage({ type: replyType, id: e.data.id, ...payload }, window.location.origin);
    try {
      const msg = isCheck
        ? { type: 'PAIR_CHECK', origin: e.data.origin, email: e.data.email }
        : { type: 'PAIR', dashboardUrl: e.data.dashboardUrl, apiKey: e.data.apiKey };
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError || !resp) reply({ paired: false, ok: false, error: 'no-response' });
        else reply(resp);
      });
    } catch (err) {
      reply({ paired: false, ok: false, error: 'extension-reloaded-refresh-the-page' });
    }
    return;
  }

  if (e.data.type === 'CAR_DASHBOARD_SYNC_FB') {
    const reply = (payload) => window.postMessage({ type: 'CAR_DASHBOARD_SYNC_FB_RESULT', ...payload }, window.location.origin);
    try {
      chrome.runtime.sendMessage({ type: 'DASHBOARD_SYNC_FB' }, (resp) => {
        if (chrome.runtime.lastError || !resp) {
          reply({ ok: false, error: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'no-response' });
        } else {
          reply({ ok: !!resp.ok, started: !!resp.started });
        }
      });
    } catch (err) {
      // Расширение перезагрузили, а страницу дашборда — нет: контекст скрипта устарел.
      reply({ ok: false, error: 'extension-reloaded-refresh-the-page' });
    }
    return;
  }

  if (e.data.type === 'CAR_DASHBOARD_SYNC_FB_STATUS') {
    const reply = (payload) => window.postMessage({ type: 'CAR_DASHBOARD_SYNC_FB_STATUS_RESULT', ...payload }, window.location.origin);
    try {
      chrome.runtime.sendMessage({ type: 'DASHBOARD_SYNC_FB_STATUS' }, (resp) => {
        if (chrome.runtime.lastError || !resp) {
          reply({ ok: false, error: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'no-response' });
        } else {
          reply(resp);
        }
      });
    } catch (err) {
      reply({ ok: false, error: 'extension-reloaded-refresh-the-page' });
    }
  }
});

announceReady();
