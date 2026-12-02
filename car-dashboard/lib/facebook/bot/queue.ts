import type { FbJob, Prisma } from "@prisma/client";
import type { JobProgress } from "@/lib/facebook/jobs";
import { prisma as db } from "@/lib/prisma";
import { env } from "./env";

// FbJob is the queue. A job is claimed atomically with FOR UPDATE SKIP LOCKED.
// Jobs of one account never run in parallel (NOT EXISTS running), and jobs of
// accounts that are not connected or are paused wait in the queue.
// lockedBy holds the Browserbase session that runs the job (set once it opens),
// which is how the app finds the live view.

export const CLAIMED = "cloud";

export async function claimNextJob(userId?: string): Promise<FbJob | null> {
    const rows = await db.$queryRaw<{ id: string }[]>`
        UPDATE "FbJob" SET
            status = 'running',
            "lockedAt" = now(),
            "lockedBy" = ${CLAIMED},
            "startedAt" = COALESCE("startedAt", now()),
            attempts = attempts + 1,
            "updatedAt" = now()
        WHERE id = (
            SELECT j.id FROM "FbJob" j
            LEFT JOIN "FbAccount" a ON a."userId" = j."userId"
            WHERE j.status = 'queued'
              AND j."plannedAt" <= now()
              AND (j."nextAttemptAt" IS NULL OR j."nextAttemptAt" <= now())
              AND a.status = 'connected' AND a.paused = false
              AND (${userId ?? null}::text IS NULL OR j."userId" = ${userId ?? null}::text)
              AND NOT EXISTS (SELECT 1 FROM "FbJob" r WHERE r."userId" = j."userId" AND r.status = 'running')
            ORDER BY j."plannedAt" ASC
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

// A function cut off mid-job (time limit) leaves it `running`; fail it so the
// account is not blocked forever. (Publish checks "Your listings" on retry.)
export async function recoverStaleJobs() {
    const cutoff = new Date(Date.now() - env.staleJobMs);
    const { count } = await db.fbJob.updateMany({
        where: { status: "running", lockedAt: { lt: cutoff } },
        data: {
            status: "failed",
            finishedAt: new Date(),
            lockedAt: null,
            lockedBy: null,
            error: "Stopped while the job was running (function time limit?)",
            userMessage: "The bot stopped while this job was running. Retry it.",
        },
    });
    if (count) console.warn(`[bot] marked ${count} stale running job(s) as failed`);
}
