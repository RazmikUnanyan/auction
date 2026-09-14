import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { analyzeCarsWithGemini, type CarForAnalysis } from "@/lib/gemini";
import { estimateRetailTarget, getCompsSummaryForPrompt } from "@/lib/flipper-comps";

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

    const { carIds, preset } = (await req.json()) as { carIds: string[]; preset?: "flipper" | "dealer" };
    if (!Array.isArray(carIds) || carIds.length < 2) {
        return NextResponse.json({ error: "Нужно минимум 2 машины для анализа." }, { status: 400 });
    }

    const cars = await prisma.car.findMany({ where: { id: { in: carIds } } });

    // Для пресета "Флипер" считаем рыночный бенчмарк по каждой машине из
    // таблицы MarketComp (реальные сделки Houston: покупка/MMR -> продажа) —
    // это и есть точка истины, которую ИИ обязан использовать, а не выдумывать
    // targetPrice с нуля. Для "Дилер" бенчмарк пока не считаем (заглушка).
    const isFlipper = (preset ?? "flipper") === "flipper";

    const [compsSummary, benchmarks] = await Promise.all([
        isFlipper ? getCompsSummaryForPrompt() : Promise.resolve(null),
        isFlipper
            ? Promise.all(
                cars.map((car) => {
                    const mmrNum = car.mmr ? Number(car.mmr) : NaN;
                    return Number.isFinite(mmrNum) && mmrNum > 0
                        ? estimateRetailTarget(car.make ?? "", car.model ?? "", mmrNum)
                        : Promise.resolve(null);
                })
            )
            : Promise.resolve(cars.map(() => null)),
    ]);

    const carsForAnalysis: CarForAnalysis[] = cars.map((car, i) => {
        const benchmark = benchmarks[i];
        return {
            id: car.id,
            title: `${car.year || ""} ${car.make || ""} ${car.model || ""} ${car.trim || ""}`.trim(),
            vin: car.vin,
            mileage: car.mileage,
            mmr: car.mmr,
            damage: safeParseArray(car.damage),
            features: safeParseArray(car.features),
            reportText: extractReportText(car.reportFileType, car.reportFileData),
            // Рыночный бенчмарк из реальных сделок Houston (только для "Флипер").
            // lib/gemini.ts должен вставить это в промпт и попросить модель не
            // отклоняться от бенчмарка больше чем на ~20% без явной причины
            // (серьёзные повреждения, плохой отчёт и т.п.).
            marketBenchmark: benchmark
                ? {
                    suggestedTargetPrice: benchmark.target,
                    markupPctUsed: benchmark.markupPctUsed,
                    basis: benchmark.basis, // "model" | "make" | "global"
                    sampleSize: benchmark.sampleSize,
                }
                : null,
        };
    });

    try {
        // ВАЖНО: в carsForAnalysis отправляются только текстовые данные (VIN,
        // пробег, MMR, список повреждений, текст отчёта, рыночный бенчмарк) —
        // картинки машин сюда никогда не попадают и в запрос к Gemini не включаются.
        const results = await analyzeCarsWithGemini(apiKey, carsForAnalysis, {
            preset: preset ?? "flipper",
            marketContext: compsSummary, // сводка по маркам ("FORD: наценка ~94%, n=23" и т.п.) или null для дилера
        });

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