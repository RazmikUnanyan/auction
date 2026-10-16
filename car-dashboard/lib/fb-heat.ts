// "Горячее предложение": насколько активно покупатели реагируют на объявление
// на Facebook Marketplace. Главная метрика — сообщения, потом сохранения,
// потом клики; переводим всё в "очки спроса" в пересчёте на сообщения:
// 1 сообщение = 4 сохранения = 100 кликов.
export const HEAT_WEIGHTS = { message: 1, save: 0.25, click: 0.01 } as const;

// Очки делим на дни с публикации — иначе объявление, которое висит месяц,
// всегда выглядело бы "горячее" свежего. Минимальные очки отсекают шум
// первого дня (одно сообщение через час после публикации — ещё не тренд).
const HOT = { perDay: 0.5, minScore: 2 }; // ~сообщение раз в два дня
const WARM = { perDay: 0.2, minScore: 1 };
const DAY = 86400000;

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
