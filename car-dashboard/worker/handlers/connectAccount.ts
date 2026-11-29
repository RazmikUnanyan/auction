import type { BrowserContext, Page } from "playwright";
import { db } from "../db";
import { env } from "../env";
import { decryptJson, encryptJson, parseKey, SessionKeyError } from "../crypto";
import { CancelledError, JobError } from "../errors";
import { closeAccountContext, newContext, type StorageState } from "../browser";
import { loadAccountBrowserOptions } from "../accountBrowser";
import { detectSessionState } from "../session";
import { guardedGoto, type GuardContext } from "../urlGuard";
import { URLS } from "../selectors";
import { attachLive, detachLive } from "../liveView";
import type { Handler } from "./types";

// "Connect Facebook", local version of the noVNC session: opens a visible
// Chromium window on facebook.com/login. The USER types the login and password
// and resolves any 2FA/checkpoint themselves — the bot never touches the form,
// and the password never reaches us. The worker only watches for the logged-in
// cookie, then saves the encrypted storageState and closes the window.
// If a session already exists (e.g. after a checkpoint), it is reopened so the
// user can resolve the check in place ("Open session to resolve").

const CTX: GuardContext = { jobType: "connect_account", ownListingIds: [], enabledGroupFbIds: [] };

function activePage(context: BrowserContext): Page | null {
    const pages = context.pages().filter((p) => !p.isClosed());
    return pages[pages.length - 1] ?? null;
}

export const connectAccount: Handler = async ({ job, progress }) => {
    let key: Buffer;
    try {
        key = parseKey(env.sessionKeyHex);
    } catch (e) {
        throw new JobError("The worker is missing FB_SESSION_KEY. Add it to .env and restart the worker.", e instanceof SessionKeyError ? e.message : String(e));
    }

    const account = await db.fbAccount.findUnique({ where: { userId: job.userId } });
    let existing: StorageState | undefined;
    if (account?.storageStateEnc) {
        try {
            existing = decryptJson<StorageState>(account.storageStateEnc, key);
        } catch {
            existing = undefined; // key changed or data corrupted: start a fresh login
        }
    }

    // One browser context per account: drop the cached one before opening the login window.
    await closeAccountContext(job.userId);
    // The same proxy and browser parameters as every later job of this account.
    const context = await newContext(await loadAccountBrowserOptions(job.userId), existing);
    let closedByUser = false;
    context.on("close", () => {
        closedByUser = true;
    });

    try {
        const page = await context.newPage();
        await attachLive(job.userId, page, { interactive: true, label: "connect_account" });
        await guardedGoto(page, existing ? URLS.home : URLS.login, CTX);
        await progress({ step: "waiting_login", percent: 30, message: "Log in to Facebook in the bot browser panel." });

        const deadline = Date.now() + env.loginTimeoutMs;
        let loggedInChecks = 0;
        let lastStep = "waiting_login";
        while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 2000));
            const current = activePage(context);
            if (closedByUser || !current) {
                throw new JobError("The login window was closed before you finished. Click “Connect Facebook” to try again.", "Login window closed");
            }
            await attachLive(job.userId, current, { interactive: true, label: "connect_account" });
            const fresh = await db.fbJob.findUnique({ where: { id: job.id }, select: { status: true } });
            if (fresh?.status === "cancelled") throw new CancelledError();
            const state = await detectSessionState(current, context);
            if (state === "checkpoint") {
                loggedInChecks = 0;
                if (lastStep !== "checkpoint") {
                    lastStep = "checkpoint";
                    await progress({ step: "checkpoint", percent: 50, message: "Facebook asks you to confirm it's you. Finish it in the bot browser panel." });
                }
                continue;
            }
            if (state === "logged_in") {
                // Two checks in a row: Facebook may still redirect to a confirmation step.
                if (++loggedInChecks < 2) continue;
                await progress({ step: "saving", percent: 90, message: "Logged in. Saving the session…" });
                const storageState = await context.storageState();
                await db.fbAccount.upsert({
                    where: { userId: job.userId },
                    update: { storageStateEnc: encryptJson(storageState, key), status: "connected", statusReason: null, checkpointShotUrl: null, lastVerifiedAt: new Date() },
                    create: { userId: job.userId, storageStateEnc: encryptJson(storageState, key), status: "connected", lastVerifiedAt: new Date() },
                });
                return { message: "Facebook connected." };
            }
            loggedInChecks = 0;
            if (lastStep !== "waiting_login") {
                lastStep = "waiting_login";
                await progress({ step: "waiting_login", percent: 30, message: "Log in to Facebook in the bot browser panel." });
            }
        }
        throw new JobError("Login wasn't finished within 10 minutes. Click “Connect Facebook” to try again.", "Login timeout");
    } finally {
        await detachLive(job.userId);
        await context.close().catch(() => undefined);
    }
};
