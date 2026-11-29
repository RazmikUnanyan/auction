import type { PrismaClient } from "@prisma/client";
import { CAR_GROUP_CATEGORIES } from "@/lib/facebook/constants";
import { zonedParts } from "./guards";

// Plans group posts. Every minute the worker asks, per account, "which car x
// group pair is due next?" and queues exactly one group_post job for it (the
// next one is planned only after that job finishes). Pacing comes from the
// plannedAt gap: at most maxPostsPerHour posts an hour, plus a random jitter so
// posts don't land on round minutes. assertJobAllowed checks everything again
// right before the job runs.

const FREQUENCY_DAYS: Record<string, number> = { daily: 1, every_2_days: 2, every_3_days: 3, weekly: 7 };
const JITTER_MS = 4 * 60_000;
// A pair whose job failed or was rejected is not retried for this long.
const FAILED_COOLDOWN_MS = 24 * 3_600_000;

export type PlanGroup = {
    id: string;
    frequency: string;
    daysOfWeek: number[];
    windowStart: number;
    windowEnd: number;
    maxPerDay: number;
};
export type PlanCar = { id: string; listedAt: Date | null };
export type PlanPost = { carId: string; groupId: string; postedAt: Date };
export type PlanFailure = { carId: string; groupId: string; at: Date };

export type PlanInput = {
    now: Date;
    timezone: string;
    maxPostsPerDay: number;
    maxPostsPerHour: number;
    groups: PlanGroup[]; // enabled, active, car-themed
    cars: PlanCar[]; // listed on Marketplace, not paused or sold
    excluded: ReadonlySet<string>; // `${carId}:${groupId}`
    posts: PlanPost[]; // successful or pending posts of the last 8 days
    failures: PlanFailure[]; // failed / rejected group_post jobs of the last day
    random?: () => number;
};

export type PlannedPost = { carId: string; groupId: string; plannedAt: Date };

function daysBetween(aYmd: string, bYmd: string): number {
    return Math.round((Date.parse(`${bYmd}T00:00:00Z`) - Date.parse(`${aYmd}T00:00:00Z`)) / 86_400_000);
}

// Minutes from local midnight -> the Date of that moment today (account timezone).
function atLocalMinutes(now: Date, nowMinutes: number, minutes: number): Date {
    return new Date(now.getTime() + (minutes - nowMinutes) * 60_000);
}

export function pickNextGroupPost(input: PlanInput): PlannedPost | null {
    const { now, timezone } = input;
    const random = input.random ?? Math.random;
    const today = zonedParts(now, timezone);

    const todayPosts = input.posts.filter((p) => zonedParts(p.postedAt, timezone).ymd === today.ymd);
    if (todayPosts.length >= input.maxPostsPerDay) return null;
    const lastHour = input.posts.filter((p) => now.getTime() - p.postedAt.getTime() < 3_600_000);
    if (lastHour.length >= input.maxPostsPerHour) return null;

    // Earliest moment the next post may happen (hourly pacing).
    const gapMs = Math.ceil(3_600_000 / Math.max(1, input.maxPostsPerHour));
    const lastPostAt = input.posts.reduce<number>((m, p) => Math.max(m, p.postedAt.getTime()), 0);
    const earliest = Math.max(now.getTime(), lastPostAt + gapMs);

    const lastPair = new Map<string, number>();
    for (const p of input.posts) {
        const k = `${p.carId}:${p.groupId}`;
        lastPair.set(k, Math.max(lastPair.get(k) ?? 0, p.postedAt.getTime()));
    }
    const failed = new Set(input.failures.filter((f) => now.getTime() - f.at.getTime() < FAILED_COOLDOWN_MS).map((f) => `${f.carId}:${f.groupId}`));

    type Candidate = { carId: string; groupId: string; last: number; listedAt: number; plannedAt: number };
    const candidates: Candidate[] = [];
    for (const g of input.groups) {
        if (todayPosts.filter((p) => p.groupId === g.id).length >= g.maxPerDay) continue;
        if (g.frequency === "custom" ? !g.daysOfWeek.includes(today.dow) : !FREQUENCY_DAYS[g.frequency]) continue;
        const windowStart = atLocalMinutes(now, today.minutes, g.windowStart).getTime();
        const windowEnd = atLocalMinutes(now, today.minutes, g.windowEnd).getTime();
        // Leave a few minutes before the window closes for the post itself.
        const plannedAt = Math.max(earliest, windowStart);
        if (plannedAt >= windowEnd - 10 * 60_000) continue;

        for (const c of input.cars) {
            const k = `${c.id}:${g.id}`;
            if (input.excluded.has(k) || failed.has(k)) continue;
            const last = lastPair.get(k) ?? 0;
            if (last && g.frequency !== "custom") {
                const gap = daysBetween(zonedParts(new Date(last), timezone).ymd, today.ymd);
                if (gap < FREQUENCY_DAYS[g.frequency]) continue;
            } else if (last && zonedParts(new Date(last), timezone).ymd === today.ymd) {
                continue;
            }
            candidates.push({ carId: c.id, groupId: g.id, last, listedAt: c.listedAt?.getTime() ?? 0, plannedAt });
        }
    }
    if (!candidates.length) return null;

    // Never-shared pairs first, then the longest wait; newer listings first on ties.
    candidates.sort((a, b) => a.last - b.last || b.listedAt - a.listedAt || a.plannedAt - b.plannedAt);
    const best = candidates[0];
    return { carId: best.carId, groupId: best.groupId, plannedAt: new Date(best.plannedAt + Math.floor(random() * JITTER_MS)) };
}

// One scheduling pass over all accounts that can post right now.
export async function scheduleGroupPosts(db: PrismaClient, maxPostsPerHour: number, now: Date = new Date()): Promise<number> {
    const accounts = await db.fbAccount.findMany({ where: { status: "connected", paused: false }, select: { userId: true, timezone: true, maxPostsPerDay: true } });
    let queued = 0;
    for (const a of accounts) {
        const pending = await db.fbJob.count({ where: { userId: a.userId, type: "group_post", status: { in: ["queued", "running"] } } });
        if (pending) continue;

        const [groups, cars] = await Promise.all([
            db.fbGroup.findMany({
                where: { userId: a.userId, enabled: true, status: "active", category: { in: [...CAR_GROUP_CATEGORIES] } },
                select: { id: true, frequency: true, daysOfWeek: true, windowStart: true, windowEnd: true, maxPerDay: true },
            }),
            db.fbCar.findMany({ where: { userId: a.userId, status: "listed", marketplaceUrl: { not: null } }, select: { id: true, listedAt: true } }),
        ]);
        if (!groups.length || !cars.length) continue;

        const since = new Date(now.getTime() - 8 * 86_400_000);
        const [exclusions, posts, failedJobs] = await Promise.all([
            db.fbCarGroupExclusion.findMany({ where: { car: { userId: a.userId } }, select: { carId: true, groupId: true } }),
            db.fbPost.findMany({ where: { userId: a.userId, status: { not: "failed" }, postedAt: { gte: since } }, select: { carId: true, groupId: true, postedAt: true } }),
            db.fbJob.findMany({
                where: { userId: a.userId, type: "group_post", status: { in: ["failed", "rejected"] }, finishedAt: { gte: new Date(now.getTime() - FAILED_COOLDOWN_MS) } },
                select: { payload: true, finishedAt: true },
            }),
        ]);
        const failures: PlanFailure[] = failedJobs.flatMap((j) => {
            const p = j.payload as { carId?: string; groupId?: string };
            return p.carId && p.groupId && j.finishedAt ? [{ carId: p.carId, groupId: p.groupId, at: j.finishedAt }] : [];
        });

        const next = pickNextGroupPost({
            now,
            timezone: a.timezone,
            maxPostsPerDay: a.maxPostsPerDay,
            maxPostsPerHour,
            groups,
            cars,
            excluded: new Set(exclusions.map((e) => `${e.carId}:${e.groupId}`)),
            posts,
            failures,
        });
        if (!next) continue;

        const ymd = zonedParts(now, a.timezone).ymd;
        try {
            await db.fbJob.create({
                data: {
                    userId: a.userId,
                    type: "group_post",
                    payload: { carId: next.carId, groupId: next.groupId },
                    dedupeKey: `group_post:${next.carId}:${next.groupId}:${ymd}`,
                    plannedAt: next.plannedAt,
                    progress: { step: "queued", percent: 5, message: "Scheduled" },
                },
            });
            queued++;
        } catch (e) {
            // Unique dedupeKey: this pair already had a job today.
            if (!(e instanceof Error && /Unique constraint/i.test(e.message))) throw e;
        }
    }
    return queued;
}
