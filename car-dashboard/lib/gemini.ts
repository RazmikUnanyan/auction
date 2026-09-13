// Серверный вызов Gemini для анализа/ранжирования машин на странице /compare.
// Работает только на сервере (использует process.env.GEMINI_API_KEY — не
// NEXT_PUBLIC_, ключ никогда не попадает в браузер).
//
// ВАЖНО, честно: оценка целевой цены продажи, ставок и рисков — это оценка
// самой модели на основе общих знаний о рынке, а не точная аналитика по
// реальным ценам в твоём регионе. Она полезна как отправная точка для
// сравнения машин между собой, а не как гарантированная цифра.

const GEMINI_MODEL = "gemini-3.1-flash-lite"; // при желании можно заменить на более мощную модель

export interface CarForAnalysis {
    id: string;
    title: string;
    vin: string | null;
    mileage: string | null;
    mmr: string | null;
    damage: string[];
    features: string[];
    reportText: string | null; // текст отчёта (если загружен HTML-файл), может быть null
}

export interface AiAnalysisResult {
    id: string;
    titleStatus: string;
    openComplaints: string;
    ownersCount: string;
    minBid: number;
    maxBid: number;
    purchaseFee: number;
    targetPrice: number;
    saleFee: number;
    netProceeds: number;
    expectedProfit: number;
    riskLevel: "low" | "medium" | "high";
    comment: string;
}

export async function analyzeCarsWithGemini(
    apiKey: string,
    cars: CarForAnalysis[]
): Promise<AiAnalysisResult[]> {
    const prompt = buildPrompt(cars);

    const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { responseMimeType: "application/json" },
            }),
        }
    );

    const data = await resp.json();
    if (!resp.ok) {
        throw new Error(data?.error?.message || "Ошибка Gemini API");
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
        throw new Error("Gemini не вернул текст ответа");
    }

    let parsed: { results?: AiAnalysisResult[] };
    try {
        parsed = JSON.parse(text);
    } catch {
        throw new Error("Не удалось разобрать JSON от Gemini: " + text.slice(0, 300));
    }

    if (!Array.isArray(parsed.results)) {
        throw new Error("Ответ Gemini не содержит массив results");
    }

    return parsed.results;
}

function buildPrompt(cars: CarForAnalysis[]): string {
    const carsJson = JSON.stringify(
        cars.map((c) => ({
            id: c.id,
            title: c.title,
            vinLast6: (c.vin || "").slice(-6),
            mileage: c.mileage,
            mmr: c.mmr,
            knownDamage: c.damage,
            features: c.features.slice(0, 20),
            reportExcerpt: c.reportText ? c.reportText.slice(0, 3000) : null,
        })),
        null,
        2
    );

    return `You are an expert used-car flipping analyst in the US (Texas). You are given a list of cars sourced from a dealer auction (CarMax Auctions / ADESA). For EACH car, estimate a realistic flip plan and rank all cars from the BEST deal to the WORST by expected profit.

For each car, produce:
- titleStatus: short summary of title/accident status. Use the "knownDamage" list and "reportExcerpt" (an AutoCheck-style report, if provided) to judge this. If no data at all, say "Unknown — check AutoCheck".
- openComplaints: short summary of any open recalls/complaints found in reportExcerpt, or "Unknown" if not available.
- ownersCount: number of previous owners if it can be inferred from reportExcerpt, else "Unknown".
- minBid / maxBid: a realistic auction bidding range in USD, informed by mmr (if given) and condition/risk.
- purchaseFee: typical buyer's auction fee in USD (default to 600 if unsure).
- targetPrice: a realistic Facebook Marketplace resale price in USD for this exact year/make/model/trim/mileage/condition in Texas — this is the most important estimate, use your general knowledge of used car values, not just mmr.
- saleFee: any selling cost/fee in USD (default to 600 if you assume detailing/recon costs, or 0 if none).
- netProceeds: targetPrice - saleFee.
- expectedProfit: netProceeds - (maxBid + purchaseFee).
- riskLevel: "low" | "medium" | "high" based on title issues, damage, mileage, complaints.
- comment: one short honest sentence (max ~20 words) explaining the ranking rationale (e.g. risks, margin, market demand).

Return ONLY strict JSON, no markdown, in this exact shape:
{"results": [{"id": "...", "titleStatus": "...", "openComplaints": "...", "ownersCount": "...", "minBid": 0, "maxBid": 0, "purchaseFee": 0, "targetPrice": 0, "saleFee": 0, "netProceeds": 0, "expectedProfit": 0, "riskLevel": "low", "comment": "..."}]}

The "results" array MUST be sorted from the highest expectedProfit (best deal) to the lowest (worst deal). Include every car id from the input, exactly once.

Cars:
${carsJson}`;
}