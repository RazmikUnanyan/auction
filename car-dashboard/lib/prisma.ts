import { PrismaClient } from "@prisma/client";

// В dev-режиме Next.js перезагружает модули при каждом изменении файла —
// без этого синглтона каждый раз создавался бы новый PrismaClient и быстро
// кончались бы подключения к базе.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Без лимита Prisma открывает до 2 × ядер + 1 подключений на каждый экземпляр
// функции Vercel; у базы лимит 45 на всех (сайт + бот), и при нескольких тёплых
// экземплярах сайт ловил "too many connections". Прямой postgres:// URL
// ограничиваем; prisma+postgres:// (Accelerate) пулится сам.
function databaseUrl(): string | undefined {
  const url = process.env.PRISMA_DATABASE_URL;
  if (!url || !/^postgres(ql)?:\/\//.test(url) || /[?&]connection_limit=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}connection_limit=3&pool_timeout=20`;
}

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ datasourceUrl: databaseUrl() });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
