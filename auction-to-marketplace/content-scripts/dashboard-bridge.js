// Мост дашборд <-> расширение. Подключается на страницах самого дашборда
// (см. manifest.json) и позволяет кнопке "Синхронизировать Facebook" в
// дашборде запустить синхронизацию и получить итог, не открывая вкладок
// вручную. Обычный window.postMessage: страница дашборда не имеет доступа к
// chrome.runtime, а этот content script имеет.
//
// Протокол (все сообщения только внутри своего окна и origin):
//   страница -> мост:  { type: 'CAR_DASHBOARD_PING' }      "есть ли расширение?"
//   мост -> страница:  { type: 'CAR_DASHBOARD_EXTENSION_READY' }
//   страница -> мост:  { type: 'CAR_DASHBOARD_SYNC_FB' }   "синхронизируй"
//   мост -> страница:  { type: 'CAR_DASHBOARD_SYNC_FB_RESULT', ok, inbox, listings, error }

function announceReady() {
  window.postMessage({ type: 'CAR_DASHBOARD_EXTENSION_READY' }, window.location.origin);
}

window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data) return;

  if (e.data.type === 'CAR_DASHBOARD_PING') {
    announceReady();
    return;
  }

  if (e.data.type === 'CAR_DASHBOARD_SYNC_FB') {
    const reply = (payload) => window.postMessage({ type: 'CAR_DASHBOARD_SYNC_FB_RESULT', ...payload }, window.location.origin);
    try {
      chrome.runtime.sendMessage({ type: 'DASHBOARD_SYNC_FB' }, (resp) => {
        if (chrome.runtime.lastError || !resp) {
          reply({ ok: false, error: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'no-response' });
        } else {
          reply({ ok: !!resp.ok, inbox: resp.inbox, listings: resp.listings, error: resp.error });
        }
      });
    } catch (err) {
      // Расширение перезагрузили, а страницу дашборда — нет: контекст скрипта устарел.
      reply({ ok: false, error: 'extension-reloaded-refresh-the-page' });
    }
  }
});

announceReady();
