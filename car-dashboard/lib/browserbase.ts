import Browserbase from "@browserbasehq/sdk";
import { prisma } from "@/lib/prisma";
import { SESSION_TIMEOUT_SEC } from "@/lib/config";

// Browserbase: managed cloud Chromium. Server only — the API key never reaches
// the browser and is never logged.
//
// Every user has exactly one Browserbase Context (cookies, logins, local
// storage). It is created on the first run and reused by every session after
// that, with persist: true so changes are saved back when a session ends.

export class BrowserbaseConfigError extends Error {}

function credentials(): { apiKey: string; projectId: string } {
    const apiKey = process.env.BROWSERBASE_API_KEY;
    const projectId = process.env.BROWSERBASE_PROJECT_ID;
    if (!apiKey || !projectId) throw new BrowserbaseConfigError("The cloud browser isn't configured: BROWSERBASE_API_KEY and BROWSERBASE_PROJECT_ID are missing.");
    return { apiKey, projectId };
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
    const ctx = await bb().contexts.create({ projectId: credentials().projectId });
    // Two first runs at once: the unique userId keeps one row; the loser's
    // fresh (empty) Browserbase context is simply unused.
    const row = await prisma.browserContext.upsert({ where: { userId }, update: {}, create: { userId, contextId: ctx.id } });
    return row.contextId;
}

export async function createSession(userId: string, opts?: { proxies?: boolean }): Promise<{ sessionId: string; connectUrl: string }> {
    const contextId = await getOrCreateContext(userId);
    const session = await bb().sessions.create({
        projectId: credentials().projectId,
        keepAlive: true,
        api_timeout: SESSION_TIMEOUT_SEC,
        browserSettings: { context: { id: contextId, persist: true } },
        // Proxy traffic is billed per GB: only when the user asked for it.
        proxies: opts?.proxies ?? false,
        userMetadata: { app: "auction-flip", user: userId },
    });
    return { sessionId: session.id, connectUrl: session.connectUrl };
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

// Ends a keepAlive session (idempotent: an ended session is fine).
export async function releaseSession(sessionId: string): Promise<void> {
    try {
        await bb().sessions.update(sessionId, { projectId: credentials().projectId, status: "REQUEST_RELEASE" });
    } catch {
        // already completed / timed out
    }
}
