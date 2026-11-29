import { readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { del, list } from "@vercel/blob";
import { env } from "./env";

// Screenshots are evidence for a short while only: deleted after 14 days,
// both from Vercel Blob (fb/shots/) and from the local fallback worker/.shots/.

const KEEP_MS = 14 * 86_400_000;

export async function cleanupScreenshots(now: Date = new Date()): Promise<number> {
    const cutoff = now.getTime() - KEEP_MS;
    let removed = 0;

    const dir = join(process.cwd(), "worker", ".shots");
    try {
        for (const name of readdirSync(dir)) {
            const file = join(dir, name);
            if (statSync(file).mtimeMs < cutoff) {
                unlinkSync(file);
                removed++;
            }
        }
    } catch {
        // no local screenshots yet
    }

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
