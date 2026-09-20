import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";

// Расширение проверяет этим эндпоинтом, что его сохранённый API-ключ ещё
// действует и принадлежит тому же аккаунту, под которым пользователь сейчас
// сидит в дашборде (см. PAIR_CHECK в auction-to-marketplace/background.js).
// Возвращает только email — больше расширению знать нечего.
export async function GET(req: NextRequest) {
  const userId = await getRequestUserId(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ email: user.email });
}
