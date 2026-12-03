import { prisma } from "@/lib/prisma";
import { applyBrowserProfile, bb, connectCdp, createManualSession, releaseSession } from "@/lib/browserbase";
import { getOrCreateAccount } from "@/lib/facebook/account";

// "Connect Facebook" in the cloud browser: a Browserbase session in the user's
// own context opens facebook.com/login and is shown live in the app. The USER
// logs in and resolves any check there; we never touch the form. When the
// logged-in cookie (c_user) is present the account is marked connected and the
// session ends: the login stays in the user's Browserbase context (persist).
//
// Vercel functions can't wait 10 minutes, so the browser drives it: it polls
// the status (cheap: Browserbase's live URLs API, no CDP) and calls finish
// when the page looks logged in, or when the user clicks "I've logged in".

const SOURCE = "fb_connect";
const LOGIN_URL = "https://www.facebook.com/login";
const FB_URL = "https://www.facebook.com";
// Pages that are part of logging in, not a logged-in Facebook.
const NOT_LOGGED_IN = /\/(login|checkpoint|two_step_verification|two_factor|recover|authentication|confirmemail|device-based)/i;

export class CloudConnectError extends Error {}
// (The session is a plain Browserbase session with the no-passkey extension:
// Facebook's passkey request would otherwise freeze the tab, see browser-extension/.)

async function ownTask(userId: string, taskId: string) {
    const task = await prisma.browserTask.findFirst({ where: { id: taskId, userId, source: SOURCE } });
    if (!task) throw new CloudConnectError("This connection attempt wasn't found. Start again.");
    return task;
}

export async function startCloudConnect(userId: string): Promise<{ taskId: string; liveViewUrl: string | null; pageId: string | null }> {
    await getOrCreateAccount(userId);
    // One attempt at a time: end the previous one.
    const previous = await prisma.browserTask.findMany({ where: { userId, source: SOURCE, status: "running" } });
    for (const p of previous) await cancelCloudConnect(userId, p.id);

    const { sessionId, profile } = await createManualSession(userId);
    const task = await prisma.browserTask.create({ data: { userId, task: "Connect Facebook", source: SOURCE, status: "running", sessionId } });
    try {
        const { browser, context } = await connectCdp(sessionId);
        try {
            const page = context.pages()[0] ?? (await context.newPage());
            // The account's time zone and locale. They hold while this
            // connection lives: during the bot's jobs, but not while the user
            // logs in by hand in the live view (CDP overrides end with it).
            await applyBrowserProfile(context, profile);
            // Already logged in from an earlier session? Open the home page instead.
            const loggedIn = (await context.cookies(FB_URL)).some((c) => c.name === "c_user");
            await page.goto(loggedIn ? FB_URL : LOGIN_URL, { waitUntil: "domcontentloaded" });
        } finally {
            await browser.close().catch(() => undefined); // drops the connection; keepAlive keeps the session
        }
    } catch (e) {
        await failTask(task.id, sessionId, e instanceof Error ? e.message : String(e));
        throw e;
    }
    const live = await cloudConnectStatus(userId, task.id);
    return { taskId: task.id, liveViewUrl: live.liveViewUrl, pageId: live.pageId };
}

export type CloudConnectStatus = {
    status: "running" | "done" | "failed";
    liveViewUrl: string | null;
    // The tab shown: the live URL changes on every call, so the client only
    // swaps the iframe when the tab itself changes (otherwise it reloads).
    pageId: string | null;
    url: string | null;
    looksLoggedIn: boolean;
    error: string | null;
};

export async function cloudConnectStatus(userId: string, taskId: string): Promise<CloudConnectStatus> {
    const task = await ownTask(userId, taskId);
    if (task.status !== "running" || !task.sessionId) {
        return { status: task.status as CloudConnectStatus["status"], liveViewUrl: null, pageId: null, url: null, looksLoggedIn: false, error: task.error };
    }
    let url: string | null = null;
    let liveViewUrl: string | null = null;
    let pageId: string | null = null;
    try {
        const live = await bb().sessions.debug(task.sessionId);
        const page = live.pages[live.pages.length - 1];
        url = page?.url ?? null;
        pageId = page?.id ?? null;
        liveViewUrl = page?.debuggerFullscreenUrl ?? live.debuggerFullscreenUrl ?? null;
    } catch {
        await failTask(task.id, null, "The browser session ended (time limit). Click “Connect Facebook” to try again.");
        return { status: "failed", liveViewUrl: null, pageId: null, url: null, looksLoggedIn: false, error: "The browser session ended (time limit). Click “Connect Facebook” to try again." };
    }
    const looksLoggedIn = !!url && /^https:\/\/([a-z0-9-]+\.)?facebook\.com(\/|$)/i.test(url) && !NOT_LOGGED_IN.test(new URL(url).pathname);
    return { status: "running", liveViewUrl, pageId, url, looksLoggedIn, error: null };
}

// Confirms the login by cookie; on success marks the account connected and ends the session.
export async function finishCloudConnect(userId: string, taskId: string): Promise<{ connected: boolean; message: string }> {
    const task = await ownTask(userId, taskId);
    if (task.status === "done") return { connected: true, message: "Facebook connected." };
    if (task.status !== "running" || !task.sessionId) throw new CloudConnectError(task.error ?? "This attempt has ended. Start again.");

    const { browser, context } = await connectCdp(task.sessionId);
    let loggedIn = false;
    let onCheck = false;
    try {
        loggedIn = (await context.cookies(FB_URL)).some((c) => c.name === "c_user");
        const pages = context.pages();
        const url = pages.length ? pages[pages.length - 1].url() : "";
        onCheck = /\/checkpoint|two_step|two_factor/i.test(url);
    } finally {
        await browser.close().catch(() => undefined);
    }
    if (!loggedIn) return { connected: false, message: "You're not logged in yet. Finish logging in to Facebook in the window." };
    if (onCheck) return { connected: false, message: "Facebook asks you to confirm it's you. Finish the check in the window." };

    await prisma.fbAccount.update({
        where: { userId },
        data: { status: "connected", statusReason: null, checkpointShotUrl: null, lastVerifiedAt: new Date() },
    });
    await prisma.browserTask.update({ where: { id: task.id }, data: { status: "done", finishedAt: new Date() } });
    // Ending the session saves the cookies back to the user's context (persist: true).
    await releaseSession(task.sessionId);
    return { connected: true, message: "Facebook connected." };
}

export async function cancelCloudConnect(userId: string, taskId: string): Promise<void> {
    const task = await ownTask(userId, taskId);
    if (task.status !== "running") return;
    await failTask(task.id, task.sessionId, "Cancelled.");
}

async function failTask(taskId: string, sessionId: string | null, error: string) {
    await prisma.browserTask.update({ where: { id: taskId }, data: { status: "failed", error, finishedAt: new Date() } }).catch(() => undefined);
    if (sessionId) await releaseSession(sessionId);
}
