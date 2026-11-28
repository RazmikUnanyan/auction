import { prisma } from "@/lib/prisma";
import type { FbModuleStatus } from "@/lib/facebook/constants";

// Data for the module nav chip and the /facebook overview. One round of
// cheap counts, all scoped by userId.

export type ModuleStatus = { status: FbModuleStatus; alert: boolean; accountStatus: string | null };

export async function getModuleStatus(userId: string): Promise<ModuleStatus> {
    const [account, failed] = await Promise.all([
        prisma.fbAccount.findUnique({ where: { userId }, select: { status: true, paused: true, storageStateEnc: true, lastVerifiedAt: true } }),
        prisma.fbJob.count({ where: { userId, status: "failed", finishedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } } }),
    ]);
    const accountStatus = account?.status ?? null;
    // An account row is created lazily (defaults); "needs_login" only needs
    // attention if Facebook was connected before and the session expired.
    const everConnected = Boolean(account?.storageStateEnc || account?.lastVerifiedAt);
    if (!account || (account.status === "needs_login" && !everConnected)) return { status: "not_connected", alert: failed > 0, accountStatus };
    if (account.status === "needs_login" || account.status === "checkpoint") return { status: "needs_attention", alert: true, accountStatus };
    if (account.paused) return { status: "paused", alert: failed > 0, accountStatus };
    return { status: "connected", alert: failed > 0, accountStatus };
}

export type OverviewData = {
    steps: { connect: boolean; sync: boolean; pick: boolean; addCar: boolean; publish: boolean };
    accountStatus: string | null;
    paused: boolean;
    cars: number;
    listed: number;
    postsToday: { published: number; pending: number };
    nextPosts: { id: string; plannedAt: string; carTitle: string; groupName: string }[];
    failedJobs: { id: string; type: string; userMessage: string | null; finishedAt: string | null }[];
};

export async function getOverview(userId: string): Promise<OverviewData> {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [account, groups, enabledGroups, cars, listed, published, pending, nextJobs, failedJobs] = await Promise.all([
        prisma.fbAccount.findUnique({ where: { userId }, select: { status: true, paused: true } }),
        prisma.fbGroup.count({ where: { userId, status: "active" } }),
        prisma.fbGroup.count({ where: { userId, status: "active", enabled: true } }),
        prisma.fbCar.count({ where: { userId } }),
        prisma.fbCar.count({ where: { userId, status: "listed" } }),
        prisma.fbPost.count({ where: { userId, status: "published", postedAt: { gte: startOfDay } } }),
        prisma.fbPost.count({ where: { userId, status: "pending_moderation", postedAt: { gte: startOfDay } } }),
        prisma.fbJob.findMany({ where: { userId, type: "group_post", status: "queued" }, orderBy: { plannedAt: "asc" }, take: 5 }),
        prisma.fbJob.findMany({
            where: { userId, status: "failed", finishedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
            orderBy: { finishedAt: "desc" },
            take: 5,
            select: { id: true, type: true, userMessage: true, finishedAt: true },
        }),
    ]);

    // Resolve car/group names of the next posts from their payload ids.
    const ids = nextJobs.map((j) => j.payload as { carId?: string; groupId?: string });
    const [jobCars, jobGroups] = await Promise.all([
        prisma.fbCar.findMany({ where: { userId, id: { in: ids.map((p) => p.carId ?? "") } }, select: { id: true, year: true, make: true, model: true } }),
        prisma.fbGroup.findMany({ where: { userId, id: { in: ids.map((p) => p.groupId ?? "") } }, select: { id: true, name: true } }),
    ]);

    return {
        steps: {
            connect: account?.status === "connected",
            sync: groups > 0,
            pick: enabledGroups > 0,
            addCar: cars > 0,
            publish: listed > 0 || (await prisma.fbCar.count({ where: { userId, marketplaceUrl: { not: null } } })) > 0,
        },
        accountStatus: account?.status ?? null,
        paused: account?.paused ?? false,
        cars,
        listed,
        postsToday: { published, pending },
        nextPosts: nextJobs.map((j, i) => {
            const car = jobCars.find((c) => c.id === ids[i].carId);
            return {
                id: j.id,
                plannedAt: j.plannedAt.toISOString(),
                carTitle: car ? [car.year, car.make, car.model].filter(Boolean).join(" ") : "—",
                groupName: jobGroups.find((g) => g.id === ids[i].groupId)?.name ?? "—",
            };
        }),
        failedJobs: failedJobs.map((j) => ({ ...j, finishedAt: j.finishedAt?.toISOString() ?? null })),
    };
}
