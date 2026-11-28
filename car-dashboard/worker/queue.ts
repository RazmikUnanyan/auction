import type { FbJob, Prisma } from "@prisma/client";
import type { JobProgress } from "@/lib/facebook/jobs";
import { db } from "./db";
import { env } from "./env";

// FbJob is the queue. A job is claimed atomically with FOR UPDATE SKIP LOCKED.
// Jobs of one account never run in parallel (NOT EXISTS running), and jobs of
// accounts that are not connected or are paused wait in the queue — except
// connect_account, which is how the user fixes exactly that.

export async function claimNextJob(): Promise<FbJob | null> {
    const rows = await db.$queryRaw<{ id: string }[]>`
        UPDATE "FbJob" SET
            status = 'running',
            "lockedAt" = now(),
            "lockedBy" = ${env.workerId},
            "startedAt" = COALESCE("startedAt", now()),
            attempts = attempts + 1,
            "updatedAt" = now()
        WHERE id = (
            SELECT j.id FROM "FbJob" j
            LEFT JOIN "FbAccount" a ON a."userId" = j."userId"
            WHERE j.status = 'queued'
              AND j."plannedAt" <= now()
              AND (j."nextAttemptAt" IS NULL OR j."nextAttemptAt" <= now())
              AND (j.type = 'connect_account' OR (a.status = 'connected' AND a.paused = false))
              AND NOT EXISTS (SELECT 1 FROM "FbJob" r WHERE r."userId" = j."userId" AND r.status = 'running')
            ORDER BY (j.type = 'connect_account') DESC, j."plannedAt" ASC
            LIMIT 1
            FOR UPDATE OF j SKIP LOCKED
        )
        RETURNING id`;
    if (!rows.length) return null;
    return db.fbJob.findUnique({ where: { id: rows[0].id } });
}

export async function setProgress(jobId: string, progress: JobProgress) {
    await db.fbJob.update({ where: { id: jobId }, data: { progress: progress as unknown as Prisma.InputJsonValue } });
}

type Finish = {
    status: "succeeded" | "failed" | "rejected" | "cancelled";
    userMessage?: string | null;
    error?: string | null;
    result?: Prisma.InputJsonValue;
    screenshotUrl?: string | null;
    progress?: JobProgress;
};

export async function finishJob(jobId: string, f: Finish) {
    await db.fbJob.update({
        where: { id: jobId },
        data: {
            status: f.status,
            userMessage: f.userMessage ?? null,
            error: f.error ?? null,
            result: f.result,
            screenshotUrl: f.screenshotUrl ?? undefined,
            progress: f.progress ? (f.progress as unknown as Prisma.InputJsonValue) : undefined,
            finishedAt: new Date(),
            lockedAt: null,
            lockedBy: null,
        },
    });
}

// Transient failure: back to the queue with exponential backoff (30 s, 60 s).
export async function requeueJob(jobId: string, attempts: number, error: string) {
    const delayMs = 30_000 * 2 ** Math.max(0, attempts - 1);
    await db.fbJob.update({
        where: { id: jobId },
        data: { status: "queued", error, nextAttemptAt: new Date(Date.now() + delayMs), lockedAt: null, lockedBy: null },
    });
}

// A worker that died mid-job leaves it `running`; fail it so the account is not
// blocked forever. (Publish jobs will check "Your listings" on retry, Phase 4.)
export async function recoverStaleJobs() {
    const cutoff = new Date(Date.now() - env.staleJobMs);
    const { count } = await db.fbJob.updateMany({
        where: { status: "running", lockedAt: { lt: cutoff } },
        data: {
            status: "failed",
            finishedAt: new Date(),
            lockedAt: null,
            lockedBy: null,
            error: "Worker stopped while the job was running",
            userMessage: "The bot stopped while this job was running. Retry it.",
        },
    });
    if (count) console.warn(`[worker] marked ${count} stale running job(s) as failed`);
}

// Jobs this worker left `running` on its previous run (restart / Ctrl+C).
export async function releaseOwnJobsOnStart() {
    await db.fbJob.updateMany({
        where: { status: "running", lockedBy: env.workerId },
        data: { status: "failed", finishedAt: new Date(), lockedAt: null, lockedBy: null, error: "Worker restarted", userMessage: "The bot restarted while this job was running. Retry it." },
    });
}
