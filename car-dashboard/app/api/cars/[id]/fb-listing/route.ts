import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";

// Вызывается расширением (background.js) сразу после того, как пользователь
// нажал Publish в форме Facebook, открытой из дашборда, и Facebook ушёл со
// страницы создания объявления. Тело: { listingId?: string } — ID объявления
// из адреса facebook.com/marketplace/item/<id>, если Facebook перешёл на него;
// без ID машина всё равно помечается опубликованной, а ID позже допишет
// синхронизация "Ваших объявлений" (см. /api/fb-inquiries).
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { headers: CORS_HEADERS });
}

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getRequestUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }

  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { listingId?: unknown } | null;
  const listingId = typeof body?.listingId === "string" && /^\d{5,25}$/.test(body.listingId) ? body.listingId : null;

  const car = await prisma.car.findFirst({ where: { id, userId }, select: { status: true } });
  if (!car) {
    return NextResponse.json({ error: "not found" }, { status: 404, headers: CORS_HEADERS });
  }

  // Статус двигаем только из "new": проданную машину повторная публикация
  // не "распродаёт" обратно, а у уже опубликованной сохраняется listedAt.
  const data: { fbListingId?: string; status?: string; listedAt?: Date } = {};
  // ID, найденный расширением по названию (а не из адреса), теоретически может
  // оказаться объявлением другой машины с тем же названием — уже занятый ID
  // другой машине не отдаём.
  const takenByOther = listingId
    ? await prisma.car.findFirst({ where: { userId, fbListingId: listingId, NOT: { id } }, select: { id: true } })
    : null;
  if (listingId && !takenByOther) data.fbListingId = listingId;
  if (car.status === "new") {
    data.status = "listed";
    data.listedAt = new Date();
  }
  if (Object.keys(data).length) {
    await prisma.car.update({ where: { id }, data });
  }
  return NextResponse.json({ ok: true, status: data.status ?? car.status, listingId: data.fbListingId ?? null }, { headers: CORS_HEADERS });
}
