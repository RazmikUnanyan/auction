import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, fbError, getFbUser, parseJson } from "@/lib/facebook/auth";
import { updateCarSchema } from "@/lib/facebook/schemas";
import { CAR_INCLUDE, deleteBlobs, getOwnedCar, rememberDefaults, toCarDto } from "@/lib/facebook/cars";
import { createUserJob } from "@/lib/facebook/account";

// The bot runs the queued job in this function after the response (waitUntil).
export const maxDuration = 300;

// Queued (not yet running) group posts of a car: dropped when the car stops being shared.
function cancelQueuedPosts(userId: string, carId: string) {
    return prisma.fbJob.updateMany({
        where: { userId, type: "group_post", status: "queued", payload: { path: ["carId"], equals: carId } },
        data: { status: "cancelled", finishedAt: new Date(), userMessage: "Cancelled: the car is no longer shared." },
    });
}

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

    const car = await prisma.fbCar.findFirst({ where: { id, userId: user.id }, select: { id: true, status: true, marketplaceUrl: true, marketplaceListingId: true } });
    if (!car) return FB_NOT_FOUND();

    const data: Prisma.FbCarUpdateInput = { ...fields };
    if (status && status !== car.status) {
        if (car.status === "publishing") return fbError(409, "The car is being published right now. Wait for it to finish.");
        if (status === "listed" && !car.marketplaceUrl) return fbError(400, "Publish the car to Marketplace first.");
        data.status = status;
    }

    const updated = await prisma.fbCar.update({ where: { id }, data, include: CAR_INCLUDE });
    await rememberDefaults(user.id, fields);

    // Sold on the app -> also "Mark as sold" on Facebook (the listing this app created).
    let markSoldQueued = false;
    if (data.status === "sold" || data.status === "paused" || data.status === "draft") await cancelQueuedPosts(user.id, id);
    if (data.status === "sold" && car.marketplaceListingId) {
        const account = await prisma.fbAccount.findUnique({ where: { userId: user.id }, select: { status: true } });
        if (account?.status === "connected") {
            await createUserJob(user.id, "marketplace_update", { carId: id, action: "mark_sold" }, `mark_sold:${id}:${Date.now()}`);
            markSoldQueued = true;
        }
    }
    return NextResponse.json({ car: toCarDto(updated), markSoldQueued });
}

// Deletes the car from this app only. A live Marketplace listing is not
// touched (deleting it is a separate marketplace_update job).
export async function DELETE(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const car = await getOwnedCar(user.id, (await params).id);
    if (!car) return FB_NOT_FOUND();
    if (car.status === "publishing") return fbError(409, "The car is being published right now. Wait for it to finish.");
    await cancelQueuedPosts(user.id, car.id);
    await prisma.fbCar.delete({ where: { id: car.id } });
    await deleteBlobs(car.photos.map((p) => p.blobUrl));
    return NextResponse.json({ ok: true });
}
