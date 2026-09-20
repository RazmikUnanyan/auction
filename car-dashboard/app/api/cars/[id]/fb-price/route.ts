import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";
import { parsePrice, recordFbPrice } from "@/lib/fb-inquiries";

// Ручная фиксация цены объявления на Facebook (из модалки графика) — на случай,
// если расширение не смогло прочитать цену со страницы "Ваши объявления".
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getRequestUserId(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { price?: unknown } | null;
  const price = parsePrice(body?.price);
  if (!price) return NextResponse.json({ error: "invalid price" }, { status: 400 });

  const car = await prisma.car.findFirst({ where: { id, userId }, select: { id: true } });
  if (!car) return NextResponse.json({ error: "not found" }, { status: 404 });

  const created = await recordFbPrice(userId, id, price, "manual");
  return NextResponse.json({ ok: true, created });
}
