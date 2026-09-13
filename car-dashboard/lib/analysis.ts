// Бизнес-логика для рейтинга перспективности сделок (страница /compare).
//
// ВАЖНО, честно: это стартовые формулы, а не точная наука. Особенно —
// "целевая цена продажи": она считается как MMR × наценка, где наценка
// уменьшается при рисках (пробег, ДТП, титул, отзывы, кол-во владельцев).
// Реальная цена на Facebook Marketplace зависит от спроса на конкретную
// модель в твоём регионе, чего у нас в данных нет. Подставленное значение —
// это отправная точка, которую стоит подправить своими руками по рынку;
// как только тронешь поле "Целевая цена" вручную — дальше расчёт идёт уже
// от твоего числа.
//
// Комиссии покупки/продажи по умолчанию — плоские константы ($600), как
// было в твоём примере. Их тоже можно менять по каждой машине отдельно.

export const DEFAULT_PURCHASE_FEE = 600;
export const DEFAULT_SALE_FEE = 600;
const DEFAULT_MARKUP = 1.6; // база: целимся продать на 60% дороже MMR

export function toNum(value: string | null | undefined): number | null {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(String(value).replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : null;
}

export type RiskLevel = "low" | "medium" | "high";

export interface AnalysisInput {
    mmr: string | null | undefined;
    mileage: string | null | undefined;
    damageCount: number;
    titleStatus: string | null | undefined;
    openComplaints: string | null | undefined;
    ownersCount: string | null | undefined;
    minBid: string | null | undefined;
    maxBid: string | null | undefined;
    purchaseFee: string | null | undefined;
    targetPrice: string | null | undefined;
    saleFee: string | null | undefined;
}

export interface AnalysisResult {
    riskLevel: RiskLevel;
    riskScore: number; // 0 (без рисков) .. 1+ (много рисков)
    suggestedTargetPrice: number | null;
    minBid: number | null;
    maxBid: number | null;
    purchaseFee: number;
    maxCostBasis: number | null; // макс. ставка + комиссия покупки
    targetPrice: number | null; // введённая вручную ИЛИ автоподсказка
    saleFee: number;
    netProceeds: number | null; // целевая цена − комиссия продажи
    expectedProfit: number | null; // чистая выручка − себестоимость макс.
}

function computeRiskScore(input: AnalysisInput): number {
    let score = 0;

    const mileage = toNum(input.mileage);
    if (mileage !== null) {
        if (mileage > 150000) score += 0.25;
        else if (mileage > 100000) score += 0.1;
    }

    score += Math.min(input.damageCount * 0.05, 0.2);

    const title = (input.titleStatus || "").toLowerCase();
    if (/salvage|rebuilt|flood|lien|junk|frame/.test(title)) score += 0.35;
    else if (/prior lease|prior rental/.test(title)) score += 0.05;

    const complaints = toNum(input.openComplaints);
    if (complaints !== null && complaints > 0) {
        score += Math.min(complaints * 0.08, 0.25);
    } else if (/remedy unknown|not availab/i.test(input.openComplaints || "")) {
        score += 0.1;
    }

    const owners = toNum(input.ownersCount);
    if (owners !== null && owners > 2) {
        score += Math.min((owners - 2) * 0.05, 0.15);
    }

    return score;
}

export function riskLevelFromScore(score: number): RiskLevel {
    if (score >= 0.35) return "high";
    if (score >= 0.15) return "medium";
    return "low";
}

export function analyzeCar(input: AnalysisInput): AnalysisResult {
    const mmr = toNum(input.mmr);
    const riskScore = computeRiskScore(input);
    const riskLevel = riskLevelFromScore(riskScore);

    const markup = Math.max(1.15, Math.min(1.8, DEFAULT_MARKUP - riskScore));
    const suggestedTargetPrice = mmr !== null ? Math.round((mmr * markup) / 50) * 50 : null;

    const minBid = toNum(input.minBid) ?? mmr;
    const maxBid = toNum(input.maxBid) ?? (mmr !== null ? Math.round(mmr * 1.1) : null);
    const purchaseFee = toNum(input.purchaseFee) ?? DEFAULT_PURCHASE_FEE;
    const saleFee = toNum(input.saleFee) ?? DEFAULT_SALE_FEE;
    const targetPrice = toNum(input.targetPrice) ?? suggestedTargetPrice;

    const maxCostBasis = maxBid !== null ? maxBid + purchaseFee : null;
    const netProceeds = targetPrice !== null ? targetPrice - saleFee : null;
    const expectedProfit =
        netProceeds !== null && maxCostBasis !== null ? netProceeds - maxCostBasis : null;

    return {
        riskLevel,
        riskScore,
        suggestedTargetPrice,
        minBid,
        maxBid,
        purchaseFee,
        maxCostBasis,
        targetPrice,
        saleFee,
        netProceeds,
        expectedProfit,
    };
}