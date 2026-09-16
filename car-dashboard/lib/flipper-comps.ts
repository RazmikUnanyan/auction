// lib/flipper-comps.ts
//
// Точка истины для пресета "Флипер": реальные пары (розничная цена продажи / MMR)
// из таблицы MarketComp в базе. Price = фактическая розничная цена, за которую
// машина ушла на рынке; MMR = оптовая/аукционная стоимость (Manheim). Используется,
// чтобы ИИ считал targetPrice не "из головы", а от реального рыночного бенчмарка.

import { prisma } from "@/lib/prisma"; // общий Prisma-клиент проекта
import type { MarketComp } from "@prisma/client";

// Реэкспортируем тип как Comp — так его удобно импортировать в компонентах,
// не привязываясь к имени Prisma-модели напрямую.
export type Comp = MarketComp;

export interface MakeStat {
    make: string;
    count: number;
    avgMarkupPct: number; // средняя (price-mmr)/mmr * 100
    medianGapAbs: number; // медианная price-mmr, $
}

interface CompsCache {
    comps: Comp[];
    makeStats: MakeStat[];
    globalAvgMarkupPct: number;
    loadedAt: number;
}

let cache: CompsCache | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 минут — уменьши, если компы добавляются часто

// Наблюдение по факту: машины уходят в среднем минимум на $1500 выше MMR,
// даже когда посчитанная по компам % наценка (по модели/марке/глобально)
// даёт меньше. Используется как ПОЛ поверх процентного расчёта в
// estimateRetailTarget — не подменяет его, а не даёт цене уйти ниже.
export const MIN_MARKUP_OVER_MMR_USD = 1500;

function median(nums: number[]): number {
    const s = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function buildMakeStats(comps: Comp[]): MakeStat[] {
    const byMake = new Map<string, Comp[]>();
    for (const c of comps) {
        const list = byMake.get(c.make) ?? [];
        list.push(c);
        byMake.set(c.make, list);
    }
    const stats: MakeStat[] = [];
    for (const [make, list] of byMake) {
        const gapsPct = list.map((c) => ((c.price - c.mmr) / c.mmr) * 100);
        const gapsAbs = list.map((c) => c.price - c.mmr);
        stats.push({
            make,
            count: list.length,
            avgMarkupPct: gapsPct.reduce((a, b) => a + b, 0) / gapsPct.length,
            medianGapAbs: median(gapsAbs),
        });
    }
    return stats.sort((a, b) => a.avgMarkupPct - b.avgMarkupPct);
}

async function loadComps(): Promise<CompsCache> {
    if (cache && Date.now() - cache.loadedAt < CACHE_TTL_MS) return cache;

    const comps = await prisma.marketComp.findMany();
    const makeStats = buildMakeStats(comps);
    const globalAvgMarkupPct =
        comps.length > 0
            ? comps.reduce((a, c) => a + ((c.price - c.mmr) / c.mmr) * 100, 0) / comps.length
            : 100; // разумный дефолт, если таблица вдруг пуста

    cache = { comps, makeStats, globalAvgMarkupPct, loadedAt: Date.now() };
    return cache;
}

export async function getMakeStats(): Promise<MakeStat[]> {
    return (await loadComps()).makeStats;
}

export async function getAllComps(): Promise<Comp[]> {
    return (await loadComps()).comps;
}

/**
 * Оценка реалистичной розничной цены для машины из инвентаря на основе
 * компов как ground truth. Приоритет: точное совпадение модели -> марка -> глобально.
 * Наценка клипается в коридор 40-180%, чтобы редкие выбросы в MMR не ломали расчёт.
 */
export async function estimateRetailTarget(make: string, model: string, mmr: number) {
    const { comps, makeStats, globalAvgMarkupPct } = await loadComps();
    const M = make.toUpperCase();
    const MOD = model.toUpperCase();

    const sameModel = comps.filter((c) => c.make === M && c.model === MOD);

    let markupPct: number;
    let basis: "model" | "make" | "global";

    if (sameModel.length >= 2) {
        markupPct = sameModel.reduce((a, c) => a + ((c.price - c.mmr) / c.mmr) * 100, 0) / sameModel.length;
        basis = "model";
    } else {
        const stat = makeStats.find((s) => s.make === M);
        if (stat) {
            markupPct = stat.avgMarkupPct;
            basis = "make";
        } else {
            markupPct = globalAvgMarkupPct;
            basis = "global";
        }
    }

    const clipped = Math.min(Math.max(markupPct, 40), 180);
    const target = Math.max(Math.round(mmr * (1 + clipped / 100)), Math.round(mmr + MIN_MARKUP_OVER_MMR_USD));
    // Пересчитываем markupPctUsed от итогового target (после пола), чтобы это
    // поле не расходилось с реальной цифрой, которую видит модель и юзер.
    const markupPctUsed = Math.round(((target - mmr) / mmr) * 100);

    return { target, markupPctUsed, basis, sampleSize: sameModel.length };
}

export async function getCompsSummaryForPrompt(): Promise<string> {
    const stats = await getMakeStats();
    return stats.map((s) => `${s.make}: наценка к MMR в среднем ${s.avgMarkupPct.toFixed(0)}%, n=${s.count}`).join("\n");
}