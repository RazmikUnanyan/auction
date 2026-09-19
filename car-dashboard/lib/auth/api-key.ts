import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";

// Персональный API-ключ — то, чем аутентифицируется расширение (у него нет
// сессионной куки дашборда, см. lib/auth/session.ts). Храним не сам ключ, а
// его хэш (тот же подход, что и с кодами входа — см. hashOtp в
// lib/auth/otp.ts): при утечке БД ключи нельзя будет использовать напрямую.
// Значит показать сырой ключ пользователю можно только один раз — сразу
// после генерации (см. app/api/settings/api-key/route.ts).
export function generateApiKey() {
  return randomBytes32Url();
}

function randomBytes32Url() {
  return randomBytes(32).toString("base64url");
}

export function hashApiKey(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function getUserIdFromApiKey(token: string | null | undefined): Promise<string | null> {
  if (!token) return null;
  const user = await prisma.user.findUnique({
    where: { apiKeyHash: hashApiKey(token) },
    select: { id: true },
  });
  return user?.id ?? null;
}
