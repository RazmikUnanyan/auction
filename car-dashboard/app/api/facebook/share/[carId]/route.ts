import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, fbError, getFbUser, parseJson } from "@/lib/facebook/auth";
import { isCarGroup } from "@/lib/facebook/constants";
import { DEFAULT_SHARE, getShare, isPublished, listSharePosts, saveShareSchema } from "@/lib/facebook/share";

type Ctx = { params: Promise<{ carId: string }> };

// Group posting of one car from My Cars: GET for the modal (saved schedule or
// defaults, chosen groups, post history), PUT saves the schedule and the
// chosen groups at once. Every query is scoped by the signed-in user.

async function ownedCar(userId: string, carId: string) {
    return prisma.car.findFirst({ where: { id: carId, userId }, select: { id: true, status: true, fbListingId: true } });
}

export async function GET(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const car = await ownedCar(user.id, (await params).carId);
    if (!car) return FB_NOT_FOUND();
    const [share, posts] = await Promise.all([getShare(user.id, car.id), listSharePosts(user.id, car.id)]);
    return NextResponse.json({ share: share ?? { ...DEFAULT_SHARE, groupIds: [] }, saved: Boolean(share), published: isPublished(car), posts }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const car = await ownedCar(user.id, (await params).carId);
    if (!car) return FB_NOT_FOUND();
    if (!isPublished(car)) return fbError(409, "Publish the car on Marketplace first: group posts link to its listing.");
    const parsed = await parseJson(req, saveShareSchema);
    if (!parsed.ok) return parsed.response;
    const v = parsed.data;

    // Only the user's own active car-themed groups.
    const ids = [...new Set(v.groupIds)];
    const groups = ids.length ? await prisma.fbGroup.findMany({ where: { id: { in: ids }, userId: user.id }, select: { id: true, status: true, category: true } }) : [];
    if (groups.length !== ids.length) return fbError(400, "Some groups were not found. Sync groups and try again.");
    if (groups.some((g) => g.status !== "active" || !isCarGroup(g.category))) return fbError(400, "Only car-themed groups you belong to can be chosen.");

    const data = { enabled: v.enabled, frequency: v.frequency, daysOfWeek: v.frequency === "custom" ? v.daysOfWeek : [], windowStart: v.windowStart, windowEnd: v.windowEnd };
    await prisma.$transaction([
        prisma.fbCarShare.upsert({ where: { carId: car.id }, update: data, create: { ...data, carId: car.id, userId: user.id } }),
        prisma.fbCarShareGroup.deleteMany({ where: { carId: car.id, groupId: { notIn: ids } } }),
        prisma.fbCarShareGroup.createMany({ data: ids.map((groupId) => ({ carId: car.id, groupId })), skipDuplicates: true }),
        // Queued posts that no longer fit (group removed or sharing off) are dropped.
        prisma.fbJob.updateMany({
            where: {
                userId: user.id,
                type: "group_post",
                status: "queued",
                payload: { path: ["carId"], equals: car.id },
                ...(v.enabled ? { NOT: ids.map((groupId) => ({ payload: { path: ["groupId"], equals: groupId } })) } : {}),
            },
            data: { status: "cancelled", finishedAt: new Date(), userMessage: "Cancelled: the car's group posting changed." },
        }),
    ]);
    const share = await getShare(user.id, car.id);
    return NextResponse.json({ share, groups: groups.length });
}
