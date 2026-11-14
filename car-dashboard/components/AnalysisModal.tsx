"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Bot, CircleAlert, ExternalLink, FileText, Paperclip, X } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";

// Поля ИИ-анализа, которые /api/analyze возвращает по каждой машине.
export type AnalysisResult = {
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
    riskLevel: string;
    comment: string;
};

export function applyAnalysisResult<T extends CarWithParsed>(car: T, r: AnalysisResult): T {
    return {
        ...car,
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
}

function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string).split(",")[1] || "");
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function normalizeVin(s: string): string {
    return s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// Ищем машину по VIN, зашитому в имя файла: сначала полное совпадение VIN,
// затем по последним 8/6 символам (так AutoCheck обычно называет файлы отчётов).
function matchCarsForFile(fileName: string, cars: CarWithParsed[]): CarWithParsed[] {
    const norm = normalizeVin(fileName);
    const withVin = cars.filter((c) => c.vin);
    for (const len of [0, 8, 6]) {
        const matches = withVin.filter((c) => {
            const vin = normalizeVin(c.vin as string);
            const needle = len ? vin.slice(-len) : vin;
            return needle.length >= 6 && norm.includes(needle);
        });
        if (matches.length > 0) return matches;
    }
    return [];
}

async function uploadReportFile(carId: string, file: File) {
    const dataBase64 = await fileToBase64(file);
    await fetch(`/api/cars/${carId}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: file.name, fileType: file.type, dataBase64 }),
    });
}

// Попап "Анализ" на дашборде: выбранные машины и их отчёты, комиссии и
// наценки формулы ставок, кнопка запуска. Результат сохраняется на сервере
// (/api/analyze), а сюда возвращается через onAnalyzed — таблица дашборда
// обновляет строки сразу, без перезагрузки страницы.
export default function AnalysisModal({
    cars,
    initialBidMarkupOverMmr,
    initialTargetMarkupOverCost,
    onReportUploaded,
    onAnalyzed,
    onClose,
}: {
    cars: CarWithParsed[];
    initialBidMarkupOverMmr: number;
    initialTargetMarkupOverCost: number;
    onReportUploaded: (carId: string) => void;
    onAnalyzed: (results: AnalysisResult[], settings: { bidMarkupOverMmr: number; targetMarkupOverCost: number }) => void;
    onClose: () => void;
}) {
    const t = useTranslations("analysis");
    const tCommon = useTranslations("common");
    const locale = useLocale();
    const [selected, setSelected] = useState<Set<string>>(new Set(cars.map((c) => c.id)));
    const [uploadingId, setUploadingId] = useState<string | null>(null);
    const [uploadedIds, setUploadedIds] = useState<Set<string>>(new Set());
    const [bulkUploading, setBulkUploading] = useState(false);
    const [bulkResult, setBulkResult] = useState<{ uploaded: string[]; unmatched: string[]; ambiguous: string[] } | null>(null);
    const [purchaseFee, setPurchaseFee] = useState(600);
    const [saleFee, setSaleFee] = useState(600);
    const [bidMarkupOverMmr, setBidMarkupOverMmr] = useState(initialBidMarkupOverMmr);
    const [targetMarkupOverCost, setTargetMarkupOverCost] = useState(initialTargetMarkupOverCost);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const markupDirty = bidMarkupOverMmr !== initialBidMarkupOverMmr || targetMarkupOverCost !== initialTargetMarkupOverCost;

    function toggle(id: string) {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    function markUploaded(carId: string) {
        setUploadedIds((prev) => new Set(prev).add(carId));
        onReportUploaded(carId);
    }

    async function uploadReport(carId: string, file: File) {
        setUploadingId(carId);
        try {
            await uploadReportFile(carId, file);
            markUploaded(carId);
        } finally {
            setUploadingId(null);
        }
    }

    async function bulkUploadReports(files: FileList) {
        setBulkUploading(true);
        setBulkResult(null);
        const uploaded: string[] = [];
        const unmatched: string[] = [];
        const ambiguous: string[] = [];

        try {
            for (const file of Array.from(files)) {
                const matches = matchCarsForFile(file.name, cars);
                if (matches.length === 0) {
                    unmatched.push(file.name);
                    continue;
                }
                if (matches.length > 1) {
                    ambiguous.push(file.name);
                    continue;
                }
                const car = matches[0];
                await uploadReportFile(car.id, file);
                markUploaded(car.id);
                uploaded.push(`${file.name} → ${car.year} ${car.make} ${car.model}`);
            }
        } finally {
            setBulkResult({ uploaded, unmatched, ambiguous });
            setBulkUploading(false);
        }
    }

    async function runAnalysis() {
        if (selected.size < 1) return;
        setLoading(true);
        setError(null);
        try {
            // Наценки общие для всех (синглтон в БД) — сохраняем их перед
            // запуском, потому что /api/analyze читает их оттуда.
            let settings = { bidMarkupOverMmr: initialBidMarkupOverMmr, targetMarkupOverCost: initialTargetMarkupOverCost };
            if (markupDirty) {
                const resp = await fetch("/api/analysis-settings", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ bidMarkupOverMmr, targetMarkupOverCost }),
                });
                const data = await resp.json();
                if (!resp.ok) throw new Error(data.error || t("errorFallback"));
                settings = { bidMarkupOverMmr: data.bidMarkupOverMmr, targetMarkupOverCost: data.targetMarkupOverCost };
            }

            const resp = await fetch("/api/analyze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ carIds: Array.from(selected), locale, purchaseFee, saleFee }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || t("errorFallback"));
            onAnalyzed(data.results as AnalysisResult[], settings);
        } catch (e) {
            setError(e instanceof Error ? e.message : t("errorFallback"));
        } finally {
            setLoading(false);
        }
    }

    function numberInput(value: number, onChange: (v: number) => void) {
        return (
            <input
                className="input"
                type="number"
                inputMode="decimal"
                min={0}
                value={value}
                onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
            />
        );
    }

    return (
        <div className="modal-overlay" onClick={loading ? undefined : onClose}>
            <div className="modal-panel" style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{t("modalTitle")}</div>
                    <button className="btn btn-ghost btn-sm" onClick={onClose} disabled={loading} aria-label={tCommon("cancel")}>
                        <X size={16} />
                    </button>
                </div>

                <div className="modal-body">
                    <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>{t("reportsTitle", { count: selected.size })}</div>
                    <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginBottom: 10 }}>{t("intro")}</div>

                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
                        <label className="btn btn-outline btn-sm" style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}>
                            <Paperclip size={14} />
                            {bulkUploading ? t("bulkUploading") : t("bulkUploadButton")}
                            <input
                                type="file"
                                accept=".html,.htm,.pdf"
                                multiple
                                disabled={bulkUploading}
                                style={{ display: "none" }}
                                onChange={(e) => {
                                    const files = e.target.files;
                                    if (files && files.length > 0) bulkUploadReports(files);
                                    e.target.value = "";
                                }}
                            />
                        </label>
                        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("bulkUploadHint")}</span>
                    </div>
                    {bulkResult && (
                        <div style={{ fontSize: 12.5, marginBottom: 12, padding: 10, borderRadius: 8, background: "var(--neutral-bg)" }}>
                            {bulkResult.uploaded.length > 0 && (
                                <div style={{ color: "var(--success-text)" }}>
                                    {t("bulkResult.uploaded", { count: bulkResult.uploaded.length, list: bulkResult.uploaded.join("; ") })}
                                </div>
                            )}
                            {bulkResult.ambiguous.length > 0 && (
                                <div style={{ color: "var(--danger-text)" }}>{t("bulkResult.ambiguous", { list: bulkResult.ambiguous.join(", ") })}</div>
                            )}
                            {bulkResult.unmatched.length > 0 && (
                                <div style={{ color: "var(--danger-text)" }}>{t("bulkResult.unmatched", { list: bulkResult.unmatched.join(", ") })}</div>
                            )}
                        </div>
                    )}

                    <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 220, overflowY: "auto", marginBottom: 16 }}>
                        {cars.map((car) => {
                            const hasReport = car.hasReport || uploadedIds.has(car.id);
                            return (
                                <div key={car.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, flexWrap: "wrap" }}>
                                    <input type="checkbox" checked={selected.has(car.id)} onChange={() => toggle(car.id)} />
                                    <span style={{ minWidth: 160 }}>
                                        {car.year} {car.make} {car.model} {car.trim}
                                    </span>
                                    {car.mmr ? (
                                        <span style={{ color: "var(--text-muted)" }}>{t("mmrLabel", { value: car.mmr })}</span>
                                    ) : (
                                        <span className="vc-mmr-missing is-static">
                                            <CircleAlert size={13} aria-hidden="true" /> {t("mmrMissing")}
                                        </span>
                                    )}
                                    {hasReport && (
                                        <a
                                            href={`/api/cars/${car.id}/report`}
                                            target="_blank"
                                            rel="noreferrer"
                                            style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}
                                        >
                                            <FileText size={12} /> {tCommon("file")} <ExternalLink size={11} />
                                        </a>
                                    )}
                                    <label style={{ fontSize: 12, color: "var(--primary)", cursor: "pointer" }}>
                                        {uploadingId === car.id ? t("uploading") : hasReport ? t("replaceReport") : t("uploadReport")}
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
                            );
                        })}
                    </div>

                    <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
                        {t("settings.title")}
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
                        <div>
                            <label className="field-label">{t("settings.purchaseFeeLabel")}</label>
                            {numberInput(purchaseFee, setPurchaseFee)}
                        </div>
                        <div>
                            <label className="field-label">{t("settings.saleFeeLabel")}</label>
                            {numberInput(saleFee, setSaleFee)}
                        </div>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>{t("settings.hint")}</div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14, marginTop: 12 }}>
                        <div>
                            <label className="field-label">{t("settings.bidMarkupLabel")}</label>
                            {numberInput(bidMarkupOverMmr, setBidMarkupOverMmr)}
                        </div>
                        <div>
                            <label className="field-label">{t("settings.targetMarkupLabel")}</label>
                            {numberInput(targetMarkupOverCost, setTargetMarkupOverCost)}
                        </div>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>
                        {t("settings.markupHint", { bidMarkup: bidMarkupOverMmr, targetMarkup: targetMarkupOverCost })}
                    </div>

                    {error && <p style={{ color: "var(--danger-text)", fontSize: 13, marginTop: 12 }}>{error}</p>}
                </div>

                <div className="modal-footer">
                    <button className="btn btn-ghost" onClick={onClose} disabled={loading}>
                        {tCommon("cancel")}
                    </button>
                    <button
                        className="btn btn-primary"
                        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                        onClick={runAnalysis}
                        disabled={loading || selected.size < 1}
                    >
                        <Bot size={16} />
                        {loading ? t("analyzing") : t("runAnalysis", { count: selected.size })}
                    </button>
                </div>
            </div>
        </div>
    );
}
