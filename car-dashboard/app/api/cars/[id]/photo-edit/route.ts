import { NextRequest, NextResponse } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { editCarPhoto } from "@/lib/gemini";
import { routing } from "@/i18n/routing";

// Обрабатывает ОДНО фото через Gemini (замена фона) для предпросмотра
// "было/стало" в модалке "Отправить в Facebook" — car.id тут не используется
// для чтения из базы (фото передаётся прямо в теле запроса), но роут держим
// вложенным в /api/cars/[id]/ для единообразия с соседними эндпоинтами.
// Ничего не сохраняет — сохранение (если пользователь решит использовать
// обработанную версию) делает сам клиент через PATCH /api/cars/[id].
export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    await params;
    const body = (await req.json().catch(() => ({}))) as {
        imageUrl?: string;
        locale?: string;
    };
    const locale = hasLocale(routing.locales, body.locale) ? body.locale : routing.defaultLocale;
    const t = await getTranslations({ locale, namespace: "apiErrors" });

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return NextResponse.json({ error: t("geminiKeyMissing") }, { status: 400 });
    }
    if (!body.imageUrl) {
        return NextResponse.json({ error: t("photoEditNoImage") }, { status: 400 });
    }

    try {
        const dataUrl = await editCarPhoto(apiKey, body.imageUrl);
        return NextResponse.json({ dataUrl });
    } catch (e) {
        const message = e instanceof Error ? e.message : t("unknownGeminiError");
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
