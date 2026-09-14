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

// Достаёт читаемый текст из сохранённого файла отчёта — умеет и HTML/текст,
// и PDF (через unpdf). Для остальных форматов текст не вытаскиваем.
async function extractReportText(fileType: string | null, base64Data: string | null): Promise<string | null> {
    if (!base64Data) return null;

    const isPdf = fileType ? /pdf/i.test(fileType) : false;
    const isTextLike = !isPdf && (!fileType || /html|text/i.test(fileType));

    if (isPdf) {
        try {
            // unpdf — лёгкая обёртка над pdf.js без зависимости от canvas/DOM API,
            // работает в обычном Node.js (в отличие от pdf-parse, который тянет
            // за собой pdfjs-dist с рендерингом через DOMMatrix/canvas).
            const { extractText, getDocumentProxy } = await import("unpdf");
            const buffer = Buffer.from(base64Data, "base64");
            const pdf = await getDocumentProxy(new Uint8Array(buffer));
            const { text } = await extractText(pdf, { mergePages: true });
            const cleaned = (Array.isArray(text) ? text.join(" ") : text).replace(/\s+/g, " ").trim();
            return cleaned || null;
        } catch (e) {
            console.error("[analyze] не удалось разобрать PDF отчёта:", e);
            return null;
        }
    }

    if (isTextLike) {
        try {
            const raw = Buffer.from(base64Data, "base64").toString("utf-8");
            const withoutScripts = raw.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");
            const text = withoutScripts.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
            return text || null;
        } catch {
            return null;
        }
    }

    return null;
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

    const isFlipper = (preset ?? "flipper") === "flipper";

    const [compsSummary, benchmarks, reportTexts] = await Promise.all([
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
        Promise.all(cars.map((car) => extractReportText(car.reportFileType, car.reportFileData))),
    ]);

    cars.forEach((car, i) => {
        console.log(`[analyze] ${car.year} ${car.make} ${car.model}: reportText length = ${reportTexts[i]?.length ?? 0}`);
    });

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
            reportText: reportTexts[i],
            marketBenchmark: benchmark
                ? {
                    suggestedTargetPrice: benchmark.target,
                    markupPctUsed: benchmark.markupPctUsed,
                    basis: benchmark.basis,
                    sampleSize: benchmark.sampleSize,
                }
                : null,
        };
    });

    try {
        const results = await analyzeCarsWithGemini(apiKey, carsForAnalysis, {
            preset: preset ?? "flipper",
            marketContext: compsSummary,
        });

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