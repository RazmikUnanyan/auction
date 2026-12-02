import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, fbError, getFbUser } from "@/lib/facebook/auth";
import { createUserJob, toJobDto } from "@/lib/facebook/account";
import { missingRequired, toMarketplaceFields } from "@/lib/facebook/marketplaceMapping";

// The bot runs the queued job in this function after the response (waitUntil).
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

async function activePublishJob(userId: string, carId: string) {
    return prisma.fbJob.findFirst({
        where: { userId, type: "marketplace_publish", status: { in: ["queued", "running"] }, payload: { path: ["carId"], equals: carId } },
        orderBy: { createdAt: "desc" },
    });
}

// The active publish job of this car (the pre-flight sheet reattaches to it).
export async function GET(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const job = await activePublishJob(user.id, (await params).id);
    return NextResponse.json({ job: job ? toJobDto(job) : null });
}

// "Confirm publish" in the pre-flight sheet. One active publish job per car;
// the same checks as the sheet run again here.
export async function POST(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const { id } = await params;
    const car = await prisma.fbCar.findFirst({ where: { id, userId: user.id }, include: { photos: true } });
    if (!car) return FB_NOT_FOUND();

    const account = await prisma.fbAccount.findUnique({ where: { userId: user.id }, select: { status: true, paused: true } });
    if (account?.status !== "connected") return fbError(409, "Connect Facebook first.");
    if (account.paused) return fbError(409, "The bot is paused. Resume it first.");
    if (car.marketplaceListingId) return fbError(409, "This car is already listed on Marketplace.");
    if (car.status === "sold") return fbError(409, "The car is marked as sold.");

    const existing = await activePublishJob(user.id, car.id);
    if (existing) return NextResponse.json({ job: toJobDto(existing) });

    const missing = missingRequired(toMarketplaceFields({ ...car, photoCount: car.photos.length }));
    if (missing.length) return fbError(422, `Fill in ${missing.map((f) => f.label).join(", ")} first.`);

    const job = await createUserJob(user.id, "marketplace_publish", { carId: car.id }, `publish:${car.id}:${Date.now()}`);
    await prisma.fbCar.update({ where: { id: car.id }, data: { status: "publishing" } });
    return NextResponse.json({ job: toJobDto(job) }, { status: 201 });
}
