import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";
import { parsePrice } from "@/lib/fb-inquiries";
import { messageTimeline } from "@/lib/fb-heat";

// Данные для графика "цена / новые диалоги" (FbDemandModal): история цены на
// Facebook и моменты, когда в дашборде впервые появился каждый диалог.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getRequestUserId(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  const car = await prisma.car.findFirst({ where: { id, userId }, select: { id: true, aiTargetPrice: true, createdAt: true } });
  if (!car) return NextResponse.json({ error: "not found" }, { status: 404 });

  const [prices, inquiries, clicks] = await Promise.all([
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
    prisma.fbClickSnapshot.findMany({
      where: { carId: id, userId },
      orderBy: { observedAt: "asc" },
      select: { clicks: true, saves: true, messages: true, observedAt: true },
    }),
  ]);

  // Сообщения (= диалоги) — со страницы Listings (счётчик Messages в снимках);
  // треды из старой синхронизации инбокса — только если таких снимков нет,
  // иначе одни и те же диалоги посчитались бы дважды.
  const messageTimes = clicks.some((c) => c.messages !== null) ? messageTimeline(clicks) : inquiries.map((i) => i.firstSeenAt);

  // Стартовая цена — целевая цена из анализа (Car.aiTargetPrice). Действует с момента первого
  // известного события (первый диалог или первое считанное с Facebook
  // изменение цены), а если их нет — с создания машины. Дальше идут цены,
  // прочитанные расширением; подряд идущие одинаковые схлопываем.
  const events = [...prices.map((p) => +p.observedAt), ...messageTimes.map((d) => +d)];
  const baselineAt = events.length ? Math.min(...events) : +car.createdAt;
  const baseline = parsePrice(car.aiTargetPrice);
  const series = [
    ...(baseline ? [{ price: baseline, at: new Date(baselineAt).toISOString(), source: "target" }] : []),
    ...prices.map((p) => ({ price: p.price, at: p.observedAt.toISOString(), source: p.source })),
  ].filter((p, i, arr) => i === 0 || p.price !== arr[i - 1].price);

  return NextResponse.json({
    prices: series,
    inquiries: messageTimes.map((d) => d.toISOString()),
    clicks: clicks.map((c) => ({ at: c.observedAt.toISOString(), clicks: c.clicks, saves: c.saves, messages: c.messages })),
  });
}
