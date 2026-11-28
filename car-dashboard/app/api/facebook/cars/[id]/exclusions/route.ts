import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, getFbUser, parseJson } from "@/lib/facebook/auth";

type Ctx = { params: Promise<{ id: string }> };

const schema = z.object({ groupId: z.string().min(1), excluded: z.boolean() });

// Excludes (or re-includes) one group for this car. Both must belong to the user.
export async function PUT(req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const { id } = await params;
    const parsed = await parseJson(req, schema);
    if (!parsed.ok) return parsed.response;
    const { groupId, excluded } = parsed.data;

    const [car, group] = await Promise.all([
        prisma.fbCar.findFirst({ where: { id, userId: user.id }, select: { id: true } }),
        prisma.fbGroup.findFirst({ where: { id: groupId, userId: user.id }, select: { id: true } }),
    ]);
    if (!car || !group) return FB_NOT_FOUND();

    if (excluded) {
        await prisma.fbCarGroupExclusion.upsert({ where: { carId_groupId: { carId: car.id, groupId } }, update: {}, create: { carId: car.id, groupId } });
    } else {
        await prisma.fbCarGroupExclusion.deleteMany({ where: { carId: car.id, groupId } });
    }
    return NextResponse.json({ ok: true });
}
