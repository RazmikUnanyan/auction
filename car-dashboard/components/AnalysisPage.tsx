"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { CarWithParsed } from "@/lib/car";
import type { Comp } from "@/lib/flipper-comps";
import MarketInsights from "@/components/MarketInsights";

const RISK_LABEL: Record<string, string> = {
    low: "Низкий",
    medium: "Средний",
    high: "Высокий",
};

type Preset = "flipper" | "dealer";

function fmt(n: number | null | undefined) {
    if (n === null || n === undefined || Number.isNaN(n)) return "—";
    return "$" + Math.round(n).toLocaleString();
}

function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string).split(",")[1] || "");
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function publishToFacebook(carId: string) {
    const apiBase = window.location.origin;
    const url = `https://www.facebook.com/marketplace/create/vehicle?fillFromApp=${carId}&apiBase=${encodeURIComponent(apiBase)}`;
    window.open(url, "_blank");
}

export default function AnalysisPage({
                                         cars: initialCars,
                                         initialSelectedIds = [],
                                         comps = [],
                                     }: {
    cars: CarWithParsed[];
    initialSelectedIds?: string[];
    // Сырые данные из MarketComp (таблица Houston как точка истины).
    // Прокинь их из серверного page.tsx через getAllComps() из lib/flipper-comps.ts —
    // сама эта страница клиентская и Prisma дёргать напрямую не может.
    comps?: Comp[];
}) {
    const [cars, setCars] = useState(initialCars);
    const [selected, setSelected] = useState<Set<string>>(new Set(initialSelectedIds));
    const [uploadingId, setUploadingId] = useState<string | null>(null);
    const [removingId, setRemovingId] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [preset, setPreset] = useState<Preset>("flipper");
    const [showInsights, setShowInsights] = useState(false);

    function toggle(id: string) {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    async function uploadReport(carId: string, file: File) {
        setUploadingId(carId);
        try {
            const dataBase64 = await fileToBase64(file);
            await fetch(`/api/cars/${carId}/report`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ fileName: file.name, fileType: file.type, dataBase64 }),
            });
            setCars((prev) => prev.map((c) => (c.id === carId ? { ...c, hasReport: true } : c)));
        } finally {
            setUploadingId(null);
        }
    }

    async function removeFromResults(carId: string) {
        setRemovingId(carId);
        try {
            await fetch(`/api/cars/${carId}/analysis`, { method: "DELETE" });
            setCars((prev) =>
                prev.map((c) =>
                    c.id === carId
                        ? {
                            ...c,
                            aiTitleStatus: null,
                            aiOpenComplaints: null,
                            aiOwnersCount: null,
                            aiMinBid: null,
                            aiMaxBid: null,
                            aiPurchaseFee: null,
                            aiTargetPrice: null,
                            aiSaleFee: null,
                            aiNetProceeds: null,
                            aiExpectedProfit: null,
                            aiRiskLevel: null,
                            aiComment: null,
                        }
                        : c
                )
            );
        } finally {
            setRemovingId(null);
        }
    }

    async function runAnalysis() {
        if (selected.size < 2) return;
        setLoading(true);
        setError(null);
        try {
            const resp = await fetch("/api/analyze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ carIds: Array.from(selected), preset }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || "Ошибка анализа");

            // Результат уже сохранён на сервере — обновляем локальное состояние,
            // чтобы таблица ниже перерисовалась сразу, без перезагрузки страницы.
            const byId = new Map(data.results.map((r: { id: string }) => [r.id, r]));
            setCars((prev) =>
                prev.map((c) => {
                    const r = byId.get(c.id) as
                        | {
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
                        riskLevel: string;
                        comment: string;
                    }
                        | undefined;
                    if (!r) return c;
                    return {
                        ...c,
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
                    };
                })
            );
        } catch (e) {
            setError(e instanceof Error ? e.message : "Неизвестная ошибка");
        } finally {
            setLoading(false);
        }
    }

    // Показываем в результатах все машины, у которых уже есть сохранённый
    // анализ (из любого прошлого запуска) — не только из текущего выбора.
    // Именно за счёт этого результат переживает перезагрузку страницы.
    const analyzed = useMemo(
        () =>
            cars
                .filter((c) => c.aiExpectedProfit !== null && c.aiExpectedProfit !== undefined)
                .sort((a, b) => (b.aiExpectedProfit ?? 0) - (a.aiExpectedProfit ?? 0)),
        [cars]
    );

    return (
        <div>
            <div className="card" style={{ padding: 16, marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
                    <label style={{ fontSize: 13, color: "var(--text-muted)" }}>Пресет:</label>
                    <select
                        value={preset}
                        onChange={(e) => setPreset(e.target.value as Preset)}
                        className="select"
                        style={{ minWidth: 160 }}
                    >
                        <option value="flipper">Флипер</option>
                        <option value="dealer">Дилер</option>
                    </select>
                    {preset === "dealer" && (
                        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                            (пока заглушка — логика дилера не подключена)
                        </span>
                    )}
                    {comps.length > 0 && (
                        <button className="btn btn-outline btn-sm" onClick={() => setShowInsights((v) => !v)}>
                            {showInsights ? "Скрыть аналитику рынка" : "📊 Аналитика рынка"}
                        </button>
                    )}
                </div>

                <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 12 }}>
                    Отметь машины для сравнения (минимум 2). При желании догрузи файл отчёта (AutoCheck и
                    т.п.) по каждой — если это HTML, ИИ прочитает его текст. Фото машин в анализ не
                    отправляются — только текстовые данные (VIN, пробег, MMR, повреждения, отчёт).
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320, overflowY: "auto" }}>
                    {cars
                        .filter((car) => selected.has(car.id))
                        .map((car) => (
                            <div key={car.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13.5 }}>
                                <input type="checkbox" checked={selected.has(car.id)} onChange={() => toggle(car.id)} />
                                <span style={{ minWidth: 220 }}>
                                    {car.year} {car.make} {car.model} {car.trim}
                                </span>
                                <span style={{ color: "var(--text-muted)" }}>{car.mmr ? `MMR $${car.mmr}` : ""}</span>
                                {car.hasReport && (
                                    <a href={`/api/cars/${car.id}/report`} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
                                        📄 Файл ↗
                                    </a>
                                )}
                                <label style={{ fontSize: 12, color: "var(--primary)", cursor: "pointer" }}>
                                    {uploadingId === car.id ? "Загружаю…" : car.hasReport ? "Заменить отчёт" : "Загрузить отчёт"}
                                    <input
                                        type="file"
                                        accept=".html,.htm,.pdf"
                                        style={{ display: "none" }}
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file) uploadReport(car.id, file);
                                            e.target.value = "";
                                        }}
                                    />
                                </label>
                            </div>
                        ))}
                    {cars.length === 0 && <p style={{ color: "var(--text-muted)" }}>Машин пока нет.</p>}
                </div>
            </div>

            {showInsights && <MarketInsights comps={comps} />}

            <button className="btn btn-primary" onClick={runAnalysis} disabled={loading || selected.size < 2}>
                {loading ? "Анализирую…" : `🤖 Запустить анализ (${selected.size})`}
            </button>

            {error && <p style={{ color: "var(--danger-text)", fontSize: 13, marginTop: 12 }}>{error}</p>}

            {analyzed.length > 0 && (
                <div className="card table-wrap" style={{ padding: 16, marginTop: 16 }}>
                    <table className="data-table" style={{ minWidth: 1500 }}>
                        <thead>
                        <tr>
                            <th style={{ cursor: "default" }}>Ранг</th>
                            <th style={{ cursor: "default" }}>Авто</th>
                            <th style={{ cursor: "default" }}>VIN (посл. 6)</th>
                            <th style={{ cursor: "default" }}>Пробег</th>
                            <th style={{ cursor: "default" }}>MMR</th>
                            <th style={{ cursor: "default" }}>ДТП / Титул</th>
                            <th style={{ cursor: "default" }}>Открытые отзывы</th>
                            <th style={{ cursor: "default" }}>Владельцев</th>
                            <th style={{ cursor: "default" }}>Мин. ставка</th>
                            <th style={{ cursor: "default" }}>Макс. ставка</th>
                            <th style={{ cursor: "default" }}>Комиссия покупки</th>
                            <th style={{ cursor: "default" }}>Себестоимость макс.</th>
                            <th style={{ cursor: "default" }}>Целевая цена</th>
                            <th style={{ cursor: "default" }}>Комиссия продажи</th>
                            <th style={{ cursor: "default" }}>Чистая выручка</th>
                            <th style={{ cursor: "default" }}>Ожидаемая прибыль</th>
                            <th style={{ cursor: "default" }}>Риск</th>
                            <th style={{ cursor: "default" }}>Комментарий ИИ</th>
                            <th style={{ cursor: "default" }}></th>
                        </tr>
                        </thead>
                        <tbody>
                        {analyzed.map((car, i) => (
                            <tr key={car.id}>
                                <td style={{ fontWeight: 700 }}>{i + 1}</td>
                                <td>
                                    <Link href={`/cars/${car.id}`} className="link">
                                        {car.year} {car.make} {car.model}
                                    </Link>
                                    {car.trim && <div style={{ color: "var(--text-muted)", fontSize: 12 }}>{car.trim}</div>}
                                </td>
                                <td className="mono">{(car.vin || "").slice(-6) || "—"}</td>
                                <td>{car.mileage ? Number(car.mileage).toLocaleString() : "—"}</td>
                                <td>{car.mmr ? `$${car.mmr}` : "—"}</td>
                                <td style={{ minWidth: 160 }}>{car.aiTitleStatus}</td>
                                <td style={{ minWidth: 140 }}>{car.aiOpenComplaints}</td>
                                <td>{car.aiOwnersCount}</td>
                                <td className="cell-highlight">{fmt(car.aiMinBid)}</td>
                                <td className="cell-highlight">{fmt(car.aiMaxBid)}</td>
                                <td>{fmt(car.aiPurchaseFee)}</td>
                                <td>{fmt((car.aiMaxBid ?? 0) + (car.aiPurchaseFee ?? 0))}</td>
                                <td className="cell-highlight">{fmt(car.aiTargetPrice)}</td>
                                <td>{fmt(car.aiSaleFee)}</td>
                                <td>{fmt(car.aiNetProceeds)}</td>
                                <td
                                    style={{
                                        fontWeight: 700,
                                        color: (car.aiExpectedProfit ?? 0) >= 0 ? "var(--success-text)" : "var(--danger-text)",
                                    }}
                                >
                                    {fmt(car.aiExpectedProfit)}
                                </td>
                                <td>
                                        <span
                                            className={
                                                "badge " +
                                                (car.aiRiskLevel === "low"
                                                    ? "badge-success"
                                                    : car.aiRiskLevel === "high"
                                                        ? "badge-danger"
                                                        : "badge-neutral")
                                            }
                                        >
                                            {RISK_LABEL[car.aiRiskLevel || ""] || "—"}
                                        </span>
                                </td>
                                <td style={{ minWidth: 220, fontSize: 13 }}>{car.aiComment}</td>
                                <td style={{ whiteSpace: "nowrap" }}>
                                    <button
                                        className="btn btn-accent btn-sm"
                                        style={{ marginRight: 6 }}
                                        onClick={() => publishToFacebook(car.id)}
                                    >
                                        В Facebook
                                    </button>
                                    <button
                                        className="btn btn-outline btn-sm"
                                        onClick={() => removeFromResults(car.id)}
                                        disabled={removingId === car.id}
                                    >
                                        {removingId === car.id ? "…" : "Удалить"}
                                    </button>
                                </td>
                            </tr>
                        ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}