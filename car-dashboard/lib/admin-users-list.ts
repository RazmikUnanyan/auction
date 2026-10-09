// Список пользователей для таблицы на /admin (отдельно от агрегатной
// аналитики в lib/admin-stats.ts) — с поиском по email и постраничным
// выводом на клиенте (components/AdminUsersTable.tsx). Число пользователей
// у внутреннего инструмента небольшое, поэтому тянем всех разом одним
// запросом, а не городим серверную пагинацию.
import { prisma } from "@/lib/prisma";

export interface AdminUserRow {
  id: string;
  email: string;
  createdAt: string;
  carCount: number;
  lastActiveAt: string | null;
  // Ключ API создаётся только при автоподключении расширения к аккаунту
  // (lib/extension-bridge.ts), поэтому его наличие = расширение хотя бы раз
  // подключали. Удаление расширения ключ не стирает.
  extensionConnected: boolean;
}

export async function getAdminUsersList(): Promise<AdminUserRow[]> {
  const [users, activity] = await Promise.all([
    prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, email: true, createdAt: true, apiKeyHash: true, _count: { select: { cars: true } } },
    }),
    // UserActivity не хранит связь с User через relation (см. schema.prisma —
    // только userId), поэтому последний активный день считаем отдельным group by.
    prisma.userActivity.groupBy({ by: ["userId"], _max: { day: true } }),
  ]);

  const lastActiveMap = new Map(activity.map((a) => [a.userId, a._max.day]));

  return users.map((u) => ({
    id: u.id,
    email: u.email,
    createdAt: u.createdAt.toISOString(),
    carCount: u._count.cars,
    lastActiveAt: lastActiveMap.get(u.id)?.toISOString() ?? null,
    extensionConnected: u.apiKeyHash !== null,
  }));
}
