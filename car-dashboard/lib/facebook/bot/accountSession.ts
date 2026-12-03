import type { BrowserContext, Page } from "playwright-core";
import { prisma as db } from "@/lib/prisma";
import { applyBrowserProfile, connectCdp, createManualSession, releaseSession } from "@/lib/browserbase";
import { CheckpointError, NeedsLoginError } from "./errors";
import { detectSessionState } from "./session";
import { guardedGoto, installUrlGuard, type GuardContext } from "./urlGuard";
import { takeScreenshot } from "./screenshots";

// Opens a guarded page in the user's cloud browser: a Browserbase session in
// the user's own context, where they logged in to Facebook themselves
// (Connect Facebook). Every handler starts here, so the session/checkpoint
// checks are uniform. The session id goes to FbJob.lockedBy: the app shows its
// live view in the bot panel (view only).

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
    const account = await db.fbAccount.findUnique({ where: { userId }, select: { status: true } });
    if (account?.status !== "connected") throw new NeedsLoginError("Facebook is not connected");

    const { sessionId, profile } = await createManualSession(userId);
    let closed = false;
    const end = async () => {
        if (closed) return;
        closed = true;
        await releaseSession(sessionId); // saves the context (cookies) back
    };
    try {
        await db.fbJob.update({ where: { id: jobId }, data: { lockedBy: sessionId } });
        const { browser, context } = await connectCdp(sessionId);
        const page = context.pages()[0] ?? (await context.newPage());
        // The account's time zone and locale, before anything opens Facebook.
        await applyBrowserProfile(context, profile);
        const guard = await installUrlGuard(page, ctx);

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
                await browser.close().catch(() => undefined);
                await end();
            },
        };
    } catch (e) {
        await end();
        throw e;
    }
}

export function humanPause(minMs: number, maxMs: number): Promise<void> {
    return new Promise((r) => setTimeout(r, minMs + Math.random() * (maxMs - minMs)));
}
