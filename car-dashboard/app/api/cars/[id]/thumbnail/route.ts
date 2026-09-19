import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";

// Превью машины для списков (CarTable/ExpensesPage/SimpleCompareTable) —
// отдаётся отдельным HTTP-запросом вместо того, чтобы base64-картинки ехали
// внутри пропсов серверных компонентов (это и раздувало RSC-payload при
// каждом переходе между страницами, см. lib/car.ts CAR_LIST_SELECT). Браузер
// кэширует картинку по обычным HTTP-правилам и запрашивает её только для
// реально видимых строк (img loading="lazy" в CarThumb).
export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const userId = await getRequestUserId(req);
    if (!userId) {
        return new NextResponse(null, { status: 401 });
    }

    const { id } = await params;
    const car = await prisma.car.findFirst({ where: { id, userId }, select: { images: true } });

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
