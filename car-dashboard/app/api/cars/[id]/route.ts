import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseCar, serializeCarInput, normalizeCarInput } from "@/lib/car";

// CORS открыт, потому что этот эндпоинт читает браузерное расширение
// со страницы facebook.com (другой origin), когда заполняет форму
// объявления данными выбранной машины. Отдаём только то, что и так
// видно в самом dashboard — секретов тут нет.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

export async function OPTIONS() {
  return new NextResponse(null, { headers: CORS_HEADERS });
}

export async function GET(
    _req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const car = await prisma.car.findUnique({ where: { id } });
  if (!car) {
    return NextResponse.json({ error: "not found" }, { status: 404, headers: CORS_HEADERS });
  }
  return NextResponse.json(parseCar(car), { headers: CORS_HEADERS });
}

export async function PATCH(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const raw = await req.json();
  const body = normalizeCarInput(raw);
  const data: ReturnType<typeof serializeCarInput> & { soldAt?: Date | null } = serializeCarInput(body);

  // soldAt выставляется автоматически по переходу статуса, а не руками —
  // это дата, по которой машина попадает в нужный месяц на странице /expenses.
  if (body.status !== undefined) {
    const current = await prisma.car.findUnique({ where: { id }, select: { status: true } });
    if (body.status === "sold" && current?.status !== "sold") {
      data.soldAt = new Date();
    } else if (body.status !== "sold" && current?.status === "sold") {
      data.soldAt = null;
    }
  }

  const updated = await prisma.car.update({
    where: { id },
    data,
  });
  return NextResponse.json(parseCar(updated));
}

export async function DELETE(
    _req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  await prisma.car.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}