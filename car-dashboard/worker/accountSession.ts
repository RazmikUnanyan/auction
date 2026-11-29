import type { BrowserContext, Page } from "playwright";
import { db } from "./db";
import { env } from "./env";
import { decryptJson, parseKey } from "./crypto";
import { accountContext, type StorageState } from "./browser";
import { loadAccountBrowserOptions } from "./accountBrowser";
import { CheckpointError, NeedsLoginError } from "./errors";
import { detectSessionState } from "./session";
import { guardedGoto, installUrlGuard, type GuardContext } from "./urlGuard";
import { takeScreenshot } from "./screenshots";
import { attachLive, detachLive } from "./liveView";

// Opens a guarded page in the account's saved session. Every handler except
// connect_account starts here, so the session/checkpoint checks are uniform.

export type GuardedSession = {
    context: BrowserContext;
    page: Page;
    guard: Awaited<ReturnType<typeof installUrlGuard>>;
    // Navigates (allowlist-checked) and stops on login/checkpoint pages.
    goto: (url: string) => Promise<void>;
    // Throws if the page is a login form or a checkpoint.
    assertSession: () => Promise<void>;
    shot: (label: string) => Promise<string | null>;
    close: () => Promise<void>;
};

export async function openGuardedSession(userId: string, jobId: string, ctx: GuardContext): Promise<GuardedSession> {
    const account = await db.fbAccount.findUnique({ where: { userId }, select: { storageStateEnc: true } });
    if (!account?.storageStateEnc) throw new NeedsLoginError("No stored session");
    let state: StorageState;
    try {
        state = decryptJson<StorageState>(account.storageStateEnc, parseKey(env.sessionKeyHex));
    } catch {
        throw new NeedsLoginError("Stored session can't be decrypted (FB_SESSION_KEY changed?)");
    }

    const context = await accountContext(userId, state, await loadAccountBrowserOptions(userId));
    const page = await context.newPage();
    const guard = await installUrlGuard(page, ctx);
    // View only: the user watches, the bot works.
    await attachLive(userId, page, { interactive: false, label: ctx.jobType });

    const shot = (label: string) => takeScreenshot(page, userId, jobId, label);
    const assertSession = async () => {
        guard.check();
        const s = await detectSessionState(page, context);
        if (s === "checkpoint") {
            const url = await shot("checkpoint");
            await db.fbAccount.update({ where: { userId }, data: { checkpointShotUrl: url } }).catch(() => undefined);
            throw new CheckpointError();
        }
        if (s === "logged_out") throw new NeedsLoginError();
    };

    return {
        context,
        page,
        guard,
        shot,
        assertSession,
        async goto(url) {
            await guardedGoto(page, url, ctx);
            await page.waitForLoadState("domcontentloaded");
            await humanPause(900, 1800);
            await assertSession();
        },
        async close() {
            await detachLive(userId);
            await page.close().catch(() => undefined);
        },
    };
}

export function humanPause(minMs: number, maxMs: number): Promise<void> {
    return new Promise((r) => setTimeout(r, minMs + Math.random() * (maxMs - minMs)));
}

