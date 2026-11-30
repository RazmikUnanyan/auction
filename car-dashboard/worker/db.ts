import { PrismaClient } from "@prisma/client";
import { env } from "./env";

// The worker runs one job at a time: a few connections are plenty. Without a
// limit Prisma opens up to 2 × CPU cores + 1, and a big server (Railway) would
// take the whole database's connection quota away from the site.
function withConnectionLimit(url: string, limit: number): string {
    if (/[?&]connection_limit=/.test(url)) return url;
    return `${url}${url.includes("?") ? "&" : "?"}connection_limit=${limit}&pool_timeout=20`;
}

export const db = new PrismaClient({ datasourceUrl: withConnectionLimit(env.databaseUrl, 3) });
