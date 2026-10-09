// Работает в MAIN world страницы (см. "world": "MAIN" в manifest.json) —
// только оттуда видны собственные запросы Facebook. Ловит ID объявлений
// Marketplace вместе с их названием: на "Ваших объявлениях" карточки — это
// div[role="button"] без ссылки на /marketplace/item/<id>, так что из вёрстки
// ID не достать, а вот в данных, которыми Facebook эти карточки рисует, он
// есть — объекты вида { id: "1234567890", marketplace_listing_title: "2018
// Ford Focus", ... }. Данные приходят двумя путями: JSON прямо в HTML
// (<script type="application/json">) и ответы /api/graphql (XHR/fetch).
//
// Найденные пары { id, title } передаются в изолированный мир через
// window.postMessage — их принимает content-scripts/fb-listing-ids.js.
(() => {
  if (window.__auctionFlipListingIds) return;
  window.__auctionFlipListingIds = true;

  const MARKER = 'marketplace_listing_title';
  const seen = new Set();

  function walk(node, out, depth) {
    if (!node || typeof node !== 'object' || depth > 80) return;
    if (Array.isArray(node)) {
      for (const v of node) walk(v, out, depth + 1);
      return;
    }
    const title = node[MARKER];
    if (typeof node.id === 'string' && /^\d{5,25}$/.test(node.id) && typeof title === 'string' && title.trim()) {
      out.push({ id: node.id, title: title.trim() });
    }
    for (const k in node) {
      const v = node[k];
      if (v && typeof v === 'object') walk(v, out, depth + 1);
    }
  }

  // GraphQL Facebook отвечает либо одним JSON, либо несколькими подряд через
  // перевод строки (стриминг @defer), иногда с префиксом "for (;;);".
  function scanText(text) {
    if (typeof text !== 'string' || text.indexOf(MARKER) === -1) return;
    const body = text.replace(/^\s*for \(;;\);/, '');
    const out = [];
    try {
      walk(JSON.parse(body), out, 0);
    } catch {
      for (const line of body.split('\n')) {
        if (line.indexOf(MARKER) === -1) continue;
        try { walk(JSON.parse(line), out, 0); } catch { /* не JSON — пропускаем */ }
      }
    }
    const fresh = out.filter(l => !seen.has(l.id + '|' + l.title));
    if (!fresh.length) return;
    fresh.forEach(l => seen.add(l.id + '|' + l.title));
    window.postMessage({ source: 'auction-flip', type: 'fb-listing-ids', listings: fresh }, location.origin);
  }

  const isGraphql = url => /\/api\/graphql/.test(String(url || ''));

  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__auctionFlipUrl = url;
    return origOpen.apply(this, arguments);
  };
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    if (isGraphql(this.__auctionFlipUrl)) {
      this.addEventListener('load', () => {
        try {
          if (this.responseType === '' || this.responseType === 'text') scanText(this.responseText);
        } catch { /* чужой ответ не должен ломать страницу */ }
      });
    }
    return origSend.apply(this, arguments);
  };

  const origFetch = window.fetch;
  window.fetch = function (input) {
    const p = origFetch.apply(this, arguments);
    try {
      const url = input && typeof input === 'object' && 'url' in input ? input.url : input;
      if (isGraphql(url)) p.then(r => r.clone().text()).then(scanText).catch(() => {});
    } catch { /* см. выше */ }
    return p;
  };

  function scanScript(el) {
    if (el.tagName === 'SCRIPT' && el.type === 'application/json') scanText(el.textContent);
  }

  // Встроенный JSON Facebook дописывает в документ по мере загрузки страницы.
  new MutationObserver(muts => {
    for (const m of muts) {
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        scanScript(n);
        if (n.querySelectorAll) n.querySelectorAll('script[type="application/json"]').forEach(scanScript);
      }
    }
  }).observe(document, { childList: true, subtree: true });
  document.querySelectorAll('script[type="application/json"]').forEach(scanScript);
})();
