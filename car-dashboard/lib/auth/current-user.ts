import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE, verifySessionValue } from "@/lib/auth/session";

// Отдельный файл от session.ts, а не добавка туда: session.ts используется и
// в proxy.ts (middleware, Edge Runtime), где нет ни next/headers cookies(),
// ни доступа к Prisma — не хотим тянуть эти импорты в edge-бандл.
export async function getSessionUserId(): Promise<string | null> {
  const store = await cookies();
  const session = await verifySessionValue(store.get(SESSION_COOKIE)?.value);
  return session?.userId ?? null;
}

export async function getCurrentUser() {
  const userId = await getSessionUserId();
  if (!userId) return null;
  return prisma.user.findUnique({ where: { id: userId } });
}
