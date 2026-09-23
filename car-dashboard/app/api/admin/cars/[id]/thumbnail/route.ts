import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isAdminEmail } from "@/lib/auth/admin";
import { ARCHIVE_STATUS } from "@/lib/car";

// Превью для архивных машин на /admin (components/AdminArchivedCars.tsx).
// Отдельный эндпоинт от /api/cars/[id]/thumbnail: тот проверяет владельца по
// userId, а тут архив общий на всех пользователей сразу, поэтому вместо
// владения проверяем isAdminEmail — и жёстко фильтруем status: "archive",
// чтобы админ не смог этим же эндпоинтом подсмотреть чужие активные фото.
export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const user = await getCurrentUser();
    if (!isAdminEmail(user?.email)) {
        return new NextResponse(null, { status: 403 });
    }

    const { id } = await params;
    const car = await prisma.car.findFirst({ where: { id, status: ARCHIVE_STATUS }, select: { images: true } });

    let images: string[] = [];
    try {
        const parsed = car ? JSON.parse(car.images) : [];
        images = Array.isArray(parsed) ? parsed : [];
    } catch {
        images = [];
    }

    const src = images[0];
    if (!src) {
        return new NextResponse(null, { status: 404 });
    }

    // Фото, обработанные через Gemini (расширение), хранятся как data:-URL
    // прямо в БД — декодируем и отдаём как обычную картинку с кэшем.
    if (src.startsWith("data:")) {
        const match = src.match(/^data:([^;]+);base64,([\s\S]*)$/);
        if (!match) return new NextResponse(null, { status: 404 });
        const buffer = Buffer.from(match[2], "base64");
        return new NextResponse(buffer, {
            headers: {
                "Content-Type": match[1],
                "Cache-Control": "public, max-age=86400, immutable",
            },
        });
    }

    // Необработанное фото — обычная внешняя ссылка (CDN аукциона), просто
    // редиректим, браузер скачает её напрямую.
    return NextResponse.redirect(src);
}
