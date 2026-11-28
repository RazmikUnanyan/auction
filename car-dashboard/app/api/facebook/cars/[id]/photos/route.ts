import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, fbError, getFbUser, parseJson } from "@/lib/facebook/auth";
import { registerPhotoSchema, reorderPhotosSchema } from "@/lib/facebook/schemas";
import { isOwnPhotoUrl, toPhotoDto } from "@/lib/facebook/cars";
import { FB_MAX_PHOTOS } from "@/lib/facebook/constants";

type Ctx = { params: Promise<{ id: string }> };

// Registers a photo the browser already uploaded straight to Vercel Blob
// (see app/api/facebook/upload). The URL must live under this car's prefix.
export async function POST(req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const { id } = await params;
    const parsed = await parseJson(req, registerPhotoSchema);
    if (!parsed.ok) return parsed.response;

    if (!isOwnPhotoUrl(parsed.data.url, id)) return fbError(400, "Unexpected photo URL.");

    // The browser uploads two photos in parallel: lock the car row so the
    // photo limit and the next `order` are computed one registration at a time.
    const result = await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "FbCar" WHERE id = ${id} AND "userId" = ${user.id} FOR UPDATE`;
        if (!locked.length) return { kind: "not_found" as const };
        const count = await tx.fbCarPhoto.count({ where: { carId: id } });
        if (count >= FB_MAX_PHOTOS) return { kind: "limit" as const };
        const photo = await tx.fbCarPhoto.create({
            data: { carId: id, blobUrl: parsed.data.url, width: parsed.data.width, height: parsed.data.height, order: count },
        });
        return { kind: "ok" as const, photo };
    });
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
