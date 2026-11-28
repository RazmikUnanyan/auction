import { del } from "@vercel/blob";
import type { FbCar, FbCarPhoto, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fbPhotoPathPrefix, type FbCarStatus, type FbCondition, type FbTitleStatus } from "@/lib/facebook/constants";

// Server-side data helpers for FbCar. Every function takes the owning userId
// and scopes its query by it.

export type FbPhotoDto = { id: string; url: string; width: number; height: number; order: number };

export type FbCarDto = Omit<FbCar, "createdAt" | "updatedAt" | "listedAt" | "status" | "condition" | "titleStatus"> & {
    status: FbCarStatus;
    condition: FbCondition | null;
    titleStatus: FbTitleStatus | null;
    createdAt: string;
    updatedAt: string;
    listedAt: string | null;
    photos: FbPhotoDto[];
};

export type FbCarListItem = FbCarDto & { postsPublished: number; postsPending: number; lastPostAt: string | null };

export const CAR_INCLUDE = { photos: { orderBy: { order: "asc" } } } satisfies Prisma.FbCarInclude;

export function toPhotoDto(p: FbCarPhoto): FbPhotoDto {
    return { id: p.id, url: p.blobUrl, width: p.width, height: p.height, order: p.order };
}

export function toCarDto(car: FbCar & { photos: FbCarPhoto[] }): FbCarDto {
    return {
        ...car,
        status: car.status as FbCarStatus,
        condition: car.condition as FbCondition | null,
        titleStatus: car.titleStatus as FbTitleStatus | null,
        createdAt: car.createdAt.toISOString(),
        updatedAt: car.updatedAt.toISOString(),
        listedAt: car.listedAt?.toISOString() ?? null,
        photos: car.photos.map(toPhotoDto),
    };
}

export async function listCars(userId: string): Promise<FbCarListItem[]> {
    const [cars, postCounts, lastPosts] = await Promise.all([
        prisma.fbCar.findMany({ where: { userId }, include: CAR_INCLUDE, orderBy: { updatedAt: "desc" } }),
        prisma.fbPost.groupBy({ by: ["carId", "status"], where: { userId }, _count: { _all: true } }),
        prisma.fbPost.groupBy({ by: ["carId"], where: { userId }, _max: { postedAt: true } }),
    ]);
    const count = (carId: string, status: string) =>
        postCounts.find((g) => g.carId === carId && g.status === status)?._count._all ?? 0;
    const last = new Map(lastPosts.map((g) => [g.carId, g._max.postedAt?.toISOString() ?? null]));
    return cars.map((c) => ({
        ...toCarDto(c),
        postsPublished: count(c.id, "published"),
        postsPending: count(c.id, "pending_moderation"),
        lastPostAt: last.get(c.id) ?? null,
    }));
}

export async function getOwnedCar(userId: string, id: string) {
    return prisma.fbCar.findFirst({ where: { id, userId }, include: CAR_INCLUDE });
}

// Defaults remembered from the last saved car (location, condition).
export async function rememberDefaults(userId: string, data: { zip?: string | null; city?: string | null; condition?: string | null }) {
    const update: Prisma.FbAccountUpdateInput = {};
    if (data.zip) update.defaultZip = data.zip;
    if (data.city) update.defaultCity = data.city;
    if (data.condition) update.defaultCondition = data.condition;
    if (Object.keys(update).length === 0) return;
    await prisma.fbAccount.upsert({
        where: { userId },
        update,
        create: { userId, defaultZip: data.zip ?? null, defaultCity: data.city ?? null, defaultCondition: data.condition ?? null },
    });
}

export function isOwnPhotoUrl(url: string, carId: string): boolean {
    try {
        const u = new URL(url);
        return u.protocol === "https:" && u.hostname.endsWith(".blob.vercel-storage.com") && u.pathname.startsWith(`/${fbPhotoPathPrefix(carId)}`);
    } catch {
        return false;
    }
}

export async function deleteBlobs(urls: string[]) {
    if (!urls.length) return;
    await del(urls, { token: process.env.BLOB_READ_WRITE_TOKEN }).catch((e) => console.error("[fb] blob delete failed", e));
}
