import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserIdFromApiKey } from "@/lib/auth/api-key";

// Расширение проверяет этим эндпоинтом, что его сохранённый API-ключ ещё
// действует и принадлежит тому же аккаунту, под которым пользователь сейчас
// сидит в дашборде (см. PAIR_CHECK в auction-to-marketplace/background.js).
// Возвращает только email — больше расширению знать нечего.
//
// Только ключ, без сессионной куки (в отличие от getRequestUserId): фоновый
// скрипт расширения шлёт куку дашборда вместе с запросом, и тогда whoami
// отвечал email вошедшего пользователя, а не владельца ключа — ключ от
// другого аккаунта считался "привязанным" и никогда не перевыпускался.
export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice("Bearer ".length).trim() : null;
  const userId = await getUserIdFromApiKey(token);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ email: user.email });
}
