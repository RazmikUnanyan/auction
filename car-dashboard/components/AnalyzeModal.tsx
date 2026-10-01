"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Bot, ExternalLink, FileText, Loader2, Paperclip, X } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import CarThumb from "@/components/ui/CarThumb";

// Ответ /api/analyze по одной машине — сервер его уже сохранил, здесь только
// раскладываем в поля ai* локального состояния, чтобы карточки обновились
// без перезагрузки страницы.
type AnalysisResult = {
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
        aiAnalyzedAt: new Date(),
    };
}

// Комиссии в БД не хранятся (их передают прямо в /api/analyze), поэтому
// запоминаем последние введённые в браузере — чтобы не вбивать каждый раз.
const FEES_STORAGE_KEY = "analysis-fees";
const DEFAULT_FEE = 600;

function readStoredFees(): { purchaseFee: number; saleFee: number } {
    try {
        const raw = localStorage.getItem(FEES_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        return {
            purchaseFee: Number.isFinite(parsed?.purchaseFee) ? parsed.purchaseFee : DEFAULT_FEE,
            saleFee: Number.isFinite(parsed?.saleFee) ? parsed.saleFee : DEFAULT_FEE,
        };
    } catch {
        return { purchaseFee: DEFAULT_FEE, saleFee: DEFAULT_FEE };
    }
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

function MoneyInput({ label, value, onChange, disabled }: { label: string; value: number; onChange: (v: number) => void; disabled: boolean }) {
    return (
        <label style={{ display: "block" }}>
            <span className="field-label">{label}</span>
            <span className="money-input">
                <span className="money-input-prefix">$</span>
                <input
                    className="input"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={50}
                    value={value}
                    disabled={disabled}
                    onChange={(e) => onChange(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))}
                />
            </span>
        </label>
    );
}

// Модалка запуска анализа: выбранные машины с отчётами → комиссии и наценки →
// "Run analysis". Наценки общие (AnalysisSettings в БД, их читает сам
// /api/analyze), поэтому изменённые сохраняем перед запуском — иначе анализ
// молча посчитался бы по старым.
export default function AnalyzeModal({
    carIds: initialCarIds,
    cars,
    initialBidMarkupOverMmr,
    initialTargetMarkupOverCost,
    onCarsChange,
    onAnalyzed,
    onClose,
}: {
    carIds: string[];
    cars: CarWithParsed[];
    initialBidMarkupOverMmr: number;
    initialTargetMarkupOverCost: number;
    onCarsChange: (update: (prev: CarWithParsed[]) => CarWithParsed[]) => void;
    onAnalyzed: (results: AnalysisResult[], markup: { bidMarkupOverMmr: number; targetMarkupOverCost: number }) => void;
    onClose: () => void;
}) {
    const t = useTranslations("analysis");
    const tCommon = useTranslations("common");
    const locale = useLocale();

    const [carIds, setCarIds] = useState(initialCarIds);
    const [fees, setFees] = useState({ purchaseFee: DEFAULT_FEE, saleFee: DEFAULT_FEE });
    const [bidMarkupOverMmr, setBidMarkupOverMmr] = useState(initialBidMarkupOverMmr);
    const [targetMarkupOverCost, setTargetMarkupOverCost] = useState(initialTargetMarkupOverCost);
    const [uploadingId, setUploadingId] = useState<string | null>(null);
    const [bulkUploading, setBulkUploading] = useState(false);
    const [bulkResult, setBulkResult] = useState<{ uploaded: string[]; unmatched: string[]; ambiguous: string[] } | null>(null);
    const [running, setRunning] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const selectedCars = carIds.map((id) => cars.find((c) => c.id === id)).filter((c): c is CarWithParsed => Boolean(c));
    const busy = running || bulkUploading || uploadingId !== null;
    const markupDirty = bidMarkupOverMmr !== initialBidMarkupOverMmr || targetMarkupOverCost !== initialTargetMarkupOverCost;

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage доступен только после монтирования
        setFees(readStoredFees());
    }, []);

    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape" && !running) onClose();
        }
        window.addEventListener("keydown", onKeyDown);
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            document.body.style.overflow = prevOverflow;
        };
    }, [running, onClose]);

    async function postReport(carId: string, file: File) {
        const dataBase64 = await fileToBase64(file);
        const resp = await fetch(`/api/cars/${carId}/report`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fileName: file.name, fileType: file.type, dataBase64 }),
        });
        return resp.ok;
    }

    async function uploadReport(carId: string, file: File) {
        setUploadingId(carId);
        try {
            if (await postReport(carId, file)) {
                onCarsChange((prev) => prev.map((c) => (c.id === carId ? { ...c, hasReport: true } : c)));
            }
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
        const updated = new Set<string>();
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
                if (await postReport(car.id, file)) {
                    updated.add(car.id);
                    uploaded.push(`${file.name} → ${car.year} ${car.make} ${car.model}`);
                }
            }
        } finally {
            if (updated.size > 0) {
                onCarsChange((prev) => prev.map((c) => (updated.has(c.id) ? { ...c, hasReport: true } : c)));
            }
            setBulkResult({ uploaded, unmatched, ambiguous });
            setBulkUploading(false);
        }
    }

    async function run() {
        if (selectedCars.length === 0) return;
        setRunning(true);
        setError(null);
        try {
            try {
                localStorage.setItem(FEES_STORAGE_KEY, JSON.stringify(fees));
            } catch {
                // приватный режим и т.п. — просто не запоминаем
            }

            let markup = { bidMarkupOverMmr: initialBidMarkupOverMmr, targetMarkupOverCost: initialTargetMarkupOverCost };
            if (markupDirty) {
                const resp = await fetch("/api/analysis-settings", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ bidMarkupOverMmr, targetMarkupOverCost }),
                });
                const data = await resp.json();
                if (!resp.ok) throw new Error(data.error || t("errorFallback"));
                markup = { bidMarkupOverMmr: data.bidMarkupOverMmr, targetMarkupOverCost: data.targetMarkupOverCost };
            }

            const resp = await fetch("/api/analyze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ carIds: selectedCars.map((c) => c.id), locale, ...fees }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || t("errorFallback"));
            onAnalyzed(data.results as AnalysisResult[], markup);
        } catch (e) {
            setError(e instanceof Error ? e.message : t("errorFallback"));
            setRunning(false);
        }
    }

    return (
        // Без закрытия по клику на фон — так же, как в модалке публикации:
        // случайный клик мимо не должен терять введённые настройки.
        <div className="modal-overlay">
            <div className="modal-panel" style={{ maxWidth: 680 }} role="dialog" aria-modal="true" aria-labelledby="analyze-modal-title">
                <div className="modal-header">
                    <div>
                        <div id="analyze-modal-title" style={{ fontWeight: 700, fontSize: 15 }}>{t("modal.title")}</div>
                        <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 2 }}>{t("modal.subtitle")}</div>
                    </div>
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose} disabled={running} aria-label={tCommon("cancel")}>
                        <X size={16} />
                    </button>
                </div>

                <div className="modal-body" style={{ padding: 20 }}>
                    <section className="analyze-section">
                        <div className="analyze-section-title">
                            <span>{t("modal.carsTitle", { count: selectedCars.length })}</span>
                            <label className="btn btn-outline btn-sm" style={{ cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.5 : 1 }}>
                                <Paperclip size={14} />
                                {bulkUploading ? t("bulkUploading") : t("bulkUploadButton")}
                                <input
                                    type="file"
                                    accept=".html,.htm,.pdf"
                                    multiple
                                    disabled={busy}
                                    style={{ display: "none" }}
                                    onChange={(e) => {
                                        const files = e.target.files;
                                        if (files && files.length > 0) bulkUploadReports(files);
                                        e.target.value = "";
                                    }}
                                />
                            </label>
                        </div>
                        <div className="analyze-section-hint">{t("modal.reportsHint")}</div>

                        {bulkResult && (
                            <div style={{ fontSize: 12.5, marginBottom: 12, padding: 10, borderRadius: 8, background: "var(--neutral-bg)", display: "flex", flexDirection: "column", gap: 4 }}>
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

                        <div className="analyze-car-list">
                            {selectedCars.map((car) => (
                                <div key={car.id} className="analyze-car-row">
                                    <CarThumb carId={car.id} />
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div className="analyze-car-name">
                                            {car.year} {car.make} {car.model} {car.trim}
                                        </div>
                                        <div className="analyze-car-sub">
                                            <span>{car.mmr ? t("mmrLabel", { value: car.mmr }) : t("modal.noMmr")}</span>
                                            {car.hasReport ? (
                                                <a href={`/api/cars/${car.id}/report`} target="_blank" rel="noreferrer" className="link" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 500 }}>
                                                    <FileText size={12} /> {t("modal.reportAttached")} <ExternalLink size={11} />
                                                </a>
                                            ) : (
                                                <span>{t("modal.noReport")}</span>
                                            )}
                                        </div>
                                    </div>
                                    <label className="btn btn-ghost btn-sm" style={{ cursor: busy ? "not-allowed" : "pointer", color: "var(--primary)", opacity: busy && uploadingId !== car.id ? 0.5 : 1 }}>
                                        {uploadingId === car.id ? <Loader2 size={13} className="spin" /> : <Paperclip size={13} />}
                                        {uploadingId === car.id ? t("uploading") : car.hasReport ? t("replaceReport") : t("uploadReport")}
                                        <input
                                            type="file"
                                            accept=".html,.htm,.pdf"
                                            disabled={busy}
                                            style={{ display: "none" }}
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                if (file) uploadReport(car.id, file);
                                                e.target.value = "";
                                            }}
                                        />
                                    </label>
                                    {selectedCars.length > 1 && (
                                        <button
                                            className="btn btn-ghost btn-sm btn-icon"
                                            onClick={() => setCarIds((ids) => ids.filter((id) => id !== car.id))}
                                            disabled={running}
                                            aria-label={t("modal.removeFromRun")}
                                            title={t("modal.removeFromRun")}
                                        >
                                            <X size={14} />
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>

                    <section className="analyze-section">
                        <div className="analyze-section-title">{t("modal.feesTitle")}</div>
                        <div className="analyze-section-hint">{t("settings.hint")}</div>
                        <div className="analyze-fields">
                            <MoneyInput label={t("settings.purchaseFeeLabel")} value={fees.purchaseFee} disabled={running} onChange={(v) => setFees((f) => ({ ...f, purchaseFee: v }))} />
                            <MoneyInput label={t("settings.saleFeeLabel")} value={fees.saleFee} disabled={running} onChange={(v) => setFees((f) => ({ ...f, saleFee: v }))} />
                        </div>
                    </section>

                    <section className="analyze-section">
                        <div className="analyze-section-title">{t("modal.markupTitle")}</div>
                        <div className="analyze-section-hint">{t("modal.markupHint")}</div>
                        <div className="analyze-fields">
                            <MoneyInput label={t("settings.bidMarkupLabel")} value={bidMarkupOverMmr} disabled={running} onChange={setBidMarkupOverMmr} />
                            <MoneyInput label={t("settings.targetMarkupLabel")} value={targetMarkupOverCost} disabled={running} onChange={setTargetMarkupOverCost} />
                        </div>
                        <div className="analyze-formula">
                            {t("modal.formula", { bidMarkup: bidMarkupOverMmr.toLocaleString(), targetMarkup: targetMarkupOverCost.toLocaleString() })}
                        </div>
                    </section>

                    {error && (
                        <div role="alert" style={{ marginTop: 16, padding: "10px 12px", borderRadius: 9, background: "var(--danger-bg)", color: "var(--danger-text)", fontSize: 13 }}>
                            {error}
                        </div>
                    )}
                </div>

                <div className="modal-footer" style={{ alignItems: "center" }}>
                    {running && <span style={{ fontSize: 12.5, color: "var(--text-muted)", marginRight: "auto" }}>{t("modal.runningHint")}</span>}
                    <button className="btn btn-ghost" onClick={onClose} disabled={running}>
                        {tCommon("cancel")}
                    </button>
                    <button className="btn btn-primary" onClick={run} disabled={busy || selectedCars.length === 0}>
                        {running ? <Loader2 size={16} className="spin" /> : <Bot size={16} />}
                        {running ? t("analyzing") : t("runAnalysis", { count: selectedCars.length })}
                    </button>
                </div>
            </div>
        </div>
    );
}
