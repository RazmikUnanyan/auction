import { del, list } from "@vercel/blob";
import { env } from "./env";

// Screenshots are evidence for a short while only: deleted after 14 days,
// from Vercel Blob (fb/shots/).

const KEEP_MS = 14 * 86_400_000;

export async function cleanupScreenshots(now: Date = new Date()): Promise<number> {
    const cutoff = now.getTime() - KEEP_MS;
    let removed = 0;

    if (env.blobToken) {
        let cursor: string | undefined;
        do {
            const page = await list({ prefix: "fb/shots/", cursor, limit: 1000, token: env.blobToken });
            const old = page.blobs.filter((b) => b.uploadedAt.getTime() < cutoff).map((b) => b.url);
            if (old.length) {
                await del(old, { token: env.blobToken });
                removed += old.length;
            }
            cursor = page.hasMore ? page.cursor : undefined;
        } while (cursor);
    }
    return removed;
}
