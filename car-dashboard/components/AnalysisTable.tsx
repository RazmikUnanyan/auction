"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { CarWithParsed } from "@/lib/car";
import { analyzeCar, type AnalysisResult } from "@/lib/analysis";

function fmt(n: number | null): string {
    if (n === null || Number.isNaN(n)) return "—";
    return "$" + Math.round(n).toLocaleString();
}

const RISK_LABEL: Record<AnalysisResult["riskLevel"], string> = {
    low: "Низкий",
    medium: "Средний",
    high: "Высокий",
};

type EditableField =
    | "titleStatus" | "openComplaints" | "ownersCount"
    | "minBid" | "maxBid" | "purchaseFee" | "targetPrice" | "saleFee" | "analystNotes";

export default function AnalysisTable({ cars: initialCars }: { cars: CarWithParsed[] }) {
    const [cars, setCars] = useState(initialCars);
    const [savingId, setSavingId] = useState<string | null>(null);
    const [uploadingId, setUploadingId] = useState<string | null>(null);

    async function updateField(carId: string, field: EditableField, value: string) {
        setCars((prev) => prev.map((c) => (c.id === carId ? { ...c, [field]: value } : c)));
        setSavingId(carId);
        try {
            await fetch(`/api/cars/${carId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ [field]: value }),
            });
        } finally {
            setSavingId(null);
        }
    }

    function fileToBase64(file: File): Promise<string> {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                // readAsDataURL даёт "data:<mime>;base64,<...>" — берём только часть после запятой.
                const result = reader.result as string;
                resolve(result.split(",")[1] || "");
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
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

    const ranked = useMemo(() => {
        const withAnalysis = cars.map((car) => ({
            car,
            analysis: analyzeCar({
                mmr: car.mmr,
                mileage: car.mileage,
                damageCount: car.damage.length,
                titleStatus: car.titleStatus,
                openComplaints: car.openComplaints,
                ownersCount: car.ownersCount,
                minBid: car.minBid,
                maxBid: car.maxBid,
                purchaseFee: car.purchaseFee,
                targetPrice: car.targetPrice,
                saleFee: car.saleFee,
            }),
        }));

        return withAnalysis.sort((a, b) => {
            const pa = a.analysis.expectedProfit ?? -Infinity;
            const pb = b.analysis.expectedProfit ?? -Infinity;
            return pb - pa;
        });
    }, [cars]);

    return (
        <div className="table-wrap">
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
                    <th style={{ cursor: "default" }}>Комментарий</th>
                </tr>
                </thead>
                <tbody>
                {ranked.map(({ car, analysis }, i) => (
                    <tr key={car.id}>
                        <td style={{ fontWeight: 700 }}>{i + 1}</td>
                        <td>
                            <Link href={`/cars/${car.id}`} className="link">
                                {car.year} {car.make} {car.model}
                            </Link>
                            {car.trim && <div style={{ color: "var(--text-muted)", fontSize: 12 }}>{car.trim}</div>}
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 2 }}>
                                {car.autocheckUrl && (
                                    <a href={car.autocheckUrl} target="_blank" rel="noreferrer" style={{ fontSize: 11.5 }}>
                                        Ссылка ↗
                                    </a>
                                )}
                                {car.hasReport && (
                                    <a href={`/api/cars/${car.id}/report`} target="_blank" rel="noreferrer" style={{ fontSize: 11.5 }}>
                                        📄 Файл ↗
                                    </a>
                                )}
                            </div>
                            <label style={{ fontSize: 11, color: "var(--primary)", cursor: "pointer" }}>
                                {uploadingId === car.id ? "Загружаю…" : car.hasReport ? "Заменить файл" : "Загрузить отчёт"}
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
                        </td>
                        <td className="mono">{(car.vin || "").slice(-6) || "—"}</td>
                        <td>{car.mileage ? Number(car.mileage).toLocaleString() : "—"}</td>
                        <td>{car.mmr ? `$${car.mmr}` : "—"}</td>
                        <td style={{ minWidth: 160 }}>
                            <EditableCell value={car.titleStatus} placeholder="clean title..." onSave={(v) => updateField(car.id, "titleStatus", v)} />
                        </td>
                        <td style={{ minWidth: 140 }}>
                            <EditableCell value={car.openComplaints} placeholder="0 открытых" onSave={(v) => updateField(car.id, "openComplaints", v)} />
                        </td>
                        <td style={{ minWidth: 70 }}>
                            <EditableCell value={car.ownersCount} placeholder="?" onSave={(v) => updateField(car.id, "ownersCount", v)} />
                        </td>
                        <td className="cell-highlight" style={{ minWidth: 90 }}>
                            <EditableCell value={car.minBid} placeholder={fmt(analysis.minBid)} onSave={(v) => updateField(car.id, "minBid", v)} />
                        </td>
                        <td className="cell-highlight" style={{ minWidth: 90 }}>
                            <EditableCell value={car.maxBid} placeholder={fmt(analysis.maxBid)} onSave={(v) => updateField(car.id, "maxBid", v)} />
                        </td>
                        <td style={{ minWidth: 90 }}>
                            <EditableCell value={car.purchaseFee} placeholder={fmt(analysis.purchaseFee)} onSave={(v) => updateField(car.id, "purchaseFee", v)} />
                        </td>
                        <td>{fmt(analysis.maxCostBasis)}</td>
                        <td className="cell-highlight" style={{ minWidth: 100 }}>
                            <EditableCell value={car.targetPrice} placeholder={fmt(analysis.suggestedTargetPrice)} onSave={(v) => updateField(car.id, "targetPrice", v)} />
                        </td>
                        <td style={{ minWidth: 90 }}>
                            <EditableCell value={car.saleFee} placeholder={fmt(analysis.saleFee)} onSave={(v) => updateField(car.id, "saleFee", v)} />
                        </td>
                        <td>{fmt(analysis.netProceeds)}</td>
                        <td style={{ fontWeight: 700, color: (analysis.expectedProfit ?? 0) >= 0 ? "var(--success-text)" : "var(--danger-text)" }}>
                            {fmt(analysis.expectedProfit)}
                        </td>
                        <td>
                <span className={
                    "badge " + (analysis.riskLevel === "low" ? "badge-success" : analysis.riskLevel === "high" ? "badge-danger" : "badge-neutral")
                }>
                  {RISK_LABEL[analysis.riskLevel]}
                </span>
                        </td>
                        <td style={{ minWidth: 220 }}>
                            <EditableCell
                                value={car.analystNotes}
                                placeholder="Заметка..."
                                onSave={(v) => updateField(car.id, "analystNotes", v)}
                                multiline
                            />
                        </td>
                    </tr>
                ))}
                </tbody>
            </table>
            {savingId && <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>Сохраняю…</p>}
        </div>
    );
}

function EditableCell({
                          value, placeholder, onSave, multiline,
                      }: {
    value: string | null | undefined;
    placeholder?: string;
    onSave: (value: string) => void;
    multiline?: boolean;
}) {
    const [draft, setDraft] = useState(value ?? "");

    function commit() {
        if (draft !== (value ?? "")) onSave(draft);
    }

    const commonProps = {
        value: draft,
        placeholder,
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(e.target.value),
        onBlur: commit,
        style: { border: "1px solid transparent", background: "transparent", width: "100%", fontSize: 13, padding: "2px 4px", borderRadius: 4 },
        onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { e.target.style.border = "1px solid var(--border)"; e.target.style.background = "var(--surface)"; },
    };

    return multiline ? (
        <textarea {...commonProps} rows={2} />
    ) : (
        <input {...commonProps} />
    );
}