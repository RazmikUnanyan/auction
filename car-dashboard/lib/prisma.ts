import { PrismaClient } from "@prisma/client";

// В dev-режиме Next.js перезагружает модули при каждом изменении файла —
// без этого синглтона каждый раз создавался бы новый PrismaClient и быстро
// кончались бы подключения к базе.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
