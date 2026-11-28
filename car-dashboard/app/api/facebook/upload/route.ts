import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { prisma } from "@/lib/prisma";
import { FB_UNAUTHORIZED, fbError, getFbUser } from "@/lib/facebook/auth";
import { uploadClientPayloadSchema } from "@/lib/facebook/schemas";
import { FB_MAX_PHOTOS, FB_PHOTO_MAX_BYTES, fbPhotoPathPrefix } from "@/lib/facebook/constants";

// Issues short-lived Vercel Blob client-upload tokens so the browser uploads
// compressed photos straight to Blob (no 4.5 MB Vercel body limit, real
// progress). The photo is registered afterwards via POST /cars/[id]/photos —
// no onUploadCompleted webhook, so it also works on localhost.
// Signing client tokens needs BLOB_READ_WRITE_TOKEN (OIDC alone is not enough).
export async function POST(req: Request) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    if (!token) return fbError(500, "Photo uploads are not configured (BLOB_READ_WRITE_TOKEN is missing).");

    const body = (await req.json().catch(() => null)) as HandleUploadBody | null;
    if (!body || body.type !== "blob.generate-client-token") return fbError(400, "Invalid upload request.");

    try {
        const result = await handleUpload({
            token,
            request: req,
            body,
            onBeforeGenerateToken: async (pathname, clientPayload) => {
                const payload = uploadClientPayloadSchema.safeParse(JSON.parse(clientPayload ?? "null"));
                if (!payload.success) throw new Error("Invalid payload");
                const car = await prisma.fbCar.findFirst({
                    where: { id: payload.data.carId, userId: user.id },
                    select: { id: true, _count: { select: { photos: true } } },
                });
                if (!car) throw new Error("Car not found");
                if (car._count.photos >= FB_MAX_PHOTOS) throw new Error("Photo limit reached");
                if (!pathname.startsWith(fbPhotoPathPrefix(car.id)) || pathname.includes("..")) throw new Error("Invalid path");
                return {
                    allowedContentTypes: ["image/jpeg"],
                    maximumSizeInBytes: FB_PHOTO_MAX_BYTES,
                    addRandomSuffix: false,
                    validUntil: Date.now() + 10 * 60 * 1000,
                };
            },
        });
        return NextResponse.json(result);
    } catch (e) {
        const message = e instanceof Error ? e.message : "Upload refused";
        return fbError(400, message === "Photo limit reached" ? `A car can have up to ${FB_MAX_PHOTOS} photos.` : "Upload refused. Reload the page and try again.");
    }
}
