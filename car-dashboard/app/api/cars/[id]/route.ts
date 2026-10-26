import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseCar, serializeCarInput, normalizeCarInput, buildArchiveUpdate } from "@/lib/car";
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
  const data: ReturnType<typeof serializeCarInput> & { soldAt?: Date | null; listedAt?: Date | null } = serializeCarInput(body);

  // soldAt/listedAt выставляются автоматически по переходу статуса, а не
  // руками — это даты, по которым машина попадает в нужный месяц на
  // странице /expenses (см. components/ExpensesPage.tsx: sold-машины
  // группируются по soldAt, listed-неproданные всегда показываются в
  // текущем месяце, listedAt хранится для истории).
  if (body.status !== undefined) {
    const current = await prisma.car.findFirst({ where: { id, userId }, select: { status: true } });
    if (body.status === "sold" && current?.status !== "sold") {
      data.soldAt = new Date();
    } else if (body.status !== "sold" && current?.status === "sold") {
      data.soldAt = null;
    }
    const isPublished = (s: string | undefined) => s === "listed" || s === "testing";
    if (isPublished(body.status) && !isPublished(current?.status)) {
      data.listedAt = new Date();
    } else if (body.status === "new" && current?.status !== "new") {
      // Возврат в "new" — машину публикуют заново с нуля, старая дата публикации неактуальна.
      // При listed -> sold listedAt намеренно не трогаем, это история.
      data.listedAt = null;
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

  // "Удаление" машины на самом деле архивирует её (см. buildArchiveUpdate в
  // lib/car.ts): строка остаётся в БД со статусом "archive", урезанная до
  // базовых полей, MMR и одного фото. Читаем текущие фото, чтобы оставить
  // только первое, — buildArchiveUpdate само данные не читает.
  const current = await prisma.car.findFirst({ where: { id, userId }, select: { images: true } });
  if (!current) {
    return NextResponse.json({ error: "not found" }, { status: 404, headers: CORS_HEADERS });
  }

  let firstImage: string[] = [];
  try {
    const parsed = JSON.parse(current.images);
    if (Array.isArray(parsed) && typeof parsed[0] === "string") firstImage = [parsed[0]];
  } catch {
    firstImage = [];
  }

  const result = await prisma.car.updateMany({ where: { id, userId }, data: buildArchiveUpdate(firstImage) });
  if (result.count === 0) {
    return NextResponse.json({ error: "not found" }, { status: 404, headers: CORS_HEADERS });
  }
  return NextResponse.json({ ok: true }, { headers: CORS_HEADERS });
}
