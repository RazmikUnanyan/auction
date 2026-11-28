import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, getFbUser } from "@/lib/facebook/auth";
import { deleteBlobs } from "@/lib/facebook/cars";

type Ctx = { params: Promise<{ id: string; photoId: string }> };

export async function DELETE(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const { id, photoId } = await params;
    const photo = await prisma.fbCarPhoto.findFirst({ where: { id: photoId, carId: id, car: { userId: user.id } } });
    if (!photo) return FB_NOT_FOUND();

    // Delete and close the gap so orders stay 0..n-1 (0 = cover).
    await prisma.$transaction([
        prisma.fbCarPhoto.delete({ where: { id: photo.id } }),
        prisma.fbCarPhoto.updateMany({ where: { carId: id, order: { gt: photo.order } }, data: { order: { decrement: 1 } } }),
    ]);
    await deleteBlobs([photo.blobUrl]);
    return NextResponse.json({ ok: true });
}
