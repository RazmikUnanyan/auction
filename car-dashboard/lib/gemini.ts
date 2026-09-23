// Серверный вызов Gemini для анализа/ранжирования машин на странице /compare.
// Работает только на сервере (использует process.env.GEMINI_API_KEY — не
// NEXT_PUBLIC_, ключ никогда не попадает в браузер).
//
// targetPrice больше не выдумывается моделью с нуля — каждая машина приходит
// с marketBenchmark, посчитанным из реальных сделок Houston (таблица
// MarketComp, см. lib/flipper-comps.ts). Модели явно запрещено отклоняться
// от него больше чем на ~20% без указанной в comment причины (серьёзные
// повреждения, плохой отчёт и т.п.).

const GEMINI_MODEL = "gemini-3.1-flash-lite"; // при желании можно заменить на более мощную модель
const GEMINI_IMAGE_MODEL = "gemini-3.1-flash-image";

// Фиксированная стратегия ставок: когда у машины есть MMR, minBid/maxBid
// считаются НАПРЯМУЮ от MMR по формуле, а не додумываются моделью — так они
// предсказуемы и одинаковы для каждой машины с известным MMR (см. хардкод
// после ответа Gemini в analyzeCarsWithGemini).
// minBid = MMR, maxBid = MMR + bidMarkupOverMmr.
// targetPrice — от себестоимости, а не от MMR: maxBid + purchaseFee + targetMarkupOverCost.
// Сами коэффициенты редактируются на /analysis (карточка "Перед анализом") и
// хранятся в БД — см. AnalysisSettings в schema.prisma и
// app/api/analysis-settings/route.ts. Значения ниже — дефолт на случай,
// если вызывающий код их не передал.
const DEFAULT_BID_MARKUP_OVER_MMR_USD = 1500;
const DEFAULT_TARGET_MARKUP_OVER_COST_USD = 2500;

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
    marketBenchmark?: MarketBenchmark | null;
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
    marketContext?: string | null; // сводка по маркам ("FORD: наценка ~94%, n=23", ...), либо null
    purchaseFee?: number; // комиссия при покупке в USD, задаётся пользователем на странице /analysis перед запуском
    saleFee?: number; // комиссия при продаже в USD, задаётся пользователем на странице /analysis перед запуском
    bidMarkupOverMmr?: number; // maxBid = MMR + это значение (из AnalysisSettings в БД)
    targetMarkupOverCost?: number; // targetPrice = maxBid + purchaseFee + это значение (из AnalysisSettings в БД)
    language?: string; // язык комментария ИИ по-английски ("English" | "Spanish" | "Russian"); по умолчанию English
}

export async function analyzeCarsWithGemini(
    apiKey: string,
    cars: CarForAnalysis[],
    options: AnalysisOptions = {}
): Promise<AiAnalysisResult[]> {
    const purchaseFee = options.purchaseFee ?? 600;
    const saleFee = options.saleFee ?? 600;
    const bidMarkupOverMmr = options.bidMarkupOverMmr ?? DEFAULT_BID_MARKUP_OVER_MMR_USD;
    const targetMarkupOverCost = options.targetMarkupOverCost ?? DEFAULT_TARGET_MARKUP_OVER_COST_USD;
    const prompt = buildPrompt(cars, options.marketContext ?? null, purchaseFee, saleFee, bidMarkupOverMmr, targetMarkupOverCost, options.language ?? "English");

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
        throw new Error(data?.error?.message || "Ошибка ИИ-сервиса");
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
        throw new Error("ИИ-сервис не вернул текст ответа");
    }

    let parsed: { results?: AiAnalysisResult[] };
    try {
        parsed = JSON.parse(text);
    } catch {
        throw new Error("Не удалось разобрать JSON от ИИ-сервиса: " + text.slice(0, 300));
    }

    if (!Array.isArray(parsed.results)) {
        throw new Error("Ответ ИИ-сервиса не содержит массив results");
    }

    // Комиссии — заданы пользователем, а не придуманы моделью, поэтому не
    // доверяем тому, что Gemini честно подставила именно эти цифры: жёстко
    // проставляем их и пересчитываем зависящие от них поля сами. То же самое
    // с minBid/maxBid/targetPrice, когда у машины есть MMR — считаем их по
    // фиксированной формуле в коде, а не доверяем догадке модели.
    const mmrById = new Map(cars.map((c) => [c.id, c.mmr ? Number(c.mmr) : NaN]));

    return parsed.results.map((r) => {
        const mmr = mmrById.get(r.id);
        const hasMmr = mmr !== undefined && Number.isFinite(mmr) && mmr > 0;

        const minBid = hasMmr ? mmr : r.minBid;
        const maxBid = hasMmr ? mmr + bidMarkupOverMmr : r.maxBid;
        const targetPrice = maxBid + purchaseFee + targetMarkupOverCost;

        const netProceeds = targetPrice - saleFee;
        const expectedProfit = netProceeds - (maxBid + purchaseFee);
        return { ...r, minBid, maxBid, purchaseFee, targetPrice, saleFee, netProceeds, expectedProfit };
    });
}

// Пользователь хаотично набирает расходы по машине в текстовом виде на
// странице /expenses ("тормозные колодки 120, буксировка $80...") — эта
// функция вытаскивает из этого текста сумму всех потраченных денег.
export async function estimateExpensesTotal(apiKey: string, notes: string): Promise<number> {
    const prompt = `You are given free-form notes a used-car flipper typed about expenses on ONE vehicle (repairs, parts, towing, detailing, fees, etc). The notes may be in Russian or English, informal, with inconsistent currency formatting.

Sum up ONLY the amounts that represent money actually spent. Ignore numbers that are not costs (mileage, dates, quantities, phone numbers, etc).

Return ONLY strict JSON, no markdown, in this exact shape: {"total": 0}
The total must be a plain number in USD (no currency symbols), rounded to the nearest whole dollar. If no costs are found, return {"total": 0}.

Notes:
${notes}`;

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
        throw new Error(data?.error?.message || "Ошибка ИИ-сервиса");
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
        throw new Error("ИИ-сервис не вернул текст ответа");
    }

    let parsed: { total?: number };
    try {
        parsed = JSON.parse(text);
    } catch {
        throw new Error("Не удалось разобрать JSON от ИИ-сервиса: " + text.slice(0, 300));
    }

    const total = Number(parsed.total);
    return Number.isFinite(total) ? total : 0;
}

export interface FacebookParagraphInput {
    titleStatus: string | null;
    openComplaints: string | null;
    ownersCount: string | null;
    damage: string[];
    features: string[];
    comment: string | null; // aiComment — плотный список фактов из отчёта, уже проверенных анализом
}

// Генерирует ТОЛЬКО маркетинговый абзац для объявления на Facebook Marketplace
// (шапку — цену/VIN/пробег/title-status — собирает код на клиенте из полей
// формы, без участия модели, чтобы избежать риска, что ИИ исказит цифры).
// Формат/тон подобраны под конкретный пример от пользователя: тёплый,
// от первого лица как реальный частный продавец, без эмодзи, честно
// упоминает известные косметические/механические проблемы, если они есть.
export async function generateFacebookListingParagraph(apiKey: string, input: FacebookParagraphInput): Promise<string> {
    const factsJson = JSON.stringify(
        {
            titleStatus: input.titleStatus,
            openComplaints: input.openComplaints,
            ownersCount: input.ownersCount,
            knownDamage: input.damage,
            features: input.features.slice(0, 25),
            historyFacts: input.comment,
        },
        null,
        2
    );

    const prompt = `Write ONE short paragraph (3-5 sentences, under 100 words) for the body of a Facebook Marketplace car listing, in the voice of a real private owner selling their own car (e.g. "has been a great vehicle for our family", "we've taken good care of it") — warm and honest, never mention an auction, dealer, or wholesale.

Do NOT restate price, VIN, or mileage — those are shown separately above this paragraph. Do NOT invent any concrete fact (service visit counts, accident history, number of owners, specific issues) that is not present in the data below — only use what's given. If titleStatus/openComplaints/historyFacts confirm a clean title and no accidents, you may state that plainly (like "comes with a clean title and no accident history"); never claim this if the data doesn't support it. Naturally weave in 2-4 concrete features from the list instead of dumping the whole list. If knownDamage or historyFacts mention any cosmetic or mechanical issue, honestly note it in one short sentence (like "Please note there is some cosmetic wear on ..."). End with one short reassuring closing sentence. No emojis, no markdown, no headers — plain text only.

Data about this car:
${factsJson}

Return plain text only.`;

    const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        }
    );

    const data = await resp.json();
    if (!resp.ok) {
        throw new Error(data?.error?.message || "Ошибка ИИ-сервиса");
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
        throw new Error("ИИ-сервис не вернул текст ответа");
    }
    return text.trim();
}

function buildPrompt(
    cars: CarForAnalysis[],
    marketContext: string | null,
    purchaseFee: number,
    saleFee: number,
    bidMarkupOverMmr: number,
    targetMarkupOverCost: number,
    language: string
): string {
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

    const benchmarkInstructions = `
GROUND TRUTH — REAL HOUSTON MARKET DATA (context for your comment/riskLevel judgement only —
minBid/maxBid/targetPrice are computed separately by fixed formula, see below, do not try to
override them):
Each car may include a "marketBenchmark" object computed from actual completed sales in Houston
(field "suggestedTargetPrice" = realistic resale price derived from real comps, "basis" tells you
whether it was matched on exact model, on make average, or a global fallback, "sampleSize" is how
many real comps back it up). Use it only to note in "comment" when a car's fixed target price looks
unusually high or low relative to typical real-world comps for that model — not to compute the price.

Aggregate markup-over-MMR by make, from the same real dataset:
${marketContext ?? "(нет данных)"}
`;

    const bidFormulaInstructions = `
FIXED BIDDING FORMULA — do NOT estimate these yourself, just echo the math (the server recomputes
them anyway, so getting this exactly right matters less than getting titleStatus/riskLevel/comment right):
- If mmr is provided: minBid = mmr, maxBid = mmr + ${bidMarkupOverMmr}.
- If mmr is missing: estimate minBid/maxBid from general market knowledge instead.
- targetPrice = maxBid + purchaseFee + ${targetMarkupOverCost} (target price is total cost basis plus a fixed margin — NOT based on mmr directly).
`;

    const feeInstructions = `
FIXED FEES — the user set these before running the analysis. Use EXACTLY these two numbers for
EVERY car, do not guess your own, do not vary them car-to-car:
- purchaseFee = ${purchaseFee} USD
- saleFee = ${saleFee} USD
`;

    return `You are an expert used-car flipping analyst in the US (Texas). You are given a list of cars sourced from a dealer auction (CarMax Auctions / ADESA). For EACH car, estimate a realistic flip plan. Since minBid/maxBid/targetPrice follow a fixed formula (see below) and purchaseFee/saleFee are fixed too, expectedProfit will come out identical for every car that has an mmr — so rank cars from BEST to WORST primarily by riskLevel/titleStatus/openComplaints (lowest risk first), using expectedProfit only as a tiebreaker.
${benchmarkInstructions}${bidFormulaInstructions}${feeInstructions}
For each car, produce:
- titleStatus: short summary of title/accident status. Use the "knownDamage" list and "reportExcerpt" (an AutoCheck-style report, if provided) to judge this. If no data at all, say "Unknown — check AutoCheck".
- openComplaints: short summary of any open recalls/complaints found in reportExcerpt, or "Unknown" if not available.
- ownersCount: number of previous owners if it can be inferred from reportExcerpt, else "Unknown".
- minBid / maxBid: follow the FIXED BIDDING FORMULA above.
- purchaseFee: exactly ${purchaseFee} (the fixed fee above).
- targetPrice: follow the FIXED BIDDING FORMULA above.
- saleFee: exactly ${saleFee} (the fixed fee above).
- netProceeds: targetPrice - saleFee.
- expectedProfit: netProceeds - (maxBid + purchaseFee).
- riskLevel: "low" | "medium" | "high" based ONLY on title status (salvage/rebuilt/flood/lemon/branded
  vs. clean) and accident/damage history. Ignore mileage, open recalls/complaints, and owner count when
  choosing this value — those still go in their own fields/comment, just not into riskLevel.
- comment: NOT a narrative summary — a dense list of concrete FACTS from "reportExcerpt" (the vehicle
  history report) and "knownDamage", written IN ${language.toUpperCase()} (always ${language}, regardless of source language). Format as
  short fact lines separated by " • " (no filler sentences, no restating the ranking logic).
  Prioritize in this order:
  1. The most important/suspicious first: serious accidents, frame or airbag damage, salvage/rebuilt/flood/
     lemon title, odometer discrepancies (rollback, TMU/"exceeds mechanical limits", differing readings
     across records), unresolved recalls, commercial use (taxi/rideshare/rental) — if any of these exist,
     they must come first.
  2. Then other relevant facts: specific dates/places of accidents if present, damage type (front/rear/side,
     severity), number of owners, mileage vs vehicle age, title status if clean.
  3. Do not write generic phrases without facts ("there was some damage") — name the specifics from the
     report, or do not mention the item at all.
  If reportExcerpt is missing or too thin, write just a short ${language} equivalent of: "History report
  unavailable — accidents and mileage not verified" plus any facts available from knownDamage. Never invent
  facts not present in the input data. Keep it compact: facts only, no summary sentence at the end.

Return ONLY strict JSON, no markdown, in this exact shape:
{"results": [{"id": "...", "titleStatus": "...", "openComplaints": "...", "ownersCount": "...", "minBid": 0, "maxBid": 0, "purchaseFee": 0, "targetPrice": 0, "saleFee": 0, "netProceeds": 0, "expectedProfit": 0, "riskLevel": "low", "comment": "..."}]}

The "results" array MUST be sorted from the BEST deal to the WORST, per the ranking rule above (risk-first, expectedProfit as tiebreaker). Include every car id from the input, exactly once.

Cars:
${carsJson}`;
}

// Перенесено сюда из расширения auction-to-marketplace-extension (раньше жило
// в его gemini.js и требовало, чтобы пользователь вручную вписывал Gemini API
// key в настройки расширения) — теперь фото правятся прямо в модалке
// "Отправить в Facebook" на дашборде, используя уже настроенный на сервере
// GEMINI_API_KEY. Номерной знак больше не добавляется — единственная опция,
// которая осталась, это замена фона, поэтому здесь нет настраиваемых
// параметров: функция всегда делает ровно одно и то же.
async function fetchImageAsDataUrl(url: string): Promise<string> {
    if (url.startsWith("data:")) return url;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error("Не удалось скачать фото: HTTP " + resp.status);
    const buffer = Buffer.from(await resp.arrayBuffer());
    const contentType = resp.headers.get("content-type") || "image/jpeg";
    return `data:${contentType};base64,${buffer.toString("base64")}`;
}

function dataUrlParts(dataUrl: string): { mimeType: string; base64: string } | null {
    const match = dataUrl.match(/^data:([^;]+);base64,([\s\S]*)$/);
    if (!match) return null;
    return { mimeType: match[1], base64: match[2] };
}

// Заменяет фон фото на привлекательную парковку жилого комплекса с
// деревьями и заботится о номерном знаке (либо заблюривает уже видимый,
// либо добавляет заблюренный на штатное место, если его не видно) —
// машина сама по себе не должна меняться (тот же угол, цвета, форма,
// освещение).
export async function editCarPhoto(apiKey: string, imageUrl: string): Promise<string> {
    const instructions = [
        "Replace only the background of this photo with an attractive apartment complex parking lot setting — clean paved parking area, nicely landscaped with lush green trees and soft natural daylight.",
        "Handle the license plate: if this photo shows a visible license plate, make it heavily blurred/out-of-focus so that no digit or letter is readable. If no plate is visible, add a plate-shaped mount in the correct standard location for this angle (front or rear plate bracket, whichever applies), sized, angled and lit naturally to match the vehicle and photo perspective, and make that added plate heavily blurred too — just a plausible blurred plate-colored rectangle, with no specific legible characters rendered on it. Either way, nobody should be able to read any plate number in the final image.",
        "Keep the vehicle itself completely unchanged otherwise: same angle, same colors, same shape, same body lighting and reflections. Do not add any other text, logos, or watermarks.",
    ];

    const dataUrl = await fetchImageAsDataUrl(imageUrl);
    const parts = dataUrlParts(dataUrl);
    if (!parts) {
        throw new Error("Не удалось прочитать исходное фото");
    }

    const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_IMAGE_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [
                    {
                        parts: [
                            { text: instructions.join(" ") },
                            { inlineData: { mimeType: parts.mimeType, data: parts.base64 } },
                        ],
                    },
                ],
                generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
            }),
        }
    );

    const data = await resp.json();
    if (!resp.ok) {
        throw new Error(data?.error?.message || "Ошибка ИИ-сервиса");
    }

    const outParts: Array<{ inlineData?: { mimeType: string; data: string } }> = data?.candidates?.[0]?.content?.parts || [];
    const imgPart = outParts.find((p) => p.inlineData);
    if (!imgPart || !imgPart.inlineData) {
        throw new Error("ИИ-сервис не вернул обработанное изображение");
    }
    return `data:${imgPart.inlineData.mimeType};base64,${imgPart.inlineData.data}`;
}