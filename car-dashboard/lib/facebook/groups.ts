import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { GROUP_FREQUENCIES, type GroupCategory, type GroupFrequency, type GroupRelevance } from "@/lib/facebook/constants";

export type FbGroupDto = {
    id: string;
    fbId: string;
    name: string;
    url: string;
    memberCount: number | null;
    status: "active" | "left";
    enabled: boolean;
    relevance: GroupRelevance | null;
    category: GroupCategory | null;
    location: string | null;
    reason: string | null;
    classifiedBy: string | null;
    frequency: GroupFrequency;
    daysOfWeek: number[];
    windowStart: number;
    windowEnd: number;
    maxPerDay: number;
    lastPostedAt: string | null;
    lastResult: "published" | "pending_moderation" | "failed" | null;
    postsTotal: number;
};

const RELEVANCE_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };

export async function listGroups(userId: string): Promise<FbGroupDto[]> {
    const [groups, lastPosts, counts] = await Promise.all([
        prisma.fbGroup.findMany({ where: { userId } }),
        prisma.fbPost.findMany({ where: { userId }, orderBy: { postedAt: "desc" }, distinct: ["groupId"], select: { groupId: true, status: true } }),
        prisma.fbPost.groupBy({ by: ["groupId"], where: { userId, status: { not: "failed" } }, _count: { _all: true } }),
    ]);
    const last = new Map(lastPosts.map((p) => [p.groupId, p.status]));
    const total = new Map(counts.map((c) => [c.groupId, c._count._all]));
    return groups
        .map(
            (g): FbGroupDto => ({
                id: g.id,
                fbId: g.fbId,
                name: g.name,
                url: g.url,
                memberCount: g.memberCount,
                status: g.status === "left" ? "left" : "active",
                enabled: g.enabled,
                relevance: (g.relevance as GroupRelevance | null) ?? null,
                category: (g.category as GroupCategory | null) ?? null,
                location: g.location,
                reason: g.reason,
                classifiedBy: g.classifiedBy,
                frequency: (GROUP_FREQUENCIES as readonly string[]).includes(g.frequency) ? (g.frequency as GroupFrequency) : "every_3_days",
                daysOfWeek: g.daysOfWeek,
                windowStart: g.windowStart,
                windowEnd: g.windowEnd,
                maxPerDay: g.maxPerDay,
                lastPostedAt: g.lastPostedAt?.toISOString() ?? null,
                lastResult: (last.get(g.id) as FbGroupDto["lastResult"]) ?? null,
                postsTotal: total.get(g.id) ?? 0,
            })
        )
        .sort(
            (a, b) =>
                (a.status === "left" ? 1 : 0) - (b.status === "left" ? 1 : 0) ||
                (RELEVANCE_ORDER[a.relevance ?? ""] ?? 3) - (RELEVANCE_ORDER[b.relevance ?? ""] ?? 3) ||
                a.name.localeCompare(b.name)
        );
}

const minutes = z.number().int().min(0).max(1440);

export const groupSettingsSchema = z
    .object({
        enabled: z.boolean(),
        frequency: z.enum(GROUP_FREQUENCIES),
        daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7),
        windowStart: minutes,
        windowEnd: minutes,
        maxPerDay: z.number().int().min(1).max(5),
    })
    .partial()
    .strict();

export const saveGroupsSchema = z
    .object({
        updates: z.array(z.object({ id: z.string().min(1).max(40) }).extend(groupSettingsSchema.shape).strict()).min(1).max(1000),
    })
    .strict()
    .superRefine((v, ctx) => {
        v.updates.forEach((u, i) => {
            if (u.windowStart !== undefined && u.windowEnd !== undefined && u.windowEnd - u.windowStart < 30) {
                ctx.addIssue({ code: "custom", path: ["updates", i, "windowEnd"], message: "The time window must be at least 30 minutes." });
            }
            if (u.frequency === "custom" && u.daysOfWeek !== undefined && u.daysOfWeek.length === 0) {
                ctx.addIssue({ code: "custom", path: ["updates", i, "daysOfWeek"], message: "Pick at least one day." });
            }
        });
    });
