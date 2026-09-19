import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUserId } from "@/lib/auth/current-user";
import { generateApiKey, hashApiKey } from "@/lib/auth/api-key";

// Только сессионная кука — этим эндпоинтом расширение не пользуется, ключ
// генерируется руками на странице /settings залогиненным пользователем.
export async function POST() {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const token = generateApiKey();
  await prisma.user.update({
    where: { id: userId },
    data: { apiKeyHash: hashApiKey(token) },
  });

  // Сырой ключ отдаём один-единственный раз — в базе остаётся только хэш.
  return NextResponse.json({ apiKey: token });
}
