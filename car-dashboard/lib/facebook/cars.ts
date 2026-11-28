import { put, del } from "@vercel/blob";
import type { FbCar, FbCarPhoto, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { safeParseArray } from "@/lib/car";
import { FB_MAX_PHOTOS, FB_PHOTO_MAX_BYTES, fbPhotoPathPrefix, type FbCarStatus, type FbCondition, type FbTitleStatus } from "@/lib/facebook/constants";
import { checkVin } from "@/lib/facebook/vin";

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

// ---------------------------------------------------------------------------
// "Add to Facebook" from the auction list: copy, don't link.
// ---------------------------------------------------------------------------

function toInt(raw: string | null | undefined, min = 0, max = 10_000_000): number | null {
    const n = Number(String(raw ?? "").replace(/[^\d.]/g, ""));
    return Number.isFinite(n) && raw && n >= min && n <= max ? Math.round(n) : null;
}

function guessTitleStatus(aiTitleStatus: string | null): FbTitleStatus | null {
    const s = (aiTitleStatus ?? "").toLowerCase();
    if (/salvage/.test(s)) return "salvage";
    if (/rebuilt/.test(s)) return "rebuilt";
    // "Clean" is a legal statement: never infer it from auction data. The user sets it.
    return null;
}

async function copyPhoto(sourceUrl: string, carId: string, index: number): Promise<{ url: string } | null> {
    try {
        const resp = await fetch(sourceUrl, { signal: AbortSignal.timeout(15_000) });
        if (!resp.ok) return null;
        const type = resp.headers.get("content-type") ?? "";
        if (!/^image\/(jpeg|png|webp)/.test(type)) return null;
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.length > FB_PHOTO_MAX_BYTES) return null;
        const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
        const blob = await put(`${fbPhotoPathPrefix(carId)}import-${index}-${Date.now()}.${ext}`, buf, {
            access: "public",
            contentType: type.split(";")[0],
            token: process.env.BLOB_READ_WRITE_TOKEN,
        });
        return { url: blob.url };
    } catch {
        return null;
    }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (next < items.length) {
                const i = next++;
                out[i] = await fn(items[i], i);
            }
        })
    );
    return out;
}

export type FromAuctionResult =
    | { auctionCarId: string; status: "created" | "existing"; fbCarId: string; photosCopied?: number }
    | { auctionCarId: string; status: "skipped"; reason: string };

export async function copyFromAuction(userId: string, auctionCarIds: string[]): Promise<FromAuctionResult[]> {
    const cars = await prisma.car.findMany({ where: { id: { in: auctionCarIds }, userId } });
    const account = await prisma.fbAccount.findUnique({ where: { userId } });
    const results: FromAuctionResult[] = [];

    for (const id of auctionCarIds) {
        const src = cars.find((c) => c.id === id);
        if (!src) {
            results.push({ auctionCarId: id, status: "skipped", reason: "Car not found" });
            continue;
        }
        const vinCheck = checkVin(src.vin ?? "");
        if (!vinCheck.ok) {
            results.push({ auctionCarId: id, status: "skipped", reason: "No valid VIN" });
            continue;
        }
        const existing = await prisma.fbCar.findUnique({ where: { userId_vin: { userId, vin: vinCheck.vin } }, select: { id: true } });
        if (existing) {
            results.push({ auctionCarId: id, status: "existing", fbCarId: existing.id });
            continue;
        }

        let created: FbCar;
        try {
            created = await prisma.fbCar.create({
                data: {
                    userId,
                    vin: vinCheck.vin,
                    sourceAuctionCarId: src.id,
                    year: toInt(src.year, 1900, 2100),
                    make: src.make,
                    model: src.model,
                    trim: src.trim,
                    body: src.body,
                    engine: src.engine,
                    drivetrain: src.drivetrain,
                    transmission: src.transmission,
                    // Asking price: the analysed target price if there is one, else the auction "price" field.
                    price: src.aiTargetPrice ? Math.round(src.aiTargetPrice) : toInt(src.price),
                    mileage: toInt(src.mileage, 0, 3_000_000),
                    zip: account?.defaultZip ?? null,
                    city: account?.defaultCity ?? null,
                    condition: account?.defaultCondition ?? null,
                    titleStatus: guessTitleStatus(src.aiTitleStatus),
                    notes: src.notes,
                },
            });
        } catch (e) {
            // Unique (userId, vin) race with a parallel request: treat as existing.
            const again = await prisma.fbCar.findUnique({ where: { userId_vin: { userId, vin: vinCheck.vin } }, select: { id: true } });
            if (again) {
                results.push({ auctionCarId: id, status: "existing", fbCarId: again.id });
                continue;
            }
            throw e;
        }

        const sources = safeParseArray(src.images).filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u)).slice(0, FB_MAX_PHOTOS);
        const copied = (await mapLimit(sources, 6, (u, i) => copyPhoto(u, created.id, i))).filter((x): x is { url: string } => x !== null);
        if (copied.length) {
            // Dimensions of imported photos are unknown (0) — nothing relies on them yet.
            await prisma.fbCarPhoto.createMany({
                data: copied.map((p, order) => ({ carId: created.id, blobUrl: p.url, width: 0, height: 0, order })),
            });
        }
        results.push({ auctionCarId: id, status: "created", fbCarId: created.id, photosCopied: copied.length });
    }
    return results;
}
