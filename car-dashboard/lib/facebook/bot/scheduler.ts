import type { PrismaClient } from "@prisma/client";
import { CAR_GROUP_CATEGORIES } from "@/lib/facebook/constants";
import { SHAREABLE_STATUSES } from "@/lib/facebook/shareRules";
import { zonedParts } from "./guards";

// Plans group posts. On every bot tick (cron, open Facebook page) the bot asks, per account, "which car x
// group pair is due next?" and queues exactly one group_post job for it (the
// next one is planned only after that job finishes). Each car from My Cars has
// its own schedule and chosen groups (FbCarShare / FbCarShareGroup). Pacing
// comes from the plannedAt gap: at most maxPostsPerHour posts an hour, plus a
// random jitter so posts don't land on round minutes. assertJobAllowed checks
// everything again right before the job runs.

const FREQUENCY_DAYS: Record<string, number> = { daily: 1, every_2_days: 2, every_3_days: 3, weekly: 7 };
const JITTER_MS = 4 * 60_000;
// A pair whose job failed or was rejected is not retried for this long.
const FAILED_COOLDOWN_MS = 24 * 3_600_000;

export type PlanGroup = { id: string; maxPerDay: number };
export type PlanCar = {
    id: string;
    listedAt: Date | null;
    frequency: string;
    daysOfWeek: number[];
    windowStart: number;
    windowEnd: number;
    groupIds: string[];
};
export type PlanPost = { carId: string; groupId: string; postedAt: Date };
export type PlanFailure = { carId: string; groupId: string; at: Date };

export type PlanInput = {
    now: Date;
    timezone: string;
    maxPostsPerDay: number;
    maxPostsPerHour: number;
    groups: PlanGroup[]; // active, car-themed
    cars: PlanCar[]; // published, sharing on
    posts: PlanPost[]; // successful or pending posts of the last 8 days
    failures: PlanFailure[]; // failed / rejected group_post jobs of the last day
    random?: () => number;
};

export type PlannedPost = { carId: string; groupId: string; plannedAt: Date };

function daysBetween(aYmd: string, bYmd: string): number {
    return Math.round((Date.parse(`${bYmd}T00:00:00Z`) - Date.parse(`${aYmd}T00:00:00Z`)) / 86_400_000);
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
    const groups = new Map(input.groups.map((g) => [g.id, g]));
    const groupToday = (id: string) => todayPosts.filter((p) => p.groupId === id).length;

    type Candidate = { carId: string; groupId: string; last: number; listedAt: number; plannedAt: number };
    const candidates: Candidate[] = [];
    for (const c of input.cars) {
        if (c.frequency === "custom" ? !c.daysOfWeek.includes(today.dow) : !FREQUENCY_DAYS[c.frequency]) continue;
        // The car's posting hours today (account timezone); leave 10 minutes for the post itself.
        const windowStart = now.getTime() + (c.windowStart - today.minutes) * 60_000;
        const windowEnd = now.getTime() + (c.windowEnd - today.minutes) * 60_000;
        const plannedAt = Math.max(earliest, windowStart);
        if (plannedAt >= windowEnd - 10 * 60_000) continue;

        for (const groupId of c.groupIds) {
            const g = groups.get(groupId);
            if (!g || groupToday(g.id) >= g.maxPerDay) continue;
            const k = `${c.id}:${g.id}`;
            if (failed.has(k)) continue;
            const last = lastPair.get(k) ?? 0;
            if (last) {
                const gap = daysBetween(zonedParts(new Date(last), timezone).ymd, today.ymd);
                if (gap < (c.frequency === "custom" ? 1 : FREQUENCY_DAYS[c.frequency])) continue;
            }
            candidates.push({ carId: c.id, groupId: g.id, last, listedAt: c.listedAt?.getTime() ?? 0, plannedAt });
        }
    }
    if (!candidates.length) return null;

    // The earliest possible slot first (a car whose hours start later doesn't
    // hold up one that can post now); then never-shared pairs and the longest
    // wait; newer listings first on ties.
    candidates.sort((a, b) => a.plannedAt - b.plannedAt || a.last - b.last || b.listedAt - a.listedAt);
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

        const shares = await db.fbCarShare.findMany({
            where: { userId: a.userId, enabled: true, car: { userId: a.userId, status: { in: [...SHAREABLE_STATUSES] }, fbListingId: { not: null } } },
            select: {
                frequency: true,
                daysOfWeek: true,
                windowStart: true,
                windowEnd: true,
                car: { select: { id: true, listedAt: true, fbShareGroups: { select: { groupId: true } } } },
            },
        });
        const cars: PlanCar[] = shares
            .map((s) => ({ id: s.car.id, listedAt: s.car.listedAt, frequency: s.frequency, daysOfWeek: s.daysOfWeek, windowStart: s.windowStart, windowEnd: s.windowEnd, groupIds: s.car.fbShareGroups.map((g) => g.groupId) }))
            .filter((c) => c.groupIds.length > 0);
        if (!cars.length) continue;

        const since = new Date(now.getTime() - 8 * 86_400_000);
        const [groups, posts, failedJobs] = await Promise.all([
            db.fbGroup.findMany({ where: { userId: a.userId, status: "active", category: { in: [...CAR_GROUP_CATEGORIES] } }, select: { id: true, maxPerDay: true } }),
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

        const next = pickNextGroupPost({ now, timezone: a.timezone, maxPostsPerDay: a.maxPostsPerDay, maxPostsPerHour, groups, cars, posts, failures });
        if (!next) continue;

        const ymd = zonedParts(now, a.timezone).ymd;
        const dedupeKey = `group_post:${next.carId}:${next.groupId}:${ymd}`;
        const create = () =>
            db.fbJob.create({
                data: {
                    userId: a.userId,
                    type: "group_post",
                    payload: { carId: next.carId, groupId: next.groupId },
                    dedupeKey,
                    plannedAt: next.plannedAt,
                    progress: { step: "queued", percent: 5, message: "Scheduled" },
                },
            });
        try {
            await create();
            queued++;
        } catch (e) {
            // Unique dedupeKey: this pair already had a job today. A job that was
            // cancelled before it ran (the user changed the car's group posting)
            // must not block the pair for the rest of the day: free its key, retry once.
            if (!isUniqueError(e)) throw e;
            const freed = await db.fbJob.updateMany({ where: { dedupeKey, status: "cancelled" }, data: { dedupeKey: `${dedupeKey}:cancelled:${now.getTime()}` } });
            if (!freed.count) continue;
            try {
                await create();
                queued++;
            } catch (e2) {
                if (!isUniqueError(e2)) throw e2;
            }
        }
    }
    return queued;
}

function isUniqueError(e: unknown): boolean {
    return e instanceof Error && /Unique constraint/i.test(e.message);
}

// The bot reads "Your listings" by itself (find_listings, read-only) to find
// and check the listing links of published cars (listed / testing): every 6
// hours while one has no link, otherwise once a day. A user click runs it right
// away instead (POST /api/facebook/listings/find).
const LISTING_LOOKUP_MISSING_MS = 6 * 3_600_000;
const LISTING_LOOKUP_CHECK_MS = 24 * 3_600_000;

export async function scheduleListingLookups(db: PrismaClient, now: Date = new Date()): Promise<number> {
    const accounts = await db.fbAccount.findMany({ where: { status: "connected", paused: false }, select: { userId: true } });
    let queued = 0;
    for (const a of accounts) {
        const [published, missing] = await Promise.all([
            db.car.count({ where: { userId: a.userId, status: { in: [...SHAREABLE_STATUSES] } } }),
            db.car.count({ where: { userId: a.userId, status: { in: [...SHAREABLE_STATUSES] }, fbListingId: null } }),
        ]);
        if (!published) continue;
        const every = missing ? LISTING_LOOKUP_MISSING_MS : LISTING_LOOKUP_CHECK_MS;
        const recent = await db.fbJob.count({
            where: { userId: a.userId, type: "find_listings", OR: [{ status: { in: ["queued", "running"] } }, { createdAt: { gte: new Date(now.getTime() - every) } }] },
        });
        if (recent) continue;
        try {
            await db.fbJob.create({
                data: {
                    userId: a.userId,
                    type: "find_listings",
                    payload: {},
                    dedupeKey: `find_listings:${a.userId}:${Math.floor(now.getTime() / LISTING_LOOKUP_MISSING_MS)}`,
                    progress: { step: "queued", percent: 5, message: "Scheduled" },
                },
            });
            queued++;
        } catch (e) {
            if (!isUniqueError(e)) throw e;
        }
    }
    return queued;
}
