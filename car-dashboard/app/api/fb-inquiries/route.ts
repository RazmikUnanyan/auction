import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";
import { matchCarByTitle, type InboxThread } from "@/lib/fb-inquiries";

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

// Тело: { threads: InboxThread[] } — снимок видимых тредов инбокса. Upsert по
// (carId, threadId), поэтому повторная синхронизация безопасна.
export async function POST(req: NextRequest) {
  const userId = await getRequestUserId(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS_HEADERS });

  const body = (await req.json().catch(() => null)) as { threads?: unknown } | null;
  if (!body || !Array.isArray(body.threads)) {
    return NextResponse.json({ error: "threads[] required" }, { status: 400, headers: CORS_HEADERS });
  }

  const cars = await prisma.car.findMany({
    where: { userId },
    select: { id: true, year: true, make: true, model: true, status: true },
  });

  let matched = 0, unmatched = 0, ambiguous = 0;
  const ops = [];
  for (const raw of body.threads.slice(0, 500) as InboxThread[]) {
    const threadId = str(raw?.threadId, 64);
    const listingTitle = str(raw?.listingTitle, 300);
    if (!threadId || !listingTitle) { unmatched++; continue; }

    const { carId, ambiguous: amb } = matchCarByTitle(listingTitle, cars);
    if (!carId) { if (amb) ambiguous++; else unmatched++; continue; }

    const lastAt = raw.lastMessageAt ? new Date(raw.lastMessageAt) : null;
    const data = {
      buyerName: str(raw.buyerName, 200),
      listingTitle,
      lastMessage: str(raw.lastMessage, 500),
      lastMessageAt: lastAt && !isNaN(lastAt.getTime()) ? lastAt : null,
    };
    ops.push(prisma.fbInquiry.upsert({
      where: { carId_threadId: { carId, threadId } },
      create: { userId, carId, threadId, ...data },
      update: data,
    }));
    matched++;
  }
  await prisma.$transaction(ops);

  return NextResponse.json({ ok: true, matched, unmatched, ambiguous }, { headers: CORS_HEADERS });
}
