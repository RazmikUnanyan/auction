"use client";

import { useState } from "react";
import Link from "next/link";
import type { CarWithParsed } from "@/lib/car";

interface AiResult {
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

const RISK_LABEL: Record<AiResult["riskLevel"], string> = {
    low: "Низкий",
    medium: "Средний",
    high: "Высокий",
};

function fmt(n: number | undefined) {
    if (n === undefined || Number.isNaN(n)) return "—";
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

export default function AiAnalysisPanel({ cars: initialCars }: { cars: CarWithParsed[] }) {
    const [cars, setCars] = useState(initialCars);
    const [uploadingId, setUploadingId] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [results, setResults] = useState<AiResult[] | null>(null);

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

    async function runAnalysis() {
        setLoading(true);
        setError(null);
        setResults(null);
        try {
            const resp = await fetch("/api/analyze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ carIds: cars.map((c) => c.id) }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || "Ошибка анализа");
            setResults(data.results);
        } catch (e) {
            setError(e instanceof Error ? e.message : "Неизвестная ошибка");
        } finally {
            setLoading(false);
        }
    }

    const carById = new Map(cars.map((c) => [c.id, c]));

    return (
        <div>
            <div className="card" style={{ padding: 16, marginBottom: 16 }}>
                <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 12 }}>
                    При желании догрузи файл отчёта (AutoCheck и т.п.) по каждой машине — если это HTML,
                    ИИ прочитает его текст и учтёт ДТП/титул/владельцев при оценке. Без файла ИИ оценит
                    риски по тому, что уже есть (пробег, повреждения, MMR).
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {cars.map((car) => (
                        <div key={car.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13.5 }}>
                            <span style={{ minWidth: 220 }}>{car.year} {car.make} {car.model} {car.trim}</span>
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
                </div>
            </div>

            <button className="btn btn-primary" onClick={runAnalysis} disabled={loading}>
                {loading ? "Анализирую…" : "🤖 Запустить анализ"}
            </button>

            {error && (
                <p style={{ color: "var(--danger-text)", fontSize: 13, marginTop: 12 }}>{error}</p>
            )}

            {results && (
                <div className="card table-wrap" style={{ padding: 16, marginTop: 16 }}>
                    <table className="data-table" style={{ minWidth: 1400 }}>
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
                        </tr>
                        </thead>
                        <tbody>
                        {results.map((r, i) => {
                            const car = carById.get(r.id);
                            if (!car) return null;
                            return (
                                <tr key={r.id}>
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
                                    <td style={{ minWidth: 160 }}>{r.titleStatus}</td>
                                    <td style={{ minWidth: 140 }}>{r.openComplaints}</td>
                                    <td>{r.ownersCount}</td>
                                    <td className="cell-highlight">{fmt(r.minBid)}</td>
                                    <td className="cell-highlight">{fmt(r.maxBid)}</td>
                                    <td>{fmt(r.purchaseFee)}</td>
                                    <td>{fmt(r.maxBid + r.purchaseFee)}</td>
                                    <td className="cell-highlight">{fmt(r.targetPrice)}</td>
                                    <td>{fmt(r.saleFee)}</td>
                                    <td>{fmt(r.netProceeds)}</td>
                                    <td style={{ fontWeight: 700, color: r.expectedProfit >= 0 ? "var(--success-text)" : "var(--danger-text)" }}>
                                        {fmt(r.expectedProfit)}
                                    </td>
                                    <td>
                      <span className={
                          "badge " + (r.riskLevel === "low" ? "badge-success" : r.riskLevel === "high" ? "badge-danger" : "badge-neutral")
                      }>
                        {RISK_LABEL[r.riskLevel]}
                      </span>
                                    </td>
                                    <td style={{ minWidth: 220, fontSize: 13 }}>{r.comment}</td>
                                </tr>
                            );
                        })}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}