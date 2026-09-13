import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { analyzeCarsWithGemini, type CarForAnalysis } from "@/lib/gemini";

function safeParseArray(value: string | null): string[] {
    if (!value) return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

// Достаёт читаемый текст из сохранённого файла отчёта, если это HTML/текст.
// Для PDF и прочего бинарного контента текст не вытаскиваем (нет парсера) —
// ИИ в этом случае просто не получит содержимое отчёта для этой машины.
function extractReportText(fileType: string | null, base64Data: string | null): string | null {
    if (!base64Data) return null;
    const isTextLike = !fileType || /html|text/i.test(fileType);
    if (!isTextLike) return null;

    try {
        const raw = Buffer.from(base64Data, "base64").toString("utf-8");
        // Грубая, но достаточная зачистка HTML: убираем теги/скрипты/стили, схлопываем пробелы.
        const withoutScripts = raw.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");
        const text = withoutScripts.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        return text || null;
    } catch {
        return null;
    }
}

export async function POST(req: NextRequest) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return NextResponse.json(
            { error: "GEMINI_API_KEY не настроен на сервере (добавь в .env и в переменные окружения Vercel)." },
            { status: 400 }
        );
    }

    const { carIds } = (await req.json()) as { carIds: string[] };
    if (!Array.isArray(carIds) || carIds.length < 2) {
        return NextResponse.json({ error: "Нужно минимум 2 машины для анализа." }, { status: 400 });
    }

    const cars = await prisma.car.findMany({ where: { id: { in: carIds } } });

    const carsForAnalysis: CarForAnalysis[] = cars.map((car) => ({
        id: car.id,
        title: `${car.year || ""} ${car.make || ""} ${car.model || ""} ${car.trim || ""}`.trim(),
        vin: car.vin,
        mileage: car.mileage,
        mmr: car.mmr,
        damage: safeParseArray(car.damage),
        features: safeParseArray(car.features),
        reportText: extractReportText(car.reportFileType, car.reportFileData),
    }));

    try {
        // ВАЖНО: в carsForAnalysis отправляются только текстовые данные (VIN,
        // пробег, MMR, список повреждений, текст отчёта) — картинки машин сюда
        // никогда не попадают и в запрос к Gemini не включаются.
        const results = await analyzeCarsWithGemini(apiKey, carsForAnalysis);

        // Сохраняем результат по каждой машине в базу, чтобы он не терялся
        // при перезагрузке страницы — /analysis потом просто читает эти поля.
        await Promise.all(
            results.map((r) =>
                prisma.car.update({
                    where: { id: r.id },
                    data: {
                        aiTitleStatus: r.titleStatus,
                        aiOpenComplaints: r.openComplaints,
                        aiOwnersCount: r.ownersCount,
                        aiMinBid: r.minBid,
                        aiMaxBid: r.maxBid,
                        aiPurchaseFee: r.purchaseFee,
                        aiTargetPrice: r.targetPrice,
                        aiSaleFee: r.saleFee,
                        aiNetProceeds: r.netProceeds,
                        aiExpectedProfit: r.expectedProfit,
                        aiRiskLevel: r.riskLevel,
                        aiComment: r.comment,
                        aiAnalyzedAt: new Date(),
                    },
                })
            )
        );

        return NextResponse.json({ results });
    } catch (e) {
        const message = e instanceof Error ? e.message : "Неизвестная ошибка Gemini";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}