import { chromium, type Browser, type BrowserContext } from "playwright";
import { env } from "./env";

// One Chromium for the worker, one context per Facebook account, reused across
// that account's jobs and closed after 10 idle minutes. No stealth plugins, no
// fingerprint tricks: a plain Chromium in the user's own session.

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

let browser: Browser | null = null;
const contexts = new Map<string, { context: BrowserContext; timer: NodeJS.Timeout | null }>();

async function getBrowser(): Promise<Browser> {
    if (browser?.isConnected()) return browser;
    browser = await chromium.launch({ headless: env.headless });
    browser.on("disconnected", () => {
        browser = null;
        contexts.clear();
    });
    return browser;
}

export async function newContext(storageState?: StorageState): Promise<BrowserContext> {
    const b = await getBrowser();
    return b.newContext({
        storageState,
        viewport: { width: 1280, height: 900 },
        locale: "en-US",
    });
}

// Reused context for an account (jobs of one account run strictly one at a time).
export async function accountContext(userId: string, storageState: StorageState): Promise<BrowserContext> {
    const entry = contexts.get(userId);
    if (entry) {
        if (entry.timer) clearTimeout(entry.timer);
        entry.timer = null;
        return entry.context;
    }
    const context = await newContext(storageState);
    context.on("close", () => contexts.delete(userId));
    contexts.set(userId, { context, timer: null });
    return context;
}

// Call after a job: schedules the idle close.
export function releaseAccountContext(userId: string) {
    const entry = contexts.get(userId);
    if (!entry) return;
    entry.timer = setTimeout(() => void closeAccountContext(userId), env.contextIdleMs);
}

export async function closeAccountContext(userId: string) {
    const entry = contexts.get(userId);
    if (!entry) return;
    contexts.delete(userId);
    if (entry.timer) clearTimeout(entry.timer);
    await entry.context.close().catch(() => undefined);
}

export async function closeBrowser() {
    for (const userId of [...contexts.keys()]) await closeAccountContext(userId);
    await browser?.close().catch(() => undefined);
    browser = null;
}

export type { StorageState };
