import type { NextRequest } from "next/server";
import { getSessionUserId } from "@/lib/auth/current-user";
import { getUserIdFromApiKey } from "@/lib/auth/api-key";

// Общий резолвер личности для /api/cars* — часть роутов вызывает сам дашборд
// из браузера (есть сессионная кука), часть — расширение (куки нет, есть
// заголовок Authorization: Bearer <apiKey>, см. lib/auth/api-key.ts).
// Пробуем куку первой: она есть у большинства запросов с самого дашборда.
export async function getRequestUserId(req: NextRequest): Promise<string | null> {
  const sessionUserId = await getSessionUserId();
  if (sessionUserId) return sessionUserId;

  const auth = req.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice("Bearer ".length).trim() : null;
  return getUserIdFromApiKey(token);
}
