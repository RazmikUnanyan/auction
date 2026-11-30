import { errors as playwrightErrors } from "playwright";
import type { FbJob } from "@prisma/client";
import { env } from "./env";
import { db } from "./db";
import { assertJobAllowed, loadGuardData } from "./guards";
import { claimNextJob, finishJob, recoverStaleJobs, releaseOwnJobsOnStart, requeueJob, setProgress } from "./queue";
import { HANDLERS } from "./handlers";
import { closeAccountContext, closeBrowser, releaseAccountContext } from "./browser";
import { startLiveServer } from "./liveView";
import { handleAdmin } from "./proxyAdmin";
import { scheduleGroupPosts, scheduleListingLookups } from "./scheduler";
import { cleanupScreenshots } from "./cleanup";
import { CancelledError, CheckpointError, GuardViolationError, JobError, NeedsLoginError, TransientError } from "./errors";

// Worker entry point: `npm run worker`. Polls FbJob, runs one job at a time,
// guards every job before the browser opens, classifies errors, and only
// retries transient ones.

const MAX_ATTEMPTS = 3; // first try + 2 retries
let stopping = false;
let currentJob: FbJob | null = null;
// Last time the main loop came round; the container health check reads it via /health.
let lastLoopAt = Date.now();

function log(...args: unknown[]) {
    console.log(new Date().toISOString().slice(11, 19), "[worker]", ...args);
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
            await closeAccountContext(job.userId);
        } else if (e instanceof NeedsLoginError) {
            await db.fbAccount.update({ where: { userId: job.userId }, data: { status: "needs_login", statusReason: e.userMessage } });
            await closeAccountContext(job.userId);
        }

        if (!(e instanceof CheckpointError || e instanceof GuardViolationError) && isTransient(e) && job.attempts < MAX_ATTEMPTS && job.type !== "connect_account") {
            log(`job ${job.id} transient error, retrying: ${raw}`);
            await requeueJob(job.id, job.attempts, raw);
            return;
        }
        const userMessage = e instanceof JobError ? e.userMessage : isTransient(e) ? "Facebook didn't respond in time. Try again later." : "Something went wrong. Try again; if it keeps failing, check the worker log.";
        await finishJob(job.id, { status: "failed", userMessage, error: raw, progress: { step: "failed", percent: 100, message: userMessage } });
        log(`job ${job.id} failed: ${raw}`);
    } finally {
        releaseAccountContext(job.userId);
    }
}

async function main() {
    log(`started as ${env.workerId}, browser ${env.headless ? "headless" : env.showWindow ? "visible window" : "shown in the app (live view)"}, polling every ${env.pollMs} ms`);
    startLiveServer(() => ({ worker: env.workerId, uptimeSec: Math.round(process.uptime()), busy: Boolean(currentJob), loopAgeSec: Math.round((Date.now() - lastLoopAt) / 1000) }), handleAdmin);
    await releaseOwnJobsOnStart();
    let lastRecovery = 0;
    let lastSchedule = 0;
    let lastCleanup = 0;

    while (!stopping) {
        lastLoopAt = Date.now();
        try {
            if (Date.now() - lastRecovery > 60_000) {
                await recoverStaleJobs();
                lastRecovery = Date.now();
            }
            if (Date.now() - lastSchedule > 60_000) {
                lastSchedule = Date.now();
                const n = await scheduleGroupPosts(db, env.maxPostsPerHour);
                if (n) log(`scheduled ${n} group post(s)`);
                if (await scheduleListingLookups(db)) log("scheduled a listing lookup");
            }
            if (Date.now() - lastCleanup > 6 * 3_600_000) {
                lastCleanup = Date.now();
                cleanupScreenshots()
                    .then((n) => n && log(`deleted ${n} old screenshot(s)`))
                    .catch((e) => log("screenshot cleanup failed", e));
            }
            const job = await claimNextJob();
            if (!job) {
                await new Promise((r) => setTimeout(r, env.pollMs));
                continue;
            }
            currentJob = job;
            await runJob(job);
        } catch (e) {
            log("loop error", e);
            await new Promise((r) => setTimeout(r, env.pollMs * 2));
        } finally {
            currentJob = null;
        }
    }
}

async function shutdown(signal: string) {
    if (stopping) process.exit(1);
    stopping = true;
    log(`${signal}: stopping…`);
    if (currentJob) {
        await finishJob(currentJob.id, { status: "failed", userMessage: "The bot was stopped while this job was running. Retry it.", error: `Worker stopped (${signal})` }).catch(() => undefined);
    }
    await closeBrowser();
    await db.$disconnect();
    process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

main().catch(async (e) => {
    console.error(e);
    await closeBrowser();
    process.exit(1);
});
