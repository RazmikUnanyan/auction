// "Горячее предложение": насколько активно покупатели реагируют на объявление
// на Facebook Marketplace. Главная метрика — сообщения, потом сохранения,
// потом клики; переводим всё в "очки спроса" в пересчёте на сообщения:
// 1 сообщение = 4 сохранения = 100 кликов.
export const HEAT_WEIGHTS = { message: 1, save: 0.25, click: 0.01 } as const;

// Очки делим на дни с публикации — иначе объявление, которое висит месяц,
// всегда выглядело бы "горячее" свежего. Минимальные очки отсекают шум
// первого дня (одно сообщение через час после публикации — ещё не тренд).
// Горячее: от 1 очка (сообщение, 4 сохранения или 100 кликов) и ~сообщение
// раз в два дня; тёплое: от полуочка и 0,2 в день.
const HOT = { perDay: 0.5, minScore: 1 };
const WARM = { perDay: 0.2, minScore: 0.5 };
const DAY = 86400000;

// Сумма за всё время по снимкам счётчика (по возрастанию времени): первое
// значение + все приросты между снимками. Facebook может считать за скользящее
// окно, тогда старые дни "выпадают" и счётчик падает — уменьшения игнорируем,
// чтобы ранее набранное не терялось. null (счётчика в снимке не было) пропускаем.
export function totalOverTime(values: (number | null | undefined)[]): number {
  let total = 0;
  let prev: number | null = null;
  for (const v of values) {
    if (v === null || v === undefined) continue;
    total += prev === null ? v : Math.max(0, v - prev);
    prev = v;
  }
  return total;
}

export type FbTotals = { clicks: number; saves: number; messages: number };

export function fbTotals(snaps: { clicks: number; saves: number | null; messages: number | null }[]): FbTotals {
  return {
    clicks: totalOverTime(snaps.map((s) => s.clicks)),
    saves: totalOverTime(snaps.map((s) => s.saves)),
    messages: totalOverTime(snaps.map((s) => s.messages)),
  };
}

// Моменты появления сообщений по снимкам Messages: значение первого снимка
// засчитываем на его время, дальше — каждый прирост на время своего снимка.
// Это та же сумма за всё время, что и totalOverTime, только разложенная по датам.
export function messageTimeline(snaps: { messages: number | null; observedAt: Date }[]): Date[] {
  const out: Date[] = [];
  let prev: number | null = null;
  for (const s of snaps) {
    if (s.messages === null) continue;
    const added = prev === null ? s.messages : Math.max(0, s.messages - prev);
    for (let i = 0; i < added; i++) out.push(s.observedAt);
    prev = s.messages;
  }
  return out;
}

export type HeatLevel = "hot" | "warm" | "cold";
export type Heat = { level: HeatLevel; score: number; perDay: number; days: number; messages: number; saves: number; clicks: number };

export function computeHeat(
  stats: { messages: number; saves: number; clicks: number },
  since: Date,
  now: number = Date.now()
): Heat {
  const score = stats.messages * HEAT_WEIGHTS.message + stats.saves * HEAT_WEIGHTS.save + stats.clicks * HEAT_WEIGHTS.click;
  const days = Math.max(1, (now - +since) / DAY);
  const perDay = score / days;
  const level: HeatLevel =
    perDay >= HOT.perDay && score >= HOT.minScore ? "hot" : perDay >= WARM.perDay && score >= WARM.minScore ? "warm" : "cold";
  return { level, score: Math.round(score * 10) / 10, perDay: Math.round(perDay * 100) / 100, days: Math.round(days), ...stats };
}
