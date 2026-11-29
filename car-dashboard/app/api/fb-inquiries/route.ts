import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";
import { planListingLinks } from "@/lib/facebook/listingLink";
import { matchCarByTitle, parseCount, parsePrice, recordFbPrice, recordFbStats, toInitials, type InboxThread } from "@/lib/fb-inquiries";

// Вызывается расширением со страницы facebook.com (через background.js), но
// CORS всё равно открыт — по аналогии с /api/cars/[id]/autocheck.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { headers: CORS_HEADERS });
}

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

// Тело: { threads?: InboxThread[], listings?: { title, price, clicks?, saves?, messages?, listingId? }[] }.
// threads — снимок тредов инбокса (upsert по (carId, threadId), повторная
// синхронизация безопасна); listings — объявления со страницы "Ваши
// объявления" (Listings), из них берём текущую цену (снимок пишется, только
// если цена изменилась) и счётчики Clicks / Saves / Messages.
export async function POST(req: NextRequest) {
  const userId = await getRequestUserId(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS_HEADERS });

  const body = (await req.json().catch(() => null)) as { threads?: unknown; listings?: unknown } | null;
  const threads = Array.isArray(body?.threads) ? body.threads : [];
  const listings = Array.isArray(body?.listings) ? body.listings : [];
  if (!body || (!threads.length && !listings.length)) {
    return NextResponse.json({ error: "threads[] or listings[] required" }, { status: 400, headers: CORS_HEADERS });
  }

  const cars = await prisma.car.findMany({
    where: { userId },
    select: { id: true, year: true, make: true, model: true, status: true, fbListingId: true },
  });

  let matched = 0, unmatched = 0, ambiguous = 0;
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  for (const raw of (threads as InboxThread[]).slice(0, 500)) {
    const threadId = str(raw?.threadId, 64);
    const listingTitle = str(raw?.listingTitle, 300);
    if (!threadId || !listingTitle) { unmatched++; continue; }

    const { carId, ambiguous: amb } = matchCarByTitle(listingTitle, cars);
    if (!carId) { if (amb) ambiguous++; else unmatched++; continue; }

    const lastAt = raw.lastMessageAt ? new Date(raw.lastMessageAt) : null;
    const data = {
      buyerName: toInitials(str(raw.buyerName, 200)),
      listingTitle,
      lastMessage: null, // текст сообщений не храним (приватность)
      lastMessageAt: lastAt && !isNaN(lastAt.getTime()) ? lastAt : null,
    };
    ops.push(prisma.fbInquiry.upsert({
      where: { carId_threadId: { carId, threadId } },
      // Диалог появился не позже времени своего последнего сообщения, поэтому при
      // создании берём его как дату первого появления (если оно раньше синхронизации).
      create: { userId, carId, threadId, ...data, firstSeenAt: data.lastMessageAt && data.lastMessageAt < new Date() ? data.lastMessageAt : new Date() },
      update: data,
    }));
    matched++;
  }
  // Старые записи (id диалога от прежнего разбора) заменяются хэш-ключами "h...":
  // как только пришли диалоги нового формата, убираем старые, иначе спрос задвоится.
  if (matched > 0 && (threads as InboxThread[]).some((t) => typeof t?.threadId === "string" && t.threadId.startsWith("h"))) {
    ops.unshift(prisma.fbInquiry.deleteMany({ where: { userId, NOT: { threadId: { startsWith: "h" } } } }));
  }
  await prisma.$transaction(ops);

  let priceUpdates = 0, priceUnchanged = 0, matchedListings = 0;
  const unmatchedListings: string[] = [];
  const foundListings: { listingId: string; title: string }[] = [];
  for (const raw of (listings as { title?: unknown; price?: unknown; clicks?: unknown; saves?: unknown; messages?: unknown; listingId?: unknown }[]).slice(0, 200)) {
    const title = str(raw?.title, 300);
    const price = parsePrice(raw?.price);
    if (!title || !price) continue;
    const { carId } = matchCarByTitle(title, cars);
    if (!carId) { unmatchedListings.push(title); continue; }
    matchedListings++;
    // ID объявления, если его не удалось поймать в момент публикации (см.
    // /api/cars/[id]/fb-listing) — пустой дописываем; неправильный у
    // опубликованной машины заменяем ниже (planListingLinks).
    const listingId = typeof raw.listingId === "string" && /^\d{5,25}$/.test(raw.listingId) ? raw.listingId : null;
    if (listingId) foundListings.push({ listingId, title });
    if (listingId && !cars.find((c) => c.id === carId)?.fbListingId && !cars.some((c) => c.fbListingId === listingId)) {
      await prisma.car.updateMany({ where: { id: carId, userId, fbListingId: null }, data: { fbListingId: listingId } });
    }
    if (await recordFbPrice(userId, carId, price)) priceUpdates++;
    else priceUnchanged++;
    const clicks = parseCount(raw.clicks);
    if (clicks !== null) await recordFbStats(userId, carId, { clicks, saves: parseCount(raw.saves), messages: parseCount(raw.messages) });
  }

  // Неправильная ссылка у опубликованной машины (listed/testing) — ведёт не на
  // её объявление — заменяется на единственное подходящее объявление из
  // "Ваших объявлений"; те же правила, что у бота (find_listings). Если
  // подходят два объявления (перевыставляли) — не трогаем.
  let linksFixed = 0;
  if (foundListings.length) {
    const fresh = await prisma.car.findMany({ where: { userId }, select: { id: true, year: true, make: true, model: true, status: true, fbListingId: true } });
    for (const c of planListingLinks(foundListings, fresh).changes) {
      const r = await prisma.car.updateMany({ where: { id: c.carId, userId, fbListingId: c.previous }, data: { fbListingId: c.listingId } });
      if (r.count && c.previous) linksFixed++;
    }
  }

  return NextResponse.json({ ok: true, matched, unmatched, ambiguous, matchedListings, priceUpdates, priceUnchanged, unmatchedListings, linksFixed }, { headers: CORS_HEADERS });
}
