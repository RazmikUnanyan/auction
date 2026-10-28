import { NextRequest, NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";

// Загружает одно фото в Vercel Blob и возвращает публичную ссылку: обработанное
// ИИ (data: URL из /api/cars/[id]/photo-edit) или добавленное пользователем
// с компьютера (kind: "upload") — оба уже пережаты в JPEG на клиенте. Имя
// файла разное: по processed-* окно публикации узнаёт фото с новым фоном
// (lib/photos.ts), а загруженным фото фон ещё можно заменить.
// В car.images сохраняются только такие ссылки, а не сами base64 —
// иначе PATCH /api/cars/[id] и GET, который читает расширение, упирались в
// лимит Vercel 4.5 МБ на тело запроса/ответа (413). Авторизация в Blob —
// через BLOB_STORE_ID + VERCEL_OIDC_TOKEN (оба выставляет Vercel при
// подключении хранилища к проекту; локально — `vercel env pull`), либо
// через BLOB_READ_WRITE_TOKEN.
const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED_TYPES: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
};

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const userId = await getRequestUserId(req);
    if (!userId) {
        return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const car = await prisma.car.findFirst({ where: { id, userId }, select: { id: true } });
    if (!car) {
        return NextResponse.json({ error: "not found" }, { status: 404 });
    }

    const body = (await req.json().catch(() => ({}))) as { dataUrl?: string; kind?: string };
    const name = body.kind === "upload" ? "upload" : "processed";
    const match = body.dataUrl?.match(/^data:([^;]+);base64,(.+)$/);
    const ext = match ? ALLOWED_TYPES[match[1]] : undefined;
    if (!match || !ext) {
        return NextResponse.json({ error: "invalid image" }, { status: 400 });
    }

    const buffer = Buffer.from(match[2], "base64");
    if (buffer.length > MAX_BYTES) {
        return NextResponse.json({ error: "image too large" }, { status: 413 });
    }

    try {
        // Явный read-write токен важнее OIDC: локально Vercel CLI выдаёт OIDC-токен
        // окружения "development", а для него Blob-хранилище может быть не включено
        // ("OIDC is enabled for this project, but not for the development
        // environment"). На проде переменной нет — работает OIDC, как раньше.
        const token = process.env.BLOB_READ_WRITE_TOKEN;
        const blob = await put(`cars/${id}/${name}.${ext}`, buffer, {
            access: "public",
            contentType: match[1],
            addRandomSuffix: true,
            ...(token ? { token } : {}),
        });
        return NextResponse.json({ url: blob.url });
    } catch (e) {
        const message = e instanceof Error ? e.message : "upload failed";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
