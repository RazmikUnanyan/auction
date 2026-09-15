"use client";

import { useMemo } from "react";
import type { Comp } from "@/lib/flipper-comps";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

interface ModelStat {
    make: string;
    model: string;
    count: number;
    avgMileage: number;
    avgPurchase: number; // MMR — примерная цена покупки на аукционе
    avgSale: number; // Price — реальная цена продажи в рознице
    spreadAbs: number;
    spreadPct: number;
}

function fmtMoney(n: number) {
    return "$" + Math.round(n).toLocaleString();
}

function buildModelStats(comps: Comp[]): ModelStat[] {
    const byModel = new Map<string, Comp[]>();
    for (const c of comps) {
        const key = `${c.make}|${c.model}`;
        const list = byModel.get(key) ?? [];
        list.push(c);
        byModel.set(key, list);
    }
    const stats: ModelStat[] = [];
    for (const [key, list] of byModel) {
        const [make, model] = key.split("|");
        const avgMileage = list.reduce((a, c) => a + c.mileage, 0) / list.length;
        const avgPurchase = list.reduce((a, c) => a + c.mmr, 0) / list.length;
        const avgSale = list.reduce((a, c) => a + c.price, 0) / list.length;
        stats.push({
            make,
            model,
            count: list.length,
            avgMileage,
            avgPurchase,
            avgSale,
            spreadAbs: avgSale - avgPurchase,
            spreadPct: ((avgSale - avgPurchase) / avgPurchase) * 100,
        });
    }
    return stats;
}

function buildMileageHistogram(comps: Comp[]) {
    // бакеты по 20k миль
    const bucketSize = 20000;
    const buckets = new Map<number, number>();
    for (const c of comps) {
        const b = Math.floor(c.mileage / bucketSize) * bucketSize;
        buckets.set(b, (buckets.get(b) ?? 0) + 1);
    }
    return [...buckets.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([bucket, count]) => ({
            label: `${(bucket / 1000).toFixed(0)}–${((bucket + bucketSize) / 1000).toFixed(0)}k`,
            count,
        }));
}

export default function MarketInsights({ comps }: { comps: Comp[] }) {
    const modelStats = useMemo(() => buildModelStats(comps), [comps]);

    const byFrequency = useMemo(
        () => [...modelStats].sort((a, b) => b.count - a.count).slice(0, 8),
        [modelStats]
    );

    const bySpread = useMemo(
        () =>
            [...modelStats]
                .filter((s) => s.count >= 2) // отсекаем разовые совпадения — недостаточно данных
                .sort((a, b) => b.spreadPct - a.spreadPct)
                .slice(0, 8),
        [modelStats]
    );

    const mileageHist = useMemo(() => buildMileageHistogram(comps), [comps]);

    const kpis = useMemo(() => {
        if (comps.length === 0) return null;
        const avgPurchase = comps.reduce((a, c) => a + c.mmr, 0) / comps.length;
        const avgSale = comps.reduce((a, c) => a + c.price, 0) / comps.length;
        const avgSpreadPct = comps.reduce((a, c) => a + ((c.price - c.mmr) / c.mmr) * 100, 0) / comps.length;
        return { count: comps.length, avgPurchase, avgSale, avgSpreadPct };
    }, [comps]);

    if (comps.length === 0) return null;

    return (
        <div className="card" style={{ padding: 20, marginBottom: 16 }}>
            <div style={{ marginBottom: 20 }}>
                <h3 style={{ margin: 0, fontSize: 17 }}>Аналитика рынка Houston</h3>
                <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-muted)" }}>
                    На основе {comps.length} реальных сделок — точка истины для оценки цены покупки и продажи
                </p>
            </div>

            {/* KPI */}
            {kpis && (
                <div
                    style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                        gap: 12,
                        marginBottom: 24,
                    }}
                >
                    <KpiCard label="Сделок в базе" value={String(kpis.count)} />
                    <KpiCard label="Средняя покупка (MMR)" value={fmtMoney(kpis.avgPurchase)} />
                    <KpiCard label="Средняя продажа" value={fmtMoney(kpis.avgSale)} />
                    <KpiCard
                        label="Средний спред"
                        value={`+${kpis.avgSpreadPct.toFixed(0)}%`}
                        accent="success"
                    />
                </div>
            )}

            {/* Топ моделей по частоте — что чаще всего встречается */}
            <SectionTitle
                title="Какие машины встречаются чаще всего"
                subtitle="Модели с наибольшим числом сделок — по ним больше всего данных для уверенной оценки"
            />
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 24 }}>
                {byFrequency.map((s) => (
                    <FrequencyRow key={`${s.make}-${s.model}`} stat={s} maxCount={byFrequency[0].count} />
                ))}
            </div>

            {/* Покупка vs Продажа по топ моделям */}
            <SectionTitle
                title="Цена покупки vs цена продажи"
                subtitle="Серая часть — сколько стоит на аукционе (MMR), зелёная — насколько дороже уходит в рознице"
            />
            <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 24 }}>
                {byFrequency.map((s) => (
                    <PurchaseSaleRow
                        key={`${s.make}-${s.model}`}
                        stat={s}
                        maxValue={Math.max(...byFrequency.map((x) => x.avgSale))}
                    />
                ))}
            </div>

            {/* Распределение пробега */}
            <SectionTitle
                title="Распределение по пробегу"
                subtitle="Где сосредоточена основная масса сделок — там оценка точнее"
            />
            <ResponsiveContainer width="100%" height={180}>
                <BarChart data={mileageHist} margin={{ left: 0, right: 16, top: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Bar dataKey="count" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                </BarChart>
            </ResponsiveContainer>

            {/* Ранжирование по выгодности flip'а */}
            <SectionTitle
                title="Лучшие модели для перепродажи"
                subtitle="Ранжировано по спреду между покупкой и продажей — это модели, где потенциальная маржа выше всего (при n ≥ 2)"
                style={{ marginTop: 24 }}
            />
            <div className="table-wrap">
                <table className="data-table" style={{ minWidth: 640 }}>
                    <thead>
                    <tr>
                        <th style={{ cursor: "default" }}>Модель</th>
                        <th style={{ cursor: "default" }}>Сделок</th>
                        <th style={{ cursor: "default" }}>Ср. пробег</th>
                        <th style={{ cursor: "default" }}>Покупка</th>
                        <th style={{ cursor: "default" }}>Продажа</th>
                        <th style={{ cursor: "default" }}>Спред</th>
                    </tr>
                    </thead>
                    <tbody>
                    {bySpread.map((s) => (
                        <tr key={`${s.make}-${s.model}`}>
                            <td>
                                {s.make} {s.model}
                            </td>
                            <td>{s.count}</td>
                            <td>{Math.round(s.avgMileage).toLocaleString()} mi</td>
                            <td>{fmtMoney(s.avgPurchase)}</td>
                            <td>{fmtMoney(s.avgSale)}</td>
                            <td style={{ fontWeight: 700, color: "var(--success-text)" }}>
                                +{fmtMoney(s.spreadAbs)} ({s.spreadPct.toFixed(0)}%)
                            </td>
                        </tr>
                    ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function KpiCard({
                     label,
                     value,
                     accent,
                 }: {
    label: string;
    value: string;
    accent?: "success";
}) {
    return (
        <div
            style={{
                border: "1px solid var(--border)",
                borderRadius: 10,
                padding: "12px 14px",
                background: "var(--surface-muted, transparent)",
            }}
        >
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>{label}</div>
            <div
                style={{
                    fontSize: 20,
                    fontWeight: 700,
                    color: accent === "success" ? "var(--success-text)" : "inherit",
                }}
            >
                {value}
            </div>
        </div>
    );
}

function SectionTitle({
                          title,
                          subtitle,
                          style,
                      }: {
    title: string;
    subtitle: string;
    style?: React.CSSProperties;
}) {
    return (
        <div style={{ marginBottom: 10, ...style }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{title}</div>
            <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{subtitle}</div>
        </div>
    );
}

function PurchaseSaleRow({ stat, maxValue }: { stat: ModelStat; maxValue: number }) {
    const purchasePct = Math.max(2, (stat.avgPurchase / maxValue) * 100);
    const salePct = Math.max(purchasePct + 2, (stat.avgSale / maxValue) * 100);

    return (
        <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>
                    {stat.make} {stat.model}
                </span>
                <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                    {fmtMoney(stat.avgPurchase)} → {fmtMoney(stat.avgSale)}{" "}
                    <span style={{ color: "var(--success-text)", fontWeight: 600 }}>
                        (+{stat.spreadPct.toFixed(0)}%)
                    </span>
                </span>
            </div>
            <div style={{ position: "relative", height: 16, background: "var(--border)", borderRadius: 4 }}>
                {/* зелёный трек до цены продажи — розничная стоимость целиком */}
                <div
                    style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        bottom: 0,
                        width: `${salePct}%`,
                        background: "var(--success-text)",
                        borderRadius: 4,
                        opacity: 0.85,
                    }}
                />
                {/* серый трек поверх — до цены покупки, показывает где заканчивается MMR */}
                <div
                    style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        bottom: 0,
                        width: `${purchasePct}%`,
                        background: "var(--text-muted)",
                        borderRadius: 4,
                    }}
                />
            </div>
        </div>
    );
}

function FrequencyRow({ stat, maxCount }: { stat: ModelStat; maxCount: number }) {
    const widthPct = Math.max(6, (stat.count / maxCount) * 100);
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: "clamp(90px, 26vw, 170px)", fontSize: 13, flexShrink: 0 }}>
                {stat.make} {stat.model}
            </div>
            <div style={{ flex: 1, background: "var(--border)", borderRadius: 4, height: 18, position: "relative" }}>
                <div
                    style={{
                        width: `${widthPct}%`,
                        background: "var(--primary)",
                        height: "100%",
                        borderRadius: 4,
                    }}
                />
            </div>
            <div style={{ width: 34, fontSize: 12, color: "var(--text-muted)", textAlign: "right", flexShrink: 0 }}>
                {stat.count}
            </div>
        </div>
    );
}