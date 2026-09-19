import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseCar, serializeCarInput, normalizeCarInput } from "@/lib/car";

// Открытый CORS — как и в /api/cars/[id]/autocheck, этот эндпоинт (с ?vin=)
// вызывается расширением напрямую со страницы отчёта AutoCheck (другой
// origin), чтобы найти carId по VIN, когда ?carId= не долетел с исходной
// ссылки (см. resolveCarId() в content-scripts/autocheck.js).
const CORS_HEADERS = { "Access-Control-Allow-Origin": "*" };

// ?vin=... — используется расширением, чтобы найти carId по VIN, когда
// ?carId= в ссылке на отчёт не сохранился (см. content-scripts/autocheck.js).
// Без ?vin= — полный список машин для самого дашборда, как раньше.
export async function GET(req: NextRequest) {
  const vin = req.nextUrl.searchParams.get("vin");
  if (vin) {
    const car = await prisma.car.findUnique({ where: { vin }, select: { id: true } });
    return NextResponse.json(car, { headers: CORS_HEADERS });
  }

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