import { isCarGroup } from "@/lib/facebook/constants";
import type { PrismaClient } from "@prisma/client";
import { PAYLOAD_SCHEMAS, USER_TRIGGERED, isJobType, type JobType } from "@/lib/facebook/jobs";

// assertJobAllowed runs before the browser opens. It is a pure function over a
// snapshot loaded by loadGuardData, so every rule is unit-tested. Any failed
// check -> the job becomes `rejected` with the returned human-readable reason.

export type GuardJob = {
    id: string;
    userId: string;
    type: string;
    payload: unknown;
    requestedByUserId: string | null;
    requestedAt: Date | null;
};

export type GuardAccount = { userId: string; status: string; paused: boolean; timezone: string; maxPostsPerDay: number };
export type GuardCar = { id: string; userId: string; status: string; marketplaceUrl: string | null; marketplaceListingId: string | null };
export type GuardGroup = {
    id: string;
    userId: string;
    enabled: boolean;
    status: string;
    frequency: string;
    daysOfWeek: number[];
    windowStart: number;
    windowEnd: number;
    maxPerDay: number;
    lastPostedAt: Date | null;
    category: string | null;
};

export type GuardData = {
    account: GuardAccount | null;
    car: GuardCar | null;
    group: GuardGroup | null;
    excluded: boolean;
    // Posts already made today (account timezone) to this group, any car.
    groupPostsToday: number;
    // Group posts already made today (account timezone) across all groups.
    accountPostsToday: number;
    // Group posts in the last 60 minutes and the hourly cap (FB_MAX_POSTS_PER_HOUR).
    accountPostsLastHour: number;
    maxPostsPerHour: number;
    // Last post of this car in this group: the frequency is per car x group.
    pairLastPostedAt: Date | null;
};

export type GuardResult = { ok: true; type: JobType } | { ok: false; reason: string };

const FREQUENCY_DAYS: Record<string, number> = { daily: 1, every_2_days: 2, every_3_days: 3, weekly: 7 };

// Local date parts in the account's timezone, without a timezone library.
export function zonedParts(date: Date, timeZone: string): { ymd: string; dow: number; minutes: number } {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
    return { ymd: `${get("year")}-${get("month")}-${get("day")}`, dow, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

function daysBetween(aYmd: string, bYmd: string): number {
    return Math.round((Date.parse(`${bYmd}T00:00:00Z`) - Date.parse(`${aYmd}T00:00:00Z`)) / 86_400_000);
}

export function assertJobAllowed(job: GuardJob, data: GuardData, now: Date = new Date()): GuardResult {
    const reject = (reason: string): GuardResult => ({ ok: false, reason });

    if (!isJobType(job.type)) return reject("Unknown action. The bot only runs whitelisted actions.");
    const type = job.type;
    const parsed = PAYLOAD_SCHEMAS[type].safeParse(job.payload);
    if (!parsed.success) return reject("Invalid job data.");

    if (USER_TRIGGERED.has(type) && (!job.requestedAt || job.requestedByUserId !== job.userId)) {
        return reject("This action must be started by you from the app.");
    }

    const account = data.account;
    if (!account || account.userId !== job.userId) return reject("Facebook account not found.");
    if (type !== "connect_account") {
        if (account.paused) return reject("All bot activity is paused.");
        if (account.status === "checkpoint") return reject("Facebook asked to verify your account. Resolve it in Settings first.");
        if (account.status !== "connected") return reject("Facebook is not connected. Connect it in Settings first.");
    }

    const needsCar = type === "marketplace_publish" || type === "marketplace_update" || type === "group_post";
    const car = data.car;
    if (needsCar) {
        const carId = (parsed.data as { carId: string }).carId;
        if (!car || car.id !== carId || car.userId !== job.userId) return reject("Car not found.");
    }

    switch (type) {
        case "connect_account":
        case "sync_groups":
            return { ok: true, type };

        case "marketplace_publish":
            if (!car) return reject("Car not found.");
            if (car.status === "sold") return reject("The car is marked as sold.");
            if (car.status === "paused") return reject("The car is paused.");
            if (car.marketplaceListingId) return reject("The car is already listed on Marketplace.");
            return { ok: true, type };

        case "marketplace_update":
            if (!car) return reject("Car not found.");
            // Only listings this app created (we stored their id at publish time).
            if (!car.marketplaceListingId) return reject("This car has no Marketplace listing created by the app.");
            return { ok: true, type };

        case "group_post": {
            if (!car) return reject("Car not found.");
            if (car.status === "sold") return reject("The car is marked as sold.");
            if (car.status === "paused") return reject("The car is paused.");
            if (car.status !== "listed" || !car.marketplaceUrl) return reject("The car is not listed on Marketplace yet.");
            const { groupId } = PAYLOAD_SCHEMAS.group_post.parse(job.payload);
            const group = data.group;
            if (!group || group.id !== groupId || group.userId !== job.userId) return reject("Group not found.");
            if (group.status !== "active") return reject("You are no longer a member of this group.");
            if (!group.enabled) return reject("The group is disabled.");
            if (!isCarGroup(group.category)) return reject("Only car-themed groups can receive posts.");
            if (data.excluded) return reject("This car is excluded from this group.");
            if (data.groupPostsToday >= group.maxPerDay) return reject("The daily post limit for this group is reached.");
            if (data.accountPostsToday >= account.maxPostsPerDay) return reject("The daily limit of group posts is reached.");
            if (data.accountPostsLastHour >= data.maxPostsPerHour) return reject("The hourly limit of group posts is reached.");

            const today = zonedParts(now, account.timezone);
            if (today.minutes < group.windowStart || today.minutes >= group.windowEnd) return reject("Outside the group's posting time window.");
            if (group.frequency === "custom") {
                if (!group.daysOfWeek.includes(today.dow)) return reject("Not a posting day for this group.");
            } else {
                const every = FREQUENCY_DAYS[group.frequency];
                if (!every) return reject("Unknown posting frequency.");
                if (data.pairLastPostedAt) {
                    const last = zonedParts(data.pairLastPostedAt, account.timezone);
                    if (daysBetween(last.ymd, today.ymd) < every) return reject("This car was shared to this group too recently.");
                }
            }
            return { ok: true, type };
        }
    }
}

// Loads the snapshot for assertJobAllowed. Every query is scoped by job.userId.
export async function loadGuardData(db: PrismaClient, job: GuardJob, maxPostsPerHour: number, now: Date = new Date()): Promise<GuardData> {
    const payload = (job.payload ?? {}) as { carId?: unknown; groupId?: unknown };
    const carId = typeof payload.carId === "string" ? payload.carId : null;
    const groupId = typeof payload.groupId === "string" ? payload.groupId : null;

    const [account, car, group] = await Promise.all([
        db.fbAccount.findUnique({ where: { userId: job.userId }, select: { userId: true, status: true, paused: true, timezone: true, maxPostsPerDay: true } }),
        carId ? db.fbCar.findFirst({ where: { id: carId, userId: job.userId }, select: { id: true, userId: true, status: true, marketplaceUrl: true, marketplaceListingId: true } }) : null,
        groupId
            ? db.fbGroup.findFirst({
                  where: { id: groupId, userId: job.userId },
                  select: { id: true, userId: true, enabled: true, status: true, frequency: true, daysOfWeek: true, windowStart: true, windowEnd: true, maxPerDay: true, lastPostedAt: true, category: true },
              })
            : null,
    ]);

    let excluded = false;
    let groupPostsToday = 0;
    let accountPostsToday = 0;
    let accountPostsLastHour = 0;
    let pairLastPostedAt: Date | null = null;
    if (car && group) {
        excluded = (await db.fbCarGroupExclusion.count({ where: { carId: car.id, groupId: group.id } })) > 0;
        const since = new Date(now.getTime() - 26 * 3_600_000);
        const tz = account?.timezone ?? "UTC";
        const todayYmd = zonedParts(now, tz).ymd;
        const recent = await db.fbPost.findMany({ where: { userId: job.userId, status: { not: "failed" }, postedAt: { gte: since } }, select: { postedAt: true, groupId: true } });
        const today = recent.filter((p) => zonedParts(p.postedAt, tz).ymd === todayYmd);
        groupPostsToday = today.filter((p) => p.groupId === group.id).length;
        accountPostsToday = today.length;
        accountPostsLastHour = recent.filter((p) => now.getTime() - p.postedAt.getTime() < 3_600_000).length;
        const last = await db.fbPost.findFirst({ where: { carId: car.id, groupId: group.id, status: { not: "failed" } }, orderBy: { postedAt: "desc" }, select: { postedAt: true } });
        pairLastPostedAt = last?.postedAt ?? null;
    }
    return { account, car, group, excluded, groupPostsToday, accountPostsToday, accountPostsLastHour, maxPostsPerHour, pairLastPostedAt };
}
