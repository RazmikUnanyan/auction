import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseCar, serializeCarInput, normalizeCarInput } from "@/lib/car";

export async function GET() {
    const cars = await prisma.car.findMany({ orderBy: { createdAt: "desc" } });
    return NextResponse.json(cars.map(parseCar));
}

export async function POST(req: NextRequest) {
    const raw = await req.json();
    const body = normalizeCarInput(raw);

    // Если машина с таким VIN уже есть — обновляем её вместо создания дубля.
    // Это удобно, когда расширение повторно отправляет ту же машину со свежими
    // фото/описанием.
    if (body.vin) {
        const existing = await prisma.car.findUnique({ where: { vin: body.vin } });
        if (existing) {
            const updated = await prisma.car.update({
                where: { vin: body.vin },
                data: serializeCarInput(body),
            });
            return NextResponse.json(parseCar(updated));
        }
    }

    const created = await prisma.car.create({ data: serializeCarInput(body) });
    return NextResponse.json(parseCar(created), { status: 201 });
}