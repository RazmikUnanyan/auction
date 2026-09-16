import { prisma } from "@/lib/prisma";

function startOfUtcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

// Отмечает, что userId был активен сегодня — не чаще одной строки в день на
// пользователя благодаря @@unique([userId, day]) в UserActivity, поэтому
// безопасно звать на каждый рендер layout.tsx у залогиненного юзера: после
// первого раза за день это просто no-op upsert.
export async function touchUserActivity(userId: string) {
  const day = startOfUtcDay(new Date());
  await prisma.userActivity.upsert({
    where: { userId_day: { userId, day } },
    update: {},
    create: { userId, day },
  });
}
