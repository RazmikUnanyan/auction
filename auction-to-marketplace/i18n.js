// Локализация popup.html/options.html через встроенный chrome.i18n
// (сообщения — в _locales/{ru,en,es}/messages.json). Chrome сам выбирает
// локаль по языку браузера (UI language), без переключателя в самом
// расширении — так меньше состояния для отслеживания и это стандартный
// подход для MV3-расширений.
//
// Разметка: элемент с data-i18n="key" получает textContent из сообщения key;
// data-i18n-placeholder="key" — атрибут placeholder; data-i18n-title="key" —
// атрибут title. Вызывается один раз на DOMContentLoaded.
function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const msg = chrome.i18n.getMessage(el.dataset.i18n);
    if (msg) el.textContent = msg;
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const msg = chrome.i18n.getMessage(el.dataset.i18nPlaceholder);
    if (msg) el.setAttribute('placeholder', msg);
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const msg = chrome.i18n.getMessage(el.dataset.i18nTitle);
    if (msg) el.setAttribute('title', msg);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.documentElement.lang = chrome.i18n.getUILanguage();
  applyI18n();
});
