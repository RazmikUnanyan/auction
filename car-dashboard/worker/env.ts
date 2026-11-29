import { existsSync } from "node:fs";
import { hostname } from "node:os";

// Worker configuration. Locally it reads car-dashboard/.env.local and .env
// (values already in the environment win, .env.local before .env).
for (const file of [".env.local", ".env"]) {
    if (existsSync(file)) process.loadEnvFile(file);
}

function num(name: string, fallback: number): number {
    const n = Number(process.env[name]);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

function required(name: string, value: string | undefined): string {
    if (!value) throw new Error(`${name} is not set. See README.md → "Facebook module" → "Run locally".`);
    return value;
}

export const env = {
    // Direct (not pooled) Postgres URL: FOR UPDATE SKIP LOCKED needs a real session.
    databaseUrl: required("DATABASE_URL (or PRISMA_DATABASE_URL)", process.env.DATABASE_URL || process.env.PRISMA_DATABASE_URL),
    sessionKeyHex: process.env.FB_SESSION_KEY ?? "",
    blobToken: process.env.BLOB_READ_WRITE_TOKEN || undefined,
    headless: process.env.WORKER_HEADLESS === "true",
    // The bot's browser is shown inside the app (live view panel), so its own
    // window is kept off-screen. WORKER_SHOW_WINDOW=true shows it on the desktop.
    showWindow: process.env.WORKER_SHOW_WINDOW === "true",
    livePort: num("WORKER_LIVE_PORT", 3101),
    // 127.0.0.1 locally. On a server 0.0.0.0 behind the HTTPS proxy (Caddy);
    // then WORKER_SECRET is mandatory (checked at start).
    liveHost: process.env.WORKER_LIVE_HOST || "127.0.0.1",
    // Servers: an account without its own proxy never reaches Facebook.
    requireProxy: process.env.WORKER_REQUIRE_PROXY === "true",
    workerSecret: process.env.WORKER_SECRET ?? "",
    pollMs: num("WORKER_POLL_MS", 3000),
    // Stable across restarts, so a restarted worker can release its own stuck jobs.
    workerId: process.env.WORKER_ID || `worker-${hostname()}`,
    maxPostsPerHour: num("FB_MAX_POSTS_PER_HOUR", 6),
    contextIdleMs: 10 * 60 * 1000,
    staleJobMs: 20 * 60 * 1000,
    loginTimeoutMs: num("WORKER_LOGIN_TIMEOUT_MS", 10 * 60 * 1000),
};
