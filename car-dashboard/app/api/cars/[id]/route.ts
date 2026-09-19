import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseCar, serializeCarInput, normalizeCarInput } from "@/lib/car";
import { getRequestUserId } from "@/lib/auth/request-user";

// CORS открыт, потому что этот эндпоинт читает браузерное расширение
// со страницы facebook.com (другой origin), когда заполняет форму
// объявления данными выбранной машины (см. fb-fill.js). Authorization в
// Allow-Headers нужен для API-ключа расширения (см. lib/auth/api-key.ts) —
// без него браузер срежет заголовок на preflight-запросе.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { headers: CORS_HEADERS });
}

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getRequestUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }

  const { id } = await params;
  const car = await prisma.car.findFirst({ where: { id, userId } });
  if (!car) {
    return NextResponse.json({ error: "not found" }, { status: 404, headers: CORS_HEADERS });
  }
  return NextResponse.json(parseCar(car), { headers: CORS_HEADERS });
}

export async function PATCH(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getRequestUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }

  const { id } = await params;
  const raw = await req.json();
  const body = normalizeCarInput(raw);
  const data: ReturnType<typeof serializeCarInput> & { soldAt?: Date | null } = serializeCarInput(body);

  // soldAt выставляется автоматически по переходу статуса, а не руками —
  // это дата, по которой машина попадает в нужный месяц на странице /expenses.
  if (body.status !== undefined) {
    const current = await prisma.car.findFirst({ where: { id, userId }, select: { status: true } });
    if (body.status === "sold" && current?.status !== "sold") {
      data.soldAt = new Date();
    } else if (body.status !== "sold" && current?.status === "sold") {
      data.soldAt = null;
    }
  }

  const result = await prisma.car.updateMany({ where: { id, userId }, data });
  if (result.count === 0) {
    return NextResponse.json({ error: "not found" }, { status: 404, headers: CORS_HEADERS });
  }
  const updated = await prisma.car.findUniqueOrThrow({ where: { id } });
  return NextResponse.json(parseCar(updated), { headers: CORS_HEADERS });
}

export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getRequestUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }

  const { id } = await params;
  const result = await prisma.car.deleteMany({ where: { id, userId } });
  if (result.count === 0) {
    return NextResponse.json({ error: "not found" }, { status: 404, headers: CORS_HEADERS });
  }
  return NextResponse.json({ ok: true }, { headers: CORS_HEADERS });
}
