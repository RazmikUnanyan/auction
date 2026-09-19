import { NextRequest, NextResponse } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { safeParseArray } from "@/lib/car";
import { generateFacebookListingParagraph } from "@/lib/gemini";
import { routing } from "@/i18n/routing";
import { getRequestUserId } from "@/lib/auth/request-user";

// Генерирует маркетинговый абзац для объявления на Facebook Marketplace по
// уже сохранённым данным анализа машины (aiTitleStatus/aiComment и т.п.) —
// шапку объявления (цена/VIN/пробег/локация) модалка на клиенте собирает
// сама из полей формы, этот эндпоинт отдаёт только текст абзаца.
export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const userId = await getRequestUserId(req);
    if (!userId) {
        return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const { locale: rawLocale } = (await req.json().catch(() => ({}))) as { locale?: string };
    const locale = hasLocale(routing.locales, rawLocale) ? rawLocale : routing.defaultLocale;
    const t = await getTranslations({ locale, namespace: "apiErrors" });

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return NextResponse.json({ error: t("geminiKeyMissing") }, { status: 400 });
    }

    const car = await prisma.car.findFirst({ where: { id, userId } });
    if (!car) {
        return NextResponse.json({ error: "not found" }, { status: 404 });
    }

    try {
        const paragraph = await generateFacebookListingParagraph(apiKey, {
            titleStatus: car.aiTitleStatus,
            openComplaints: car.aiOpenComplaints,
            ownersCount: car.aiOwnersCount,
            damage: safeParseArray(car.damage),
            features: safeParseArray(car.features),
            comment: car.aiComment,
        });
        return NextResponse.json({ paragraph });
    } catch (e) {
        const message = e instanceof Error ? e.message : t("unknownGeminiError");
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
