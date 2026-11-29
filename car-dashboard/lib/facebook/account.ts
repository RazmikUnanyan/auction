import { randomUUID } from "node:crypto";
import type { FbJob, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { JobProgress, JobStatus, JobType } from "@/lib/facebook/jobs";

// Account + job helpers for the app side. The app never decrypts the stored
// session: only the worker does (FB_SESSION_KEY lives on the worker).

export type AccountDto = {
    status: "connected" | "needs_login" | "checkpoint";
    everConnected: boolean;
    statusReason: string | null;
    checkpointShotUrl: string | null;
    paused: boolean;
    timezone: string;
    defaultZip: string | null;
    defaultCity: string | null;
    defaultCondition: string | null;
    defaultFrequency: string;
    maxPostsPerDay: number;
    // Where the bot reaches Facebook from for this account ("Houston, TX · 203.0.113.7"), null = no dedicated connection.
    connection: string | null;
    lastVerifiedAt: string | null;
};

export type JobDto = {
    id: string;
    type: JobType;
    status: JobStatus;
    progress: JobProgress | null;
    userMessage: string | null;
    screenshotUrl: string | null;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
};

export async function getOrCreateAccount(userId: string) {
    return prisma.fbAccount.upsert({ where: { userId }, update: {}, create: { userId } });
}

export function toAccountDto(a: Awaited<ReturnType<typeof getOrCreateAccount>>): AccountDto {
    return {
        status: a.status as AccountDto["status"],
        everConnected: Boolean(a.storageStateEnc || a.lastVerifiedAt),
        statusReason: a.statusReason,
        checkpointShotUrl: a.checkpointShotUrl,
        paused: a.paused,
        timezone: a.timezone,
        defaultZip: a.defaultZip,
        defaultCity: a.defaultCity,
        defaultCondition: a.defaultCondition,
        defaultFrequency: a.defaultFrequency,
        maxPostsPerDay: a.maxPostsPerDay,
        connection: a.proxyEnc ? a.proxyLabel ?? "" : null,
        lastVerifiedAt: a.lastVerifiedAt?.toISOString() ?? null,
    };
}

export function toJobDto(j: FbJob): JobDto {
    return {
        id: j.id,
        type: j.type as JobType,
        status: j.status as JobStatus,
        progress: (j.progress as JobProgress | null) ?? null,
        userMessage: j.userMessage,
        screenshotUrl: j.screenshotUrl,
        createdAt: j.createdAt.toISOString(),
        startedAt: j.startedAt?.toISOString() ?? null,
        finishedAt: j.finishedAt?.toISOString() ?? null,
    };
}

export async function activeJob(userId: string, type: JobType) {
    return prisma.fbJob.findFirst({ where: { userId, type, status: { in: ["queued", "running"] } }, orderBy: { createdAt: "desc" } });
}

// User-triggered job: requestedByUserId/requestedAt are what assertJobAllowed checks.
export async function createUserJob(userId: string, type: JobType, payload: Prisma.InputJsonValue, dedupeKey?: string) {
    return prisma.fbJob.create({
        data: {
            userId,
            type,
            payload,
            dedupeKey: dedupeKey ?? `${type}:${userId}:${randomUUID()}`,
            requestedByUserId: userId,
            requestedAt: new Date(),
            progress: { step: "queued", percent: 5, message: "Waiting for the bot…" },
        },
    });
}
