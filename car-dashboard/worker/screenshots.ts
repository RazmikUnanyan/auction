import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { put } from "@vercel/blob";
import type { Page } from "playwright";
import { env } from "./env";

// Viewport-only JPEG (quality 60), taken only for final results, failures and
// checkpoints. Uploaded to Vercel Blob under fb/shots/ (deleted after 14 days by
// the cleanup task, Phase 5). Without a Blob token it is kept locally in
// worker/.shots/ and no URL is stored.
export async function takeScreenshot(page: Page, userId: string, jobId: string, label: string): Promise<string | null> {
    let buf: Buffer;
    try {
        buf = await page.screenshot({ type: "jpeg", quality: 60, fullPage: false, timeout: 10_000 });
    } catch {
        return null;
    }
    const name = `${jobId}-${label}-${Date.now()}.jpg`;
    if (env.blobToken) {
        try {
            const blob = await put(`fb/shots/${userId}/${name}`, buf, { access: "public", contentType: "image/jpeg", token: env.blobToken });
            return blob.url;
        } catch (e) {
            console.warn("[worker] screenshot upload failed", e);
        }
    }
    const dir = join(process.cwd(), "worker", ".shots");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), buf);
    return null;
}
