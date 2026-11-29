import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { GROUP_FREQUENCIES, isCarGroup, type GroupFrequency } from "@/lib/facebook/constants";

// Group posting of a car from My Cars (Car): which groups get the car's
// Marketplace listing and on what schedule (FbCarShare + FbCarShareGroup).
// Only a published car (status listed/testing with a known listing id) can be
// shared: the post links to its Marketplace listing.

export { SHAREABLE_STATUSES, isPublished, listingUrl } from "@/lib/facebook/shareRules";

export type ShareDto = {
    enabled: boolean;
    frequency: GroupFrequency;
    daysOfWeek: number[];
    windowStart: number;
    windowEnd: number;
    groupIds: string[];
};

// Short state for the cars table: how many groups, on or off, last post.
export type ShareSummary = { enabled: boolean; groups: number; frequency: GroupFrequency; lastPostAt: string | null };

export const DEFAULT_SHARE: Omit<ShareDto, "groupIds"> = { enabled: true, frequency: "every_3_days", daysOfWeek: [1, 3, 5], windowStart: 540, windowEnd: 1200 };

export const saveShareSchema = z
    .object({
        enabled: z.boolean(),
        frequency: z.enum(GROUP_FREQUENCIES),
        daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7),
        windowStart: z.number().int().min(0).max(1439),
        windowEnd: z.number().int().min(1).max(1440),
        groupIds: z.array(z.string().min(1).max(64)).max(500),
    })
    .strict()
    .superRefine((v, ctx) => {
        if (v.windowEnd - v.windowStart < 60) ctx.addIssue({ code: "custom", path: ["windowEnd"], message: "The posting hours must be at least one hour long." });
        if (v.frequency === "custom" && v.daysOfWeek.length === 0) ctx.addIssue({ code: "custom", path: ["daysOfWeek"], message: "Pick at least one day." });
    });

function toFrequency(f: string): GroupFrequency {
    return (GROUP_FREQUENCIES as readonly string[]).includes(f) ? (f as GroupFrequency) : "every_3_days";
}

export async function getShare(userId: string, carId: string): Promise<ShareDto | null> {
    const share = await prisma.fbCarShare.findFirst({ where: { carId, userId } });
    if (!share) return null;
    const groups = await prisma.fbCarShareGroup.findMany({ where: { carId }, select: { groupId: true } });
    return {
        enabled: share.enabled,
        frequency: toFrequency(share.frequency),
        daysOfWeek: share.daysOfWeek,
        windowStart: share.windowStart,
        windowEnd: share.windowEnd,
        groupIds: groups.map((g) => g.groupId),
    };
}

// Only active car-themed groups count (the same rule the bot checks).
export async function listShareSummaries(userId: string): Promise<Record<string, ShareSummary>> {
    const [shares, links, lastPosts] = await Promise.all([
        prisma.fbCarShare.findMany({ where: { userId }, select: { carId: true, enabled: true, frequency: true } }),
        prisma.fbCarShareGroup.findMany({ where: { car: { userId } }, select: { carId: true, group: { select: { status: true, category: true } } } }),
        prisma.fbPost.findMany({ where: { userId }, orderBy: { postedAt: "desc" }, distinct: ["carId"], select: { carId: true, postedAt: true } }),
    ]);
    const counts = new Map<string, number>();
    for (const l of links) if (l.group.status === "active" && isCarGroup(l.group.category)) counts.set(l.carId, (counts.get(l.carId) ?? 0) + 1);
    const last = new Map(lastPosts.map((p) => [p.carId, p.postedAt.toISOString()]));
    return Object.fromEntries(
        shares.map((s) => [s.carId, { enabled: s.enabled, groups: counts.get(s.carId) ?? 0, frequency: toFrequency(s.frequency), lastPostAt: last.get(s.carId) ?? null }])
    );
}

export type SharePostRow = { id: string; groupName: string; groupUrl: string; status: string; postedAt: string; screenshotUrl: string | null };

export async function listSharePosts(userId: string, carId: string): Promise<SharePostRow[]> {
    const posts = await prisma.fbPost.findMany({ where: { userId, carId }, orderBy: { postedAt: "desc" }, take: 30, include: { group: { select: { name: true, url: true } } } });
    return posts.map((p) => ({ id: p.id, groupName: p.group.name, groupUrl: p.group.url, status: p.status, postedAt: p.postedAt.toISOString(), screenshotUrl: p.screenshotUrl }));
}
