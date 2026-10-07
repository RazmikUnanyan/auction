// Плавающая кнопка "+ В Dashboard" на детальной странице одной машины на
// аукционе (CarMax VDP / ADESA details / Manheim VDP) — делает то же самое, что кнопка
// "Отправить в Dashboard" в попапе, но в один клик прямо со страницы, без
// необходимости открывать попап и жать "Собрать список".
//
// Подключается ПОСЛЕ carmax.js/adesa.js/manheim.js в том же content_scripts-блоке
// манифеста (см. manifest.json) — они успевают выставить
// window.__auctionScraper до того, как этот файл начнёт его вызывать.
//
// Кнопка показывается только когда scrape() узнаёт машину (type: 'single') —
// то есть мы на странице/модалке одной машины, а не на списке.

const SAVE_BTN_ID = 'auction-fill-save-to-dashboard-btn';

function setButtonState(btn, text, bg) {
  btn.textContent = text;
  btn.style.background = bg;
}

function createSaveButton() {
  const btn = document.createElement('button');
  btn.id = SAVE_BTN_ID;
  btn.type = 'button';
  btn.style.cssText = [
    'position:fixed', 'bottom:20px', 'right:20px', 'z-index:2147483647',
    'padding:12px 18px', 'border:none', 'border-radius:8px',
    'background:#16a34a', 'color:#fff', 'font-size:14px', 'font-weight:600',
    'font-family:-apple-system,Arial,sans-serif', 'cursor:pointer',
    'box-shadow:0 2px 10px rgba(0,0,0,0.3)'
  ].join(';');
  setButtonState(btn, chrome.i18n.getMessage('saveToDashboardButton'), '#16a34a');

  btn.addEventListener('click', async () => {
    const result = window.__auctionScraper ? window.__auctionScraper() : null;
    const car = result && result.type === 'single' && result.cars[0] ? result.cars[0] : null;
    if (!car) {
      setButtonState(btn, chrome.i18n.getMessage('saveToDashboardNoCar'), '#dc2626');
      setTimeout(() => setButtonState(btn, chrome.i18n.getMessage('saveToDashboardButton'), '#16a34a'), 2500);
      return;
    }

    btn.disabled = true;
    setButtonState(btn, chrome.i18n.getMessage('saveToDashboardSending'), '#16a34a');
    chrome.runtime.sendMessage({ type: 'SAVE_CAR_TO_DASHBOARD', car }, (response) => {
      btn.disabled = false;
      if (response && response.ok) {
        setButtonState(btn, chrome.i18n.getMessage('saveToDashboardDone'), '#16a34a');
      } else {
        const message = (response && response.error) || chrome.i18n.getMessage('saveToDashboardUnknownError');
        setButtonState(btn, chrome.i18n.getMessage('saveToDashboardErrorPrefix', [message]), '#dc2626');
      }
      setTimeout(() => setButtonState(btn, chrome.i18n.getMessage('saveToDashboardButton'), '#16a34a'), 3000);
    });
  });

  document.body.appendChild(btn);
  return btn;
}

function isSingleCarPage() {
  try {
    // Скрипт аукциона может дать дешёвую проверку вместо полного scrape() —
    // на тяжёлых страницах (Manheim) DOM меняется каждую секунду из-за таймера.
    if (window.__auctionHasSingleCar) return window.__auctionHasSingleCar();
    const result = window.__auctionScraper ? window.__auctionScraper() : null;
    return !!(result && result.type === 'single' && result.cars && result.cars.length);
  } catch {
    return false;
  }
}

function syncButtonVisibility() {
  const existing = document.getElementById(SAVE_BTN_ID);
  if (isSingleCarPage()) {
    if (!existing) createSaveButton();
  } else if (existing) {
    existing.remove();
  }
}

// VDP на CarMax открывается как модалка через JS-навигацию (без полной
// перезагрузки страницы), поэтому вместо разового запуска на document_idle
// следим за изменениями DOM. Дебаунс — чтобы не гонять scrape() на каждое
// мелкое обновление страницы (например, обновляющийся таймер аукциона).
let debounceTimer = null;
function scheduleSync() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(syncButtonVisibility, 400);
}

const observer = new MutationObserver(scheduleSync);
observer.observe(document.body, { childList: true, subtree: true });
syncButtonVisibility();
