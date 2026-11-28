import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_UNAUTHORIZED, getFbUser, parseJson } from "@/lib/facebook/auth";
import { createCarSchema } from "@/lib/facebook/schemas";
import { CAR_INCLUDE, listCars, rememberDefaults, toCarDto } from "@/lib/facebook/cars";

export async function GET() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    return NextResponse.json({ cars: await listCars(user.id) });
}

// Creates a draft car. Same VIN for this user -> returns the existing car
// (existed: true) instead of creating a duplicate; the UI opens it.
export async function POST(req: Request) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const parsed = await parseJson(req, createCarSchema);
    if (!parsed.ok) return parsed.response;
    const { vin, ...fields } = parsed.data;

    const existing = await prisma.fbCar.findUnique({ where: { userId_vin: { userId: user.id, vin } }, include: CAR_INCLUDE });
    if (existing) return NextResponse.json({ car: toCarDto(existing), existed: true });

    try {
        const car = await prisma.fbCar.create({ data: { ...fields, vin, userId: user.id }, include: CAR_INCLUDE });
        await rememberDefaults(user.id, fields);
        return NextResponse.json({ car: toCarDto(car), existed: false }, { status: 201 });
    } catch {
        // Lost a race against a parallel create of the same VIN.
        const again = await prisma.fbCar.findUnique({ where: { userId_vin: { userId: user.id, vin } }, include: CAR_INCLUDE });
        if (again) return NextResponse.json({ car: toCarDto(again), existed: true });
        return NextResponse.json({ error: "Could not save the car. Please try again." }, { status: 500 });
    }
}
