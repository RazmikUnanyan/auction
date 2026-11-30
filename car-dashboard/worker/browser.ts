import { chromium, type Browser, type BrowserContext } from "playwright";
import { env } from "./env";
import type { BrowserProfile, ProxySettings } from "./proxy";

// One Chromium for the worker, one context per Facebook account, reused across
// that account's jobs and closed after 10 idle minutes. Each account's context
// goes out through the account's own proxy (if set) with the account's fixed
// timezone / locale / window size. No stealth plugins, no fingerprint spoofing.

export type AccountBrowserOptions = { proxy: ProxySettings | null; profile: BrowserProfile };

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

let browser: Browser | null = null;
const contexts = new Map<string, { context: BrowserContext; timer: NodeJS.Timeout | null; signature: string }>();

async function getBrowser(): Promise<Browser> {
    if (browser?.isConnected()) return browser;
    // A normal (headed) Chromium. Unless WORKER_SHOW_WINDOW=true its window sits
    // off-screen: you see it in the app's live view panel instead. The flags only
    // keep an off-screen window rendering; nothing about the browser is disguised.
    const offscreen = !env.headless && !env.showWindow;
    browser = await chromium.launch({
        headless: env.headless,
        args: [
            // Containers (Railway, Docker) often give /dev/shm only 64 MB; Chromium crashes without this.
            ...(process.platform === "linux" ? ["--disable-dev-shm-usage"] : []),
            ...(offscreen
                ? ["--window-position=-32000,-32000", "--window-size=1296,988", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"]
                : []),
        ],
    });
    browser.on("disconnected", () => {
        browser = null;
        contexts.clear();
    });
    return browser;
}

export async function newContext(opts: AccountBrowserOptions, storageState?: StorageState): Promise<BrowserContext> {
    const b = await getBrowser();
    return b.newContext({
        storageState,
        viewport: opts.profile.viewport,
        locale: opts.profile.locale,
        timezoneId: opts.profile.timezoneId,
        proxy: opts.proxy ?? undefined,
    });
}

function signatureOf(opts: AccountBrowserOptions): string {
    return JSON.stringify([opts.proxy?.server ?? null, opts.proxy?.username ?? null, opts.profile]);
}

// Reused context for an account (jobs of one account run strictly one at a time).
// A changed proxy or profile opens a fresh context.
export async function accountContext(userId: string, storageState: StorageState, opts: AccountBrowserOptions): Promise<BrowserContext> {
    const signature = signatureOf(opts);
    const entry = contexts.get(userId);
    if (entry && entry.signature === signature) {
        if (entry.timer) clearTimeout(entry.timer);
        entry.timer = null;
        return entry.context;
    }
    if (entry) await closeAccountContext(userId);
    const context = await newContext(opts, storageState);
    context.on("close", () => {
        if (contexts.get(userId)?.context === context) contexts.delete(userId);
    });
    contexts.set(userId, { context, timer: null, signature });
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
