import { NextRequest, NextResponse } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { parseCar } from "@/lib/car";
import { estimateExpensesTotal } from "@/lib/gemini";
import { routing } from "@/i18n/routing";
import { getRequestUserId } from "@/lib/auth/request-user";

// Считает expensesTotal по вольному тексту в expensesNotes (уже сохранённому
// PATCH-запросом на /api/cars/[id]) — отдельный эндпоинт, чтобы не дёргать
// Gemini на каждое нажатие клавиши в textarea, только по кнопке "Посчитать".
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

    const notes = car.expensesNotes?.trim();
    if (!notes) {
        const updated = await prisma.car.update({ where: { id }, data: { expensesTotal: 0 } });
        return NextResponse.json(parseCar(updated));
    }

    try {
        const total = await estimateExpensesTotal(apiKey, notes);
        const updated = await prisma.car.update({ where: { id }, data: { expensesTotal: total } });
        return NextResponse.json(parseCar(updated));
    } catch (e) {
        const message = e instanceof Error ? e.message : t("unknownGeminiError");
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
