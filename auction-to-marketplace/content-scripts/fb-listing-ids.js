// Изолированная половина сборщика ID объявлений (MAIN-половина —
// fb-listing-ids-main.js). Копит пары ID → название, которые увидела
// страница, и:
//   - отдаёт их fb-selling.js через fbListingIdForTitle() (у content scripts
//     расширения в одной вкладке общий глобальный scope) — так синхронизация
//     "Ваших объявлений" дописывает машинам ID объявления;
//   - пересылает в background.js (FB_LISTING_IDS) — тот по названию находит
//     ID объявления, только что опубликованного из дашборда.
var fbListingIds = new Map(); // id -> title

function normListingTitle(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// ID объявления с таким названием; если их несколько (машину переопубликовали),
// берём самый новый — ID Marketplace растут со временем.
function fbListingIdForTitle(title) {
  const want = normListingTitle(title);
  let best = null;
  for (const [id, t] of fbListingIds) {
    if (normListingTitle(t) !== want) continue;
    if (!best || BigInt(id) > BigInt(best)) best = id;
  }
  return best;
}

window.addEventListener('message', (e) => {
  const d = e.data;
  if (e.source !== window || !d || d.source !== 'auction-flip' || d.type !== 'fb-listing-ids' || !Array.isArray(d.listings)) return;
  const fresh = d.listings.filter(l => l && typeof l.id === 'string' && /^\d{5,25}$/.test(l.id) && typeof l.title === 'string' && fbListingIds.get(l.id) !== l.title);
  if (!fresh.length) return;
  fresh.forEach(l => fbListingIds.set(l.id, l.title));
  try {
    chrome.runtime.sendMessage({ type: 'FB_LISTING_IDS', listings: fresh.map(l => ({ id: l.id, title: l.title })) }, () => void chrome.runtime.lastError);
  } catch { /* расширение перезагрузили — вкладка ещё со старым контекстом */ }
});
