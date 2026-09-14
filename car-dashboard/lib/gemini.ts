// Серверный вызов Gemini для анализа/ранжирования машин на странице /compare.
// Работает только на сервере (использует process.env.GEMINI_API_KEY — не
// NEXT_PUBLIC_, ключ никогда не попадает в браузер).
//
// Для пресета "Флипер" targetPrice больше не выдумывается моделью с нуля —
// каждая машина приходит с marketBenchmark, посчитанным из реальных сделок
// Houston (таблица MarketComp, см. lib/flipper-comps.ts). Модели явно
// запрещено отклоняться от него больше чем на ~20% без указанной в comment
// причины (серьёзные повреждения, плохой отчёт и т.п.).
//
// Для пресета "Дилер" бенчмарк не считается (заглушка) — модель работает как
// раньше, на общих знаниях о рынке.

const GEMINI_MODEL = "gemini-3.1-flash-lite"; // при желании можно заменить на более мощную модель

export interface MarketBenchmark {
    suggestedTargetPrice: number;
    markupPctUsed: number;
    basis: "model" | "make" | "global";
    sampleSize: number;
}

export interface CarForAnalysis {
    id: string;
    title: string;
    vin: string | null;
    mileage: string | null;
    mmr: string | null;
    damage: string[];
    features: string[];
    reportText: string | null; // текст отчёта (если загружен HTML-файл), может быть null
    marketBenchmark?: MarketBenchmark | null; // только для пресета "Флипер"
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

export interface AnalysisOptions {
    preset?: "flipper" | "dealer";
    marketContext?: string | null; // сводка по маркам ("FORD: наценка ~94%, n=23", ...) для "Флипер", либо null
}

export async function analyzeCarsWithGemini(
    apiKey: string,
    cars: CarForAnalysis[],
    options: AnalysisOptions = {}
): Promise<AiAnalysisResult[]> {
    const preset = options.preset ?? "flipper";
    const prompt = buildPrompt(cars, preset, options.marketContext ?? null);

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

function buildPrompt(cars: CarForAnalysis[], preset: "flipper" | "dealer", marketContext: string | null): string {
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
            marketBenchmark: c.marketBenchmark ?? null,
        })),
        null,
        2
    );

    const benchmarkInstructions =
        preset === "flipper"
            ? `
GROUND TRUTH — REAL HOUSTON MARKET DATA (this overrides your general knowledge):
Each car may include a "marketBenchmark" object computed from actual completed sales in Houston
(field "suggestedTargetPrice" = realistic resale price derived from real comps, "basis" tells you
whether it was matched on exact model, on make average, or a global fallback, "sampleSize" is how
many real comps back it up).

Aggregate markup-over-MMR by make, from the same real dataset:
${marketContext ?? "(нет данных)"}

Rules for targetPrice when marketBenchmark is present:
- Treat "suggestedTargetPrice" as your starting point, NOT a suggestion to ignore.
- Adjust it based on this car's specific condition (damage, report, mileage vs typical), but do NOT
  deviate from suggestedTargetPrice by more than ~20% unless you name the specific reason in "comment".
- The higher "sampleSize" and the more specific "basis" ("model" > "make" > "global"), the more you
  should trust suggestedTargetPrice as-is.
- If marketBenchmark is null (no MMR or no matching comps), fall back to your general market knowledge
  and say so implicitly by keeping the comment focused on condition/risk rather than market comps.
`
            : `
No verified market benchmark is attached for this preset (dealer mode is a stub for now) — estimate
targetPrice from your general knowledge of used car values in Texas, same as before.
`;

    return `You are an expert used-car flipping analyst in the US (Texas). You are given a list of cars sourced from a dealer auction (CarMax Auctions / ADESA). For EACH car, estimate a realistic flip plan and rank all cars from the BEST deal to the WORST by expected profit.
${benchmarkInstructions}
For each car, produce:
- titleStatus: short summary of title/accident status. Use the "knownDamage" list and "reportExcerpt" (an AutoCheck-style report, if provided) to judge this. If no data at all, say "Unknown — check AutoCheck".
- openComplaints: short summary of any open recalls/complaints found in reportExcerpt, or "Unknown" if not available.
- ownersCount: number of previous owners if it can be inferred from reportExcerpt, else "Unknown".
- minBid / maxBid: a realistic auction bidding range in USD, informed by mmr (if given) and condition/risk.
- purchaseFee: typical buyer's auction fee in USD (default to 600 if unsure).
- targetPrice: a realistic resale price in USD for this exact year/make/model/trim/mileage/condition in Texas. When marketBenchmark is present, follow the rules above; otherwise use your general knowledge of used car values.
- saleFee: any selling cost/fee in USD (default to 600 if you assume detailing/recon costs, or 0 if none).
- netProceeds: targetPrice - saleFee.
- expectedProfit: netProceeds - (maxBid + purchaseFee).
- riskLevel: "low" | "medium" | "high" based on title issues, damage, mileage, complaints.
- comment: one short honest sentence (max ~20 words) explaining the ranking rationale (e.g. risks, margin, market demand, or the market-benchmark basis used).

Return ONLY strict JSON, no markdown, in this exact shape:
{"results": [{"id": "...", "titleStatus": "...", "openComplaints": "...", "ownersCount": "...", "minBid": 0, "maxBid": 0, "purchaseFee": 0, "targetPrice": 0, "saleFee": 0, "netProceeds": 0, "expectedProfit": 0, "riskLevel": "low", "comment": "..."}]}

The "results" array MUST be sorted from the highest expectedProfit (best deal) to the lowest (worst deal). Include every car id from the input, exactly once.

Cars:
${carsJson}`;
}