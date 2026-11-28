import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, fbError, getFbUser, parseJson } from "@/lib/facebook/auth";
import { registerPhotoSchema, reorderPhotosSchema } from "@/lib/facebook/schemas";
import { deleteBlobs, toPhotoDto } from "@/lib/facebook/cars";
import { FB_MAX_PHOTOS, fbPhotoPathPrefix } from "@/lib/facebook/constants";

const MAX_BYTES = 4 * 1024 * 1024;

type Ctx = { params: Promise<{ id: string }> };

// Uploads one photo (a JPEG already compressed in the browser) to Vercel Blob
// and registers it. Same upload method as the app's car photos
// (app/api/cars/[id]/photos): put() with BLOB_READ_WRITE_TOKEN when it is set,
// otherwise the project's Blob OIDC credentials (BLOB_STORE_ID + VERCEL_OIDC_TOKEN).
export async function POST(req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const { id } = await params;
    const parsed = await parseJson(req, registerPhotoSchema);
    if (!parsed.ok) return parsed.response;

    const car = await prisma.fbCar.findFirst({ where: { id, userId: user.id }, select: { id: true, _count: { select: { photos: true } } } });
    if (!car) return FB_NOT_FOUND();
    if (car._count.photos >= FB_MAX_PHOTOS) return fbError(400, `A car can have up to ${FB_MAX_PHOTOS} photos.`);

    const buffer = Buffer.from(parsed.data.dataUrl.slice("data:image/jpeg;base64,".length), "base64");
    if (!buffer.length) return fbError(400, "The photo is empty.");
    if (buffer.length > MAX_BYTES) return fbError(413, "The photo is too large (max 4 MB).");

    let url: string;
    try {
        const token = process.env.BLOB_READ_WRITE_TOKEN;
        const blob = await put(`${fbPhotoPathPrefix(id)}${randomUUID()}.jpg`, buffer, {
            access: "public",
            contentType: "image/jpeg",
            addRandomSuffix: false,
            ...(token ? { token } : {}),
        });
        url = blob.url;
    } catch (e) {
        console.error("[fb] photo upload failed", e);
        return fbError(502, "Couldn't upload the photo to storage. Try again.");
    }

    // The browser uploads two photos in parallel: lock the car row so the
    // photo limit and the next `order` are computed one registration at a time.
    const result = await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "FbCar" WHERE id = ${id} AND "userId" = ${user.id} FOR UPDATE`;
        if (!locked.length) return { kind: "not_found" as const };
        const count = await tx.fbCarPhoto.count({ where: { carId: id } });
        if (count >= FB_MAX_PHOTOS) return { kind: "limit" as const };
        const photo = await tx.fbCarPhoto.create({
            data: { carId: id, blobUrl: url, width: parsed.data.width, height: parsed.data.height, order: count },
        });
        return { kind: "ok" as const, photo };
    });
    if (result.kind !== "ok") await deleteBlobs([url]); // registered nowhere: don't leave it in storage
    if (result.kind === "not_found") return FB_NOT_FOUND();
    if (result.kind === "limit") return fbError(400, `A car can have up to ${FB_MAX_PHOTOS} photos.`);
    return NextResponse.json({ photo: toPhotoDto(result.photo) }, { status: 201 });
}

// New order of all photos; the first one becomes the cover (order 0).
export async function PUT(req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const { id } = await params;
    const parsed = await parseJson(req, reorderPhotosSchema);
    if (!parsed.ok) return parsed.response;

    const photos = await prisma.fbCarPhoto.findMany({ where: { carId: id, car: { userId: user.id } }, select: { id: true } });
    if (!photos.length) return FB_NOT_FOUND();
    const ids = parsed.data.ids;
    const known = new Set(photos.map((p) => p.id));
    if (ids.length !== known.size || !ids.every((x) => known.has(x)) || new Set(ids).size !== ids.length) {
        return fbError(409, "Photos changed in another tab. Reload the page.");
    }
    await prisma.$transaction(ids.map((photoId, order) => prisma.fbCarPhoto.update({ where: { id: photoId }, data: { order } })));
    return NextResponse.json({ ok: true });
}
