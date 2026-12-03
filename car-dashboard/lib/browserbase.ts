import Browserbase from "@browserbasehq/sdk";
import { prisma } from "@/lib/prisma";
import type { BrowserContext, Page } from "playwright-core";
import { BROWSER_VIEWPORT, SESSION_TIMEOUT_SEC } from "@/lib/config";
import { resolveSessionNetwork, type BrowserProfile } from "@/lib/facebook/proxy";

// Browserbase: managed cloud Chromium. Server only — the API key never reaches
// the browser and is never logged.
//
// Every user has exactly one Browserbase Context (cookies, logins, local
// storage). It is created on the first run and reused by every session after
// that, with persist: true so changes are saved back when a session ends.

export class BrowserbaseConfigError extends Error {}

// The API key alone identifies the Browserbase project (no project id needed).
function credentials(): { apiKey: string } {
    const apiKey = process.env.BROWSERBASE_API_KEY;
    if (!apiKey) throw new BrowserbaseConfigError("The cloud browser isn't configured: BROWSERBASE_API_KEY is missing.");
    return { apiKey };
}

let client: Browserbase | null = null;
export function bb(): Browserbase {
    client ??= new Browserbase({ apiKey: credentials().apiKey });
    return client;
}

export function browserbaseApiKey(): string {
    return credentials().apiKey;
}

export async function getOrCreateContext(userId: string): Promise<string> {
    const existing = await prisma.browserContext.findUnique({ where: { userId } });
    if (existing) return existing.contextId;
    const ctx = await bb().contexts.create();
    // Two first runs at once: the unique userId keeps one row; the loser's
    // fresh (empty) Browserbase context is simply unused.
    const row = await prisma.browserContext.upsert({ where: { userId }, update: {}, create: { userId, contextId: ctx.id } });
    return row.contextId;
}

export async function createSession(userId: string, opts?: { proxies?: boolean }): Promise<{ sessionId: string; connectUrl: string }> {
    const contextId = await getOrCreateContext(userId);
    // The account's own proxy / residential pool and region (lib/facebook/proxy.ts).
    const net = await resolveSessionNetwork(userId, opts);
    // Created through Stagehand's launch(): Stagehand 4 drives the page through
    // its own browser extension, which must be added when the session is
    // created (a plain sessions.create() session can't run act/extract).
    // ESM-only package, hence import().
    const { browserbase } = await import("@browserbasehq/stagehand");
    const browser = await browserbase.launch({
        apiKey: credentials().apiKey,
        keepAlive: true,
        api_timeout: SESSION_TIMEOUT_SEC,
        region: net.region,
        browserSettings: { context: { id: contextId, persist: true }, viewport: { ...(net.profile?.viewport ?? BROWSER_VIEWPORT) } },
        // Proxy traffic is billed per GB: the account's own network, otherwise
        // only when the user asked for it.
        proxies: net.proxies,
        userMetadata: { app: "auction-flip", user: userId },
    });
    const sessionId = browser.sessionId;
    // keepAlive: the session keeps running after this handle lets go; the
    // agent connects to it again (lib/agent.ts).
    await browser.disconnect().catch(() => undefined);
    if (!sessionId) throw new Error("Browserbase returned no session id");
    const session = await bb().sessions.retrieve(sessionId);
    return { sessionId, connectUrl: session.connectUrl ?? "" };
}

// A session for the user to work in by hand (logging in), without Stagehand:
// it carries the no-passkey extension instead (browser-extension/), because a
// session holds only one extension. Driven with playwright-core over CDP.
// It goes online through the account's network (own proxy, residential pool
// or none) and returns the account's fixed browser profile: apply it with
// applyBrowserProfile right after connectCdp, before the first navigation.
export async function createManualSession(userId: string): Promise<{ sessionId: string; connectUrl: string; profile: BrowserProfile | null }> {
    const contextId = await getOrCreateContext(userId);
    const net = await resolveSessionNetwork(userId);
    const extensionId = process.env.BROWSERBASE_EXTENSION_ID || undefined;
    const session = await bb().sessions.create({
        keepAlive: true,
        api_timeout: SESSION_TIMEOUT_SEC,
        region: net.region,
        proxies: net.proxies,
        browserSettings: {
            context: { id: contextId, persist: true },
            viewport: { ...(net.profile?.viewport ?? BROWSER_VIEWPORT) },
            ...(extensionId ? { extensionId } : {}),
        },
        userMetadata: { app: "auction-flip", user: userId, kind: "manual" },
    });
    if (!session.connectUrl) throw new Error("Browserbase returned no connect URL");
    return { sessionId: session.id, connectUrl: session.connectUrl, profile: net.profile };
}

// Time zone and locale of the account's profile, for every tab of the
// context (Browserbase has no browser setting for them, so CDP Emulation).
// The overrides last as long as this CDP connection: call it on every
// connect, before the first navigation.
export async function applyBrowserProfile(context: BrowserContext, profile: BrowserProfile | null): Promise<void> {
    if (!profile) return;
    const apply = async (page: Page) => {
        try {
            const cdp = await context.newCDPSession(page);
            await cdp.send("Emulation.setTimezoneOverride", { timezoneId: profile.timezone });
            await cdp.send("Emulation.setLocaleOverride", { locale: profile.locale });
        } catch {
            // the tab closed meanwhile, or the override is already set
        }
    };
    context.on("page", (page) => void apply(page));
    await Promise.all(context.pages().map(apply));
}

// Connects to a running session over CDP (playwright-core). browser.close()
// only drops this connection: keepAlive sessions keep running.
export async function connectCdp(sessionId: string) {
    const session = await bb().sessions.retrieve(sessionId);
    if (!session.connectUrl || session.status !== "RUNNING") throw new Error("The browser session has ended");
    const { chromium } = await import("playwright-core");
    const browser = await chromium.connectOverCDP(session.connectUrl);
    const context = browser.contexts()[0] ?? (await browser.newContext());
    return { browser, context };
}

// Live view of the tab the agent is on (Session Live URLs API): the last
// opened page, falling back to the session-wide URL while no tab exists yet.
export async function getLiveViewUrl(sessionId: string): Promise<string | null> {
    try {
        const live = await bb().sessions.debug(sessionId);
        const page = live.pages[live.pages.length - 1];
        return page?.debuggerFullscreenUrl ?? live.debuggerFullscreenUrl ?? null;
    } catch {
        return null; // session already ended
    }
}

// Live view with the id of the tab it shows. The URL is new on every call, so
// the app swaps its iframe only when the tab changes (a new src reloads it).
export async function getLiveView(sessionId: string): Promise<{ url: string; pageId: string | null } | null> {
    try {
        const live = await bb().sessions.debug(sessionId);
        const page = live.pages[live.pages.length - 1];
        const url = page?.debuggerFullscreenUrl ?? live.debuggerFullscreenUrl;
        return url ? { url, pageId: page?.id ?? null } : null;
    } catch {
        return null; // session already ended
    }
}

// Ends a keepAlive session (idempotent: an ended session is fine).
export async function releaseSession(sessionId: string): Promise<void> {
    try {
        await bb().sessions.update(sessionId, { status: "REQUEST_RELEASE" });
    } catch {
        // already completed / timed out
    }
}
