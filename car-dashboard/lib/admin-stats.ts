// Аналитика по пользователям для /admin (доступ только ADMIN_EMAIL, см.
// lib/auth/admin.ts). Источники: User.createdAt (регистрации) и
// UserActivity.day (см. lib/auth/activity.ts) — по одной записи на юзера в
// календарный день UTC, из неё считаются DAU/WAU/MAU/YAU и время-ряды.
//
// Два запроса в БД (весь список юзеров + активность за последний год),
// остальное — группировка в JS. Для внутреннего инструмента с небольшим
// числом пользователей это проще и надёжнее, чем городить raw SQL с
// date_trunc под конкретную СУБД.
import { prisma } from "@/lib/prisma";

function startOfUtcDay(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
function daysAgo(n: number, from: Date) {
  return new Date(from.getTime() - n * 24 * 60 * 60 * 1000);
}
function startOfUtcMonth(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}
function startOfUtcYear(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
}
function dayKey(d: Date) {
  return startOfUtcDay(d).toISOString().slice(0, 10);
}
function monthKey(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function buildDailySeries(dates: Date[], days: number, today: Date) {
  const counts = new Map<string, number>();
  for (const d of dates) counts.set(dayKey(d), (counts.get(dayKey(d)) ?? 0) + 1);
  const series: { date: string; count: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = dayKey(daysAgo(i, today));
    series.push({ date: key, count: counts.get(key) ?? 0 });
  }
  return series;
}

function buildMonthlySeries(dates: Date[], months: number, now: Date) {
  const counts = new Map<string, number>();
  for (const d of dates) {
    const k = monthKey(d);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const series: { month: string; count: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = monthKey(d);
    series.push({ month: key, count: counts.get(key) ?? 0 });
  }
  return series;
}

function pct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return (numerator / denominator) * 100;
}

export interface AdminUserStats {
  totalUsers: number;
  signups: { day: number; week: number; month: number; year: number };
  actives: { day: number; week: number; month: number; year: number };
  signupsSeries: { date: string; count: number }[]; // последние 30 дней, дни без регистраций = 0
  activesSeries: { date: string; count: number }[]; // последние 30 дней (DAU по дням)
  signupsMonthly: { month: string; count: number }[]; // последние 12 месяцев
  vc: {
    dauMauPct: number | null; // "стикинес" — как часто MAU-юзеры возвращаются день в день
    wauMauPct: number | null;
    signupGrowthWoWPct: number | null; // рост регистраций неделя к неделе
    signupGrowthMoMPct: number | null; // рост регистраций 30 дней к предыдущим 30
    retention30dPct: number | null; // из тех, кто зарегался 30-60 дней назад — % ещё живых (активных за последние 30 дней)
    avgActiveDaysPerActiveUser30d: number | null; // сколько дней из 30 в среднем заходит активный юзер — глубина вовлечённости
  };
}

export async function getAdminUserStats(): Promise<AdminUserStats> {
  const now = new Date();
  const today = startOfUtcDay(now);
  const weekStart = daysAgo(7, today);
  const monthStart = startOfUtcMonth(now);
  const yearStart = startOfUtcYear(now);
  const last30 = daysAgo(30, today);
  const last60 = daysAgo(60, today);
  const last365 = daysAgo(365, today);

  const [users, activity] = await Promise.all([
    prisma.user.findMany({ select: { id: true, createdAt: true } }),
    prisma.userActivity.findMany({
      where: { day: { gte: last365 } },
      select: { userId: true, day: true },
    }),
  ]);

  const signups = {
    day: users.filter((u) => u.createdAt >= today).length,
    week: users.filter((u) => u.createdAt >= weekStart).length,
    month: users.filter((u) => u.createdAt >= monthStart).length,
    year: users.filter((u) => u.createdAt >= yearStart).length,
  };

  function distinctActiveSince(since: Date): Set<string> {
    const set = new Set<string>();
    for (const a of activity) if (a.day >= since) set.add(a.userId);
    return set;
  }
  const dau = distinctActiveSince(today);
  const wau = distinctActiveSince(weekStart);
  const mau = distinctActiveSince(monthStart);
  const yau = distinctActiveSince(yearStart);
  const actives = { day: dau.size, week: wau.size, month: mau.size, year: yau.size };

  const signupsSeries = buildDailySeries(
    users.map((u) => u.createdAt).filter((d) => d >= last30),
    30,
    today
  );
  const activesSeries = buildDailySeries(
    activity.filter((a) => a.day >= last30).map((a) => a.day),
    30,
    today
  );
  const signupsMonthly = buildMonthlySeries(users.map((u) => u.createdAt), 12, now);

  // MAU для DAU/MAU и WAU/MAU считаем как "активны хоть раз за последние 30
  // дней" (скользящее окно) — устойчивее к тому, в какой день месяца сейчас,
  // чем календарный месяц.
  const rolling30Mau = distinctActiveSince(last30);
  const rolling30Dau = distinctActiveSince(today);
  const rolling30Wau = distinctActiveSince(weekStart);

  const signupsLast7 = users.filter((u) => u.createdAt >= weekStart).length;
  const signupsPrev7 = users.filter((u) => u.createdAt >= daysAgo(14, today) && u.createdAt < weekStart).length;
  const signupsLast30 = users.filter((u) => u.createdAt >= last30).length;
  const signupsPrev30 = users.filter((u) => u.createdAt >= last60 && u.createdAt < last30).length;

  // Ретеншн: те, кто зарегался 30-60 дней назад (успели "отлежаться" месяц),
  // и доля из них, кто хоть раз заходил за последние 30 дней — то есть не
  // ушёл насовсем в первый же месяц.
  const cohort3060 = users.filter((u) => u.createdAt >= last60 && u.createdAt < last30);
  const retainedFromCohort = cohort3060.filter((u) => rolling30Mau.has(u.id)).length;

  const activityLast30 = activity.filter((a) => a.day >= last30);

  return {
    totalUsers: users.length,
    signups,
    actives,
    signupsSeries,
    activesSeries,
    signupsMonthly,
    vc: {
      dauMauPct: pct(rolling30Dau.size, rolling30Mau.size),
      wauMauPct: pct(rolling30Wau.size, rolling30Mau.size),
      signupGrowthWoWPct: signupsPrev7 > 0 ? pct(signupsLast7 - signupsPrev7, signupsPrev7) : null,
      signupGrowthMoMPct: signupsPrev30 > 0 ? pct(signupsLast30 - signupsPrev30, signupsPrev30) : null,
      retention30dPct: cohort3060.length > 0 ? pct(retainedFromCohort, cohort3060.length) : null,
      avgActiveDaysPerActiveUser30d: rolling30Mau.size > 0 ? activityLast30.length / rolling30Mau.size : null,
    },
  };
}
