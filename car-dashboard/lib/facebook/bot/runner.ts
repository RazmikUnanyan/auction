import { errors as playwrightErrors } from "playwright-core";
import type { FbJob } from "@prisma/client";
import { prisma as db } from "@/lib/prisma";
import { env } from "./env";
import { assertJobAllowed, loadGuardData } from "./guards";
import { claimNextJob, finishJob, recoverStaleJobs, requeueJob, setProgress } from "./queue";
import { HANDLERS } from "./handlers";
import { scheduleGroupPosts, scheduleListingLookups } from "./scheduler";
import { cleanupScreenshots } from "./cleanup";
import { CancelledError, CheckpointError, GuardViolationError, JobError, NeedsLoginError, TransientError } from "./errors";

// The bot runs inside the app's Vercel functions, in the user's cloud browser:
// a job is run right after it is queued (waitUntil in the route that queues
// it), scheduled ones by the cron route and while the Facebook page is open.
// One job at a time per account; every job is guarded before a browser opens,
// errors are classified, and only transient ones are retried.

const MAX_ATTEMPTS = 3; // first try + 2 retries
// Don't start another job after this long in one function run: a job takes up
// to ~3 minutes and the function is cut off at its time limit (300 s).
const START_BUDGET_MS = 90_000;

function log(...args: unknown[]) {
    console.log("[bot]", ...args);
}

function isTransient(e: unknown): boolean {
    if (e instanceof TransientError) return true;
    if (e instanceof playwrightErrors.TimeoutError) return true;
    return e instanceof Error && /net::ERR_|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket hang up/i.test(e.message);
}

async function runJob(job: FbJob) {
    log(`job ${job.id} ${job.type} (attempt ${job.attempts})`);

    const data = await loadGuardData(db, job, env.maxPostsPerHour);
    const guard = assertJobAllowed(job, data);
    if (!guard.ok) {
        log(`job ${job.id} rejected: ${guard.reason}`);
        await finishJob(job.id, { status: "rejected", userMessage: guard.reason, error: `assertJobAllowed: ${guard.reason}` });
        return;
    }

    try {
        const res = await HANDLERS[guard.type]({ job, progress: (p) => setProgress(job.id, p) });
        await finishJob(job.id, {
            status: "succeeded",
            userMessage: res.message,
            result: res.result,
            screenshotUrl: res.screenshotUrl,
            progress: { step: "done", percent: 100, message: res.message },
        });
        log(`job ${job.id} succeeded: ${res.message}`);
    } catch (e) {
        if (e instanceof CancelledError) {
            log(`job ${job.id} cancelled by the user`);
            return;
        }
        const raw = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
        if (e instanceof CheckpointError) {
            // Stop everything for this account until the user resolves it. Never bypass.
            await db.fbAccount.update({ where: { userId: job.userId }, data: { status: "checkpoint", statusReason: e.userMessage } });
        } else if (e instanceof NeedsLoginError) {
            await db.fbAccount.update({ where: { userId: job.userId }, data: { status: "needs_login", statusReason: e.userMessage } });
        }

        if (!(e instanceof CheckpointError || e instanceof GuardViolationError) && isTransient(e) && job.attempts < MAX_ATTEMPTS) {
            log(`job ${job.id} transient error, retrying: ${raw}`);
            await requeueJob(job.id, job.attempts, raw);
            return;
        }
        const userMessage = e instanceof JobError ? e.userMessage : isTransient(e) ? "Facebook didn't respond in time. Try again later." : "Something went wrong. Try again.";
        await finishJob(job.id, { status: "failed", userMessage, error: raw, progress: { step: "failed", percent: 100, message: userMessage } });
        log(`job ${job.id} failed: ${raw}`);
    }
}

// Runs the due jobs (of one user, or of everyone) one after another until the
// queue is empty or the time budget is used. Safe to call concurrently: a job
// is claimed atomically and an account never runs two jobs at once.
export async function runBotQueue(userId?: string): Promise<number> {
    const started = Date.now();
    let ran = 0;
    try {
        await recoverStaleJobs();
        while (Date.now() - started < START_BUDGET_MS) {
            const job = await claimNextJob(userId);
            if (!job) break;
            await runJob(job);
            ran++;
        }
    } catch (e) {
        log("queue error", e instanceof Error ? e.message : e);
    }
    return ran;
}

// The Facebook page polls the activity feed; that poll also keeps the bot
// going while the page is open (scheduled group posts come due between cron
// runs). Planning runs at most once a minute per function instance.
let lastPlan = 0;
export async function kickBot(userId: string): Promise<void> {
    if (Date.now() - lastPlan > 60_000) {
        lastPlan = Date.now();
        await scheduleGroupPosts(db, env.maxPostsPerHour).catch((e) => log("schedule error", e instanceof Error ? e.message : e));
        await scheduleListingLookups(db).catch(() => 0);
    }
    const now = new Date();
    const [due, running] = await Promise.all([
        db.fbJob.count({ where: { userId, status: "queued", plannedAt: { lte: now }, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] } }),
        db.fbJob.count({ where: { userId, status: "running" } }),
    ]);
    if (due && !running) await runBotQueue(userId);
}

// Plans scheduled work (group posts, listing lookups), then runs what is due.
export async function botTick(opts: { userId?: string; cleanup?: boolean } = {}): Promise<{ scheduled: number; ran: number }> {
    let scheduled = 0;
    try {
        scheduled += await scheduleGroupPosts(db, env.maxPostsPerHour);
        scheduled += await scheduleListingLookups(db);
    } catch (e) {
        log("schedule error", e instanceof Error ? e.message : e);
    }
    if (opts.cleanup) await cleanupScreenshots().catch((e) => log("screenshot cleanup failed", e));
    return { scheduled, ran: await runBotQueue(opts.userId) };
}
