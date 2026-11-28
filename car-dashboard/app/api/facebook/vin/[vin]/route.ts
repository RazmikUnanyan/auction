import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_UNAUTHORIZED, fbError, getFbUser } from "@/lib/facebook/auth";
import { vinSchema } from "@/lib/facebook/schemas";
import { decodeVin, VinDecodeError } from "@/lib/facebook/vpic";

type Ctx = { params: Promise<{ vin: string }> };

// Decodes a VIN via NHTSA vPIC (cached forever) and tells whether this user
// already has a car with it, so the drawer can open that car instead.
export async function GET(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const parsed = vinSchema.safeParse((await params).vin);
    if (!parsed.success) return fbError(400, "VIN must be 17 letters and digits (no I, O or Q).");
    const vin = parsed.data;

    const existing = await prisma.fbCar.findUnique({ where: { userId_vin: { userId: user.id, vin } }, select: { id: true } });
    try {
        const { decoded, cached } = await decodeVin(vin);
        return NextResponse.json({ vin, decoded, cached, existingCarId: existing?.id ?? null });
    } catch (e) {
        if (e instanceof VinDecodeError) {
            // Not fatal: the user can fill the fields by hand.
            return NextResponse.json({ vin, decoded: null, cached: false, existingCarId: existing?.id ?? null, warning: "NHTSA is not responding. Fill in the details manually." });
        }
        throw e;
    }
}
