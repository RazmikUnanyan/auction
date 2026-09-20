import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";

// Данные для графика "цена / новые диалоги" (FbDemandModal): история цены на
// Facebook и моменты, когда в дашборде впервые появился каждый диалог.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getRequestUserId(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  const car = await prisma.car.findFirst({ where: { id, userId }, select: { id: true } });
  if (!car) return NextResponse.json({ error: "not found" }, { status: 404 });

  const [prices, inquiries] = await Promise.all([
    prisma.fbPriceSnapshot.findMany({
      where: { carId: id, userId },
      orderBy: { observedAt: "asc" },
      select: { price: true, observedAt: true, source: true },
    }),
    prisma.fbInquiry.findMany({
      where: { carId: id, userId },
      orderBy: { firstSeenAt: "asc" },
      select: { firstSeenAt: true },
    }),
  ]);

  return NextResponse.json({
    prices: prices.map((p) => ({ price: p.price, at: p.observedAt.toISOString(), source: p.source })),
    inquiries: inquiries.map((i) => i.firstSeenAt.toISOString()),
  });
}
