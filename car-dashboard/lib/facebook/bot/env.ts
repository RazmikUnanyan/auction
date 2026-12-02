// Bot settings (server only). The bot runs inside the app's Vercel functions,
// in the user's cloud browser (Browserbase), one job at a time per account.

function num(name: string, fallback: number): number {
    const n = Number(process.env[name]);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const env = {
    blobToken: process.env.BLOB_READ_WRITE_TOKEN || undefined,
    maxPostsPerHour: num("FB_MAX_POSTS_PER_HOUR", 6),
    // A job still "running" after this long was cut off (function time limit):
    // it is failed so the account isn't blocked.
    staleJobMs: 8 * 60 * 1000,
};
