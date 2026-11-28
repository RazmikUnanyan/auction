import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, fbError, getFbUser, parseJson } from "@/lib/facebook/auth";
import { updateCarSchema } from "@/lib/facebook/schemas";
import { CAR_INCLUDE, deleteBlobs, getOwnedCar, rememberDefaults, toCarDto } from "@/lib/facebook/cars";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const car = await getOwnedCar(user.id, (await params).id);
    if (!car) return FB_NOT_FOUND();
    return NextResponse.json({ car: toCarDto(car) });
}

export async function PATCH(req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const { id } = await params;
    const parsed = await parseJson(req, updateCarSchema);
    if (!parsed.ok) return parsed.response;
    const { status, ...fields } = parsed.data;

    const car = await prisma.fbCar.findFirst({ where: { id, userId: user.id }, select: { id: true, status: true, marketplaceUrl: true } });
    if (!car) return FB_NOT_FOUND();

    const data: Prisma.FbCarUpdateInput = { ...fields };
    if (status && status !== car.status) {
        if (car.status === "publishing") return fbError(409, "The car is being published right now. Wait for it to finish.");
        if (status === "listed" && !car.marketplaceUrl) return fbError(400, "Publish the car to Marketplace first.");
        data.status = status;
    }

    const updated = await prisma.fbCar.update({ where: { id }, data, include: CAR_INCLUDE });
    await rememberDefaults(user.id, fields);
    return NextResponse.json({ car: toCarDto(updated) });
}

// Deletes the car from this app only. A live Marketplace listing is not
// touched (deleting it is a separate marketplace_update job, Phase 4).
export async function DELETE(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const car = await getOwnedCar(user.id, (await params).id);
    if (!car) return FB_NOT_FOUND();
    if (car.status === "publishing") return fbError(409, "The car is being published right now. Wait for it to finish.");
    await prisma.fbCar.delete({ where: { id: car.id } });
    await deleteBlobs(car.photos.map((p) => p.blobUrl));
    return NextResponse.json({ ok: true });
}
