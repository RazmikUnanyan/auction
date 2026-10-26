import { prisma } from "@/lib/prisma";

// Сопоставление тредов из входящих Marketplace с машинами дашборда.
// Заголовок объявления, которое создаёт fb-fill.js, — "<год> <марка> <модель>"
// (Facebook собирает его из полей формы), поэтому матчим по нему.

export type InboxThread = {
  threadId: string;
  buyerName?: string | null;
  listingTitle?: string | null;
  lastMessage?: string | null;
  lastMessageAt?: string | null;
};

type MatchableCar = { id: string; year: string | null; make: string | null; model: string | null; status: string };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Возвращает id машины, только если совпадение однозначное. Заголовок должен
// содержать год, марку и слова модели — в любом порядке и с любыми добавками
// ("2015 Chevrolet Suburban LT · 120K miles" подходит). Если под заголовок
// подходит несколько машин (две одинаковые Camry) — считаем тред неоднозначным
// и не привязываем, чтобы не приписать спрос не той машине; сначала пробуем
// сузить до опубликованных (listed/testing) — неопубликованные машины покупатели видеть не могут.
export function matchCarByTitle(title: string, cars: MatchableCar[]): { carId: string | null; ambiguous: boolean } {
  const words = new Set(norm(title).split(" ").filter(Boolean));
  const hits = cars.filter((c) => {
    if (!c.year || !c.make || !c.model) return false;
    return norm(`${c.year} ${c.make} ${c.model}`).split(" ").filter(Boolean).every((w) => words.has(w));
  });
  const listed = hits.filter((c) => c.status === "listed" || c.status === "testing");
  const pool = listed.length ? listed : hits;
  if (pool.length === 1) return { carId: pool[0].id, ambiguous: false };
  return { carId: null, ambiguous: pool.length > 1 };
}

// Покупателей храним только как инициалы ("John Smith" -> "J.S.") — полные
// имена не нужны для оценки спроса и в базу попадать не должны. Применяется и
// в расширении, и здесь (на случай старой версии расширения).
export function toInitials(name: string | null | undefined): string | null {
  if (!name) return null;
  const letters = name
    .trim()
    .split(/\s+/)
    .map((w) => Array.from(w.replace(/^[^\p{L}\p{N}]+/u, ""))[0])
    .filter(Boolean)
    .slice(0, 2)
    .map((c) => c.toUpperCase());
  return letters.length ? letters.join(".") + "." : null;
}

// "$12,500" / "12500" / 12500 -> 12500; всё нечисловое -> null.
export function parsePrice(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n) : null;
}

// Пишет снимок цены с Facebook, только если она отличается от предыдущей.
// Отправной точкой служит целевая цена из анализа (Car.aiTargetPrice) — по ней
// машина выставляется, поэтому пока цена на Facebook равна ей, снимок не нужен (см.
// baseline в GET /api/cars/[id]/fb-demand). Возвращает true, если запись создана.
export async function recordFbPrice(userId: string, carId: string, price: number): Promise<boolean> {
  const [last, car] = await Promise.all([
    prisma.fbPriceSnapshot.findFirst({ where: { carId, userId }, orderBy: { observedAt: "desc" }, select: { price: true } }),
    prisma.car.findFirst({ where: { id: carId, userId }, select: { aiTargetPrice: true } }),
  ]);
  const previous = last ? last.price : parsePrice(car?.aiTargetPrice);
  if (previous === price) return false;
  await prisma.fbPriceSnapshot.create({ data: { userId, carId, price, source: "extension" } });
  return true;
}

export type FbStats = { clicks: number; saves: number | null; messages: number | null };

// Счётчик со страницы Listings -> целое число или null, если его нет/мусор.
export function parseCount(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 10_000_000 ? Math.round(v) : null;
}

// Снимок Clicks / Saves / Messages (см. FbClickSnapshot). Пишем, если что-то
// изменилось или прошло 3+ часа с прошлой записи. Возвращает true, если записали.
export async function recordFbStats(userId: string, carId: string, stats: FbStats): Promise<boolean> {
  const last = await prisma.fbClickSnapshot.findFirst({ where: { carId, userId }, orderBy: { observedAt: "desc" }, select: { clicks: true, saves: true, messages: true, observedAt: true } });
  const same = last && last.clicks === stats.clicks && last.saves === stats.saves && last.messages === stats.messages;
  if (same && Date.now() - +last.observedAt < 3 * 3600 * 1000) return false;
  await prisma.fbClickSnapshot.create({ data: { userId, carId, ...stats } });
  return true;
}
