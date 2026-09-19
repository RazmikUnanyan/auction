"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Bot, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, FileText, Paperclip, Search } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import { searchOnFacebookMarketplace } from "@/lib/facebook";
import PublishToFacebookModal from "@/components/PublishToFacebookModal";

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

// Сворачиваемая карточка — используется и для блока загрузки отчётов, и для
// настроек "Перед анализом", чтобы они не занимали место на экране, когда не
// нужны прямо сейчас (обычно настраиваются один раз и потом не трогаются).
function CollapsibleCard({
    title,
    defaultOpen = true,
    requireOpen = false,
    onOpen,
    children,
}: {
    title: React.ReactNode;
    defaultOpen?: boolean;
    // Если true, показываем точку-индикатор рядом с заголовком, пока секцию
    // ни разу не открывали — используется вместе с onOpen на странице
    // /analysis, чтобы блокировать запуск анализа, пока пользователь не
    // заглянул в отчёты и настройки хотя бы раз.
    requireOpen?: boolean;
    onOpen?: () => void;
    children: React.ReactNode;
}) {
    const [open, setOpen] = useState(defaultOpen);
    const [everOpened, setEverOpened] = useState(defaultOpen);
    return (
        <div className="card" style={{ padding: 0, marginBottom: 12, overflow: "hidden" }}>
            <button
                type="button"
                onClick={() =>
                    setOpen((o) => {
                        const next = !o;
                        if (next && !everOpened) {
                            setEverOpened(true);
                            onOpen?.();
                        }
                        return next;
                    })
                }
                style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "12px 14px",
                    background: "transparent",
                    border: "none",
                    cursor: "pointer",
                    fontSize: 13,
                    fontWeight: 600,
                    color: "var(--text)",
                    textAlign: "left",
                }}
            >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    {title}
                    {requireOpen && !everOpened && (
                        <span
                            aria-hidden
                            style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--danger-text)", flexShrink: 0 }}
                        />
                    )}
                </span>
                <ChevronDown
                    size={16}
                    style={{ flexShrink: 0, transition: "transform 0.15s", transform: open ? "rotate(180deg)" : undefined }}
                />
            </button>
            {open && <div style={{ padding: "0 14px 14px" }}>{children}</div>}
        </div>
    );
}

export default function AnalysisPage({
                                         cars: initialCars,
                                         initialSelectedIds = [],
                                         initialBidMarkupOverMmr = 1500,
                                         initialTargetMarkupOverCost = 2500,
                                     }: {
    cars: CarWithParsed[];
    initialSelectedIds?: string[];
    initialBidMarkupOverMmr?: number;
    initialTargetMarkupOverCost?: number;
}) {
    const t = useTranslations("analysis");
    const tRisk = useTranslations("riskLevels");
    const tCommon = useTranslations("common");
    const locale = useLocale();
    const [cars, setCars] = useState(initialCars);
    const [selected, setSelected] = useState<Set<string>>(new Set(initialSelectedIds));
    // Обе секции ("Отчёты" и "Перед анализом") свёрнуты по умолчанию, но
    // пользователь обязан развернуть каждую хотя бы раз, прежде чем кнопка
    // запуска анализа станет активной — чтобы не пропускал загрузку отчётов
    // и настройки комиссий/наценок вслепую.
    const [reportsOpened, setReportsOpened] = useState(false);
    const [settingsOpened, setSettingsOpened] = useState(false);
    const [uploadingId, setUploadingId] = useState<string | null>(null);
    const [removingId, setRemovingId] = useState<string | null>(null);
    const [bulkUploading, setBulkUploading] = useState(false);
    const [bulkResult, setBulkResult] = useState<{ uploaded: string[]; unmatched: string[]; ambiguous: string[] } | null>(null);
    const [resultSelected, setResultSelected] = useState<Set<string>>(new Set());
    const [bulkRemoving, setBulkRemoving] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [carColScrolled, setCarColScrolled] = useState(false);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);
    const tableWrapRef = useRef<HTMLDivElement>(null);
    const [fbModalCarId, setFbModalCarId] = useState<string | null>(null);

    function updateScrollButtons(el: HTMLDivElement) {
        setCanScrollLeft(el.scrollLeft > 0);
        setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    }

    function handleTableScroll(e: React.UIEvent<HTMLDivElement>) {
        const el = e.currentTarget;
        setCarColScrolled(el.scrollLeft > 0);
        updateScrollButtons(el);
    }

    function scrollTableBy(amount: number) {
        tableWrapRef.current?.scrollBy({ left: amount, behavior: "smooth" });
    }
    const [purchaseFee, setPurchaseFee] = useState(600);
    const [saleFee, setSaleFee] = useState(600);
    const [bidMarkupOverMmr, setBidMarkupOverMmr] = useState(initialBidMarkupOverMmr);
    const [targetMarkupOverCost, setTargetMarkupOverCost] = useState(initialTargetMarkupOverCost);
    const [savedMarkup, setSavedMarkup] = useState({ bidMarkupOverMmr: initialBidMarkupOverMmr, targetMarkupOverCost: initialTargetMarkupOverCost });
    const [savingMarkup, setSavingMarkup] = useState(false);
    const markupDirty = bidMarkupOverMmr !== savedMarkup.bidMarkupOverMmr || targetMarkupOverCost !== savedMarkup.targetMarkupOverCost;

    async function saveMarkupSettings() {
        setSavingMarkup(true);
        try {
            const resp = await fetch("/api/analysis-settings", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ bidMarkupOverMmr, targetMarkupOverCost }),
            });
            const data = await resp.json();
            if (resp.ok) {
                setBidMarkupOverMmr(data.bidMarkupOverMmr);
                setTargetMarkupOverCost(data.targetMarkupOverCost);
                setSavedMarkup({ bidMarkupOverMmr: data.bidMarkupOverMmr, targetMarkupOverCost: data.targetMarkupOverCost });
            }
        } finally {
            setSavingMarkup(false);
        }
    }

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

    async function bulkUploadReports(files: FileList) {
        setBulkUploading(true);
        setBulkResult(null);
        const uploaded: string[] = [];
        const unmatched: string[] = [];
        const ambiguous: string[] = [];
        const updates = new Map<string, boolean>();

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
            const dataBase64 = await fileToBase64(file);
            await fetch(`/api/cars/${car.id}/report`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ fileName: file.name, fileType: file.type, dataBase64 }),
            });
            updates.set(car.id, true);
            uploaded.push(`${file.name} → ${car.year} ${car.make} ${car.model}`);
        }

        if (updates.size > 0) {
            setCars((prev) => prev.map((c) => (updates.has(c.id) ? { ...c, hasReport: true } : c)));
        }
        setBulkResult({ uploaded, unmatched, ambiguous });
        setBulkUploading(false);
    }

    function clearAiFields<T extends CarWithParsed>(car: T): T {
        return {
            ...car,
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
        };
    }

    async function removeFromResults(carId: string) {
        setRemovingId(carId);
        try {
            await fetch(`/api/cars/${carId}/analysis`, { method: "DELETE" });
            setCars((prev) => prev.map((c) => (c.id === carId ? clearAiFields(c) : c)));
        } finally {
            setRemovingId(null);
        }
    }

    function toggleResultSelect(id: string) {
        setResultSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    async function removeSelectedFromResults() {
        if (resultSelected.size === 0) return;
        if (!confirm(t("removeConfirm", { count: resultSelected.size }))) return;
        setBulkRemoving(true);
        try {
            const ids = Array.from(resultSelected);
            await Promise.all(ids.map((id) => fetch(`/api/cars/${id}/analysis`, { method: "DELETE" })));
            const idSet = new Set(ids);
            setCars((prev) => prev.map((c) => (idSet.has(c.id) ? clearAiFields(c) : c)));
            setResultSelected(new Set());
        } finally {
            setBulkRemoving(false);
        }
    }

    async function runAnalysis() {
        if (selected.size < 1) return;
        setLoading(true);
        setError(null);
        try {
            const resp = await fetch("/api/analyze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ carIds: Array.from(selected), locale, purchaseFee, saleFee }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || t("errorFallback"));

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
            setError(e instanceof Error ? e.message : t("errorFallback"));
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

    // Пересчитываем доступность кнопок-стрелок при монтировании и при любом
    // изменении размеров таблицы (новые строки, ресайз окна) — без этого
    // кнопки не знали бы, есть ли ещё куда скроллить, до первого scroll-события.
    useEffect(() => {
        const el = tableWrapRef.current;
        if (!el) return;
        updateScrollButtons(el);
        const observer = new ResizeObserver(() => updateScrollButtons(el));
        observer.observe(el);
        return () => observer.disconnect();
    }, [analyzed.length]);

    const allResultsSelected = analyzed.length > 0 && analyzed.every((c) => resultSelected.has(c.id));

    function toggleSelectAllResults() {
        setResultSelected((prev) => {
            const next = new Set(prev);
            if (allResultsSelected) {
                analyzed.forEach((c) => next.delete(c.id));
            } else {
                analyzed.forEach((c) => next.add(c.id));
            }
            return next;
        });
    }

    return (
        <div>
            <CollapsibleCard
                title={t("reportsTitle", { count: selected.size })}
                defaultOpen={false}
                requireOpen
                onOpen={() => setReportsOpened(true)}
            >
                <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginBottom: 10 }}>
                    {t("intro")}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
                    <label
                        className="btn btn-outline btn-sm"
                        style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}
                    >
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
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                        {t("bulkUploadHint")}
                    </span>
                </div>
                {bulkResult && (
                    <div style={{ fontSize: 12.5, marginBottom: 12, padding: 10, borderRadius: 8, background: "var(--neutral-bg)" }}>
                        {bulkResult.uploaded.length > 0 && (
                            <div style={{ color: "var(--success-text)" }}>
                                {t("bulkResult.uploaded", { count: bulkResult.uploaded.length, list: bulkResult.uploaded.join("; ") })}
                            </div>
                        )}
                        {bulkResult.ambiguous.length > 0 && (
                            <div style={{ color: "var(--danger-text)" }}>
                                {t("bulkResult.ambiguous", { list: bulkResult.ambiguous.join(", ") })}
                            </div>
                        )}
                        {bulkResult.unmatched.length > 0 && (
                            <div style={{ color: "var(--danger-text)" }}>
                                {t("bulkResult.unmatched", { list: bulkResult.unmatched.join(", ") })}
                            </div>
                        )}
                    </div>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 260, overflowY: "auto" }}>
                    {cars
                        .filter((car) => selected.has(car.id))
                        .map((car) => (
                            <div key={car.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, flexWrap: "wrap" }}>
                                <input type="checkbox" checked={selected.has(car.id)} onChange={() => toggle(car.id)} />
                                <span style={{ minWidth: 160 }}>
                                    {car.year} {car.make} {car.model} {car.trim}
                                </span>
                                <span style={{ color: "var(--text-muted)" }}>{car.mmr ? t("mmrLabel", { value: car.mmr }) : ""}</span>
                                {car.hasReport && (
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
                                    {uploadingId === car.id ? t("uploading") : car.hasReport ? t("replaceReport") : t("uploadReport")}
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
                    {cars.length === 0 && <p style={{ color: "var(--text-muted)" }}>{t("noCars")}</p>}
                </div>
            </CollapsibleCard>

            <CollapsibleCard
                title={t("settings.title")}
                defaultOpen={false}
                requireOpen
                onOpen={() => setSettingsOpened(true)}
            >
                <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
                    <div style={{ minWidth: 200 }}>
                        <label className="field-label">{t("settings.purchaseFeeLabel")}</label>
                        <input
                            className="input"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            value={purchaseFee}
                            onChange={(e) => setPurchaseFee(e.target.value === "" ? 0 : Number(e.target.value))}
                        />
                    </div>
                    <div style={{ minWidth: 200 }}>
                        <label className="field-label">{t("settings.saleFeeLabel")}</label>
                        <input
                            className="input"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            value={saleFee}
                            onChange={(e) => setSaleFee(e.target.value === "" ? 0 : Number(e.target.value))}
                        />
                    </div>
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>{t("settings.hint")}</div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
                    <div style={{ minWidth: 200 }}>
                        <label className="field-label">{t("settings.bidMarkupLabel")}</label>
                        <input
                            className="input"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            value={bidMarkupOverMmr}
                            onChange={(e) => setBidMarkupOverMmr(e.target.value === "" ? 0 : Number(e.target.value))}
                        />
                    </div>
                    <div style={{ minWidth: 200 }}>
                        <label className="field-label">{t("settings.targetMarkupLabel")}</label>
                        <input
                            className="input"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            value={targetMarkupOverCost}
                            onChange={(e) => setTargetMarkupOverCost(e.target.value === "" ? 0 : Number(e.target.value))}
                        />
                    </div>
                    <div style={{ display: "flex", alignItems: "flex-end" }}>
                        <button
                            className="btn btn-outline btn-sm"
                            onClick={saveMarkupSettings}
                            disabled={savingMarkup || !markupDirty}
                        >
                            {savingMarkup ? t("settings.savingMarkup") : markupDirty ? t("settings.saveMarkup") : t("settings.markupSaved")}
                        </button>
                    </div>
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>
                    {t("settings.markupHint", { bidMarkup: bidMarkupOverMmr, targetMarkup: targetMarkupOverCost })}
                </div>
            </CollapsibleCard>

            <button
                className="btn btn-primary"
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                onClick={runAnalysis}
                disabled={loading || selected.size < 1 || !reportsOpened || !settingsOpened}
            >
                <Bot size={16} />
                {loading ? t("analyzing") : t("runAnalysis", { count: selected.size })}
            </button>
            {(!reportsOpened || !settingsOpened) && (
                <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>{t("expandSectionsHint")}</p>
            )}

            {error && <p style={{ color: "var(--danger-text)", fontSize: 13, marginTop: 12 }}>{error}</p>}

            {analyzed.length > 0 && (
                <div className="card" style={{ padding: 16, marginTop: 16 }}>
                    <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginBottom: 12 }}>
                        {t("actionsHint")}
                    </div>
                    {resultSelected.size > 0 && (
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                            <button
                                className="btn btn-outline btn-sm"
                                style={{ color: "var(--danger-text)" }}
                                onClick={removeSelectedFromResults}
                                disabled={bulkRemoving}
                            >
                                {bulkRemoving ? t("deleting") : t("deleteSelectedResults", { count: resultSelected.size })}
                            </button>
                            <button className="btn btn-ghost btn-sm" onClick={() => setResultSelected(new Set())}>
                                {t("resetSelection")}
                            </button>
                        </div>
                    )}
                    <div style={{ display: "flex", alignItems: "stretch" }}>
                        <button
                            type="button"
                            onClick={() => scrollTableBy(-400)}
                            disabled={!canScrollLeft}
                            aria-label={t("scrollTableLeft")}
                            style={{
                                flexShrink: 0,
                                width: 30,
                                marginRight: 6,
                                border: "none",
                                borderRadius: 8,
                                background: "rgba(15,23,42,0.22)",
                                color: "#fff",
                                cursor: canScrollLeft ? "pointer" : "default",
                                opacity: canScrollLeft ? 1 : 0.35,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                            }}
                        >
                            <ChevronLeft size={20} />
                        </button>
                        <div
                            ref={tableWrapRef}
                            onScroll={handleTableScroll}
                            className={"table-wrap" + (carColScrolled ? " is-scrolled" : "")}
                            style={{ flex: 1, minWidth: 0 }}
                        >
                        <table className="data-table" style={{ minWidth: 1500 }}>
                        <thead>
                        <tr>
                            <th style={{ cursor: "default" }}>
                                <input type="checkbox" checked={allResultsSelected} onChange={toggleSelectAllResults} />
                            </th>
                            <th style={{ cursor: "default", textAlign: "center" }}>{t("headers.rank")}</th>
                            <th className="col-sticky" style={{ cursor: "default" }}>{t("headers.car")}</th>
                            <th style={{ cursor: "default" }}>{t("headers.vinLast6")}</th>
                            <th className="num" style={{ cursor: "default" }}>{t("headers.mileage")}</th>
                            <th className="num" style={{ cursor: "default" }}>{t("headers.mmr")}</th>
                            <th style={{ cursor: "default" }}>{t("headers.titleAccident")}</th>
                            <th style={{ cursor: "default" }}>{t("headers.openRecalls")}</th>
                            <th style={{ cursor: "default" }}>{t("headers.owners")}</th>
                            <th className="num" style={{ cursor: "default" }}>{t("headers.minBid")}</th>
                            <th className="num" style={{ cursor: "default" }}>{t("headers.maxBid")}</th>
                            <th className="num" style={{ cursor: "default" }}>{t("headers.purchaseFee")}</th>
                            <th className="num" style={{ cursor: "default" }}>{t("headers.maxCost")}</th>
                            <th className="num" style={{ cursor: "default" }}>{t("headers.targetPrice")}</th>
                            <th className="num" style={{ cursor: "default" }}>{t("headers.saleFee")}</th>
                            <th className="num" style={{ cursor: "default" }}>{t("headers.netProceeds")}</th>
                            <th className="num" style={{ cursor: "default" }}>{t("headers.expectedProfit")}</th>
                            <th style={{ cursor: "default" }}>{t("headers.risk")}</th>
                            <th style={{ cursor: "default" }}>{t("headers.aiComment")}</th>
                            <th style={{ cursor: "default" }}></th>
                        </tr>
                        </thead>
                        <tbody>
                        {analyzed.map((car, i) => (
                            <tr key={car.id}>
                                <td>
                                    <input
                                        type="checkbox"
                                        checked={resultSelected.has(car.id)}
                                        onChange={() => toggleResultSelect(car.id)}
                                    />
                                </td>
                                <td style={{ textAlign: "center" }}>
                                    <span
                                        style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            justifyContent: "center",
                                            width: 24,
                                            height: 24,
                                            borderRadius: "50%",
                                            fontSize: 12.5,
                                            fontWeight: 700,
                                            background: i === 0 ? "var(--primary)" : "var(--neutral-bg)",
                                            color: i === 0 ? "#fff" : "var(--neutral-text)",
                                        }}
                                    >
                                        {i + 1}
                                    </span>
                                </td>
                                <td className="col-sticky" style={{ minWidth: 220 }}>
                                    <Link href={`/cars/${car.id}`} className="link">
                                        {car.year} {car.make} {car.model}
                                    </Link>
                                    {car.trim && <div style={{ color: "var(--text-muted)", fontSize: 12 }}>{car.trim}</div>}
                                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                                        <button
                                            className="btn btn-accent btn-sm"
                                            onClick={() => setFbModalCarId(car.id)}
                                        >
                                            {t("publishToFacebook")}
                                        </button>
                                        <button
                                            className="btn btn-outline btn-sm"
                                            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                                            onClick={() => searchOnFacebookMarketplace(car)}
                                        >
                                            <Search size={13} /> {t("marketSearch")}
                                        </button>
                                    </div>
                                </td>
                                <td className="mono">{(car.vin || "").slice(-6) || "—"}</td>
                                <td className="num">{car.mileage ? Number(car.mileage).toLocaleString() : "—"}</td>
                                <td className="num">{car.mmr ? `$${car.mmr}` : "—"}</td>
                                <td style={{ minWidth: 160 }}>{car.aiTitleStatus}</td>
                                <td style={{ minWidth: 140 }}>{car.aiOpenComplaints}</td>
                                <td>{car.aiOwnersCount}</td>
                                <td className="num cell-highlight">{fmt(car.aiMinBid)}</td>
                                <td className="num cell-highlight">{fmt(car.aiMaxBid)}</td>
                                <td className="num">{fmt(car.aiPurchaseFee)}</td>
                                <td className="num">{fmt((car.aiMaxBid ?? 0) + (car.aiPurchaseFee ?? 0))}</td>
                                <td className="num cell-highlight">{fmt(car.aiTargetPrice)}</td>
                                <td className="num">{fmt(car.aiSaleFee)}</td>
                                <td className="num">{fmt(car.aiNetProceeds)}</td>
                                <td
                                    className="num"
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
                                            {car.aiRiskLevel ? tRisk(car.aiRiskLevel as "low" | "medium" | "high") : "—"}
                                        </span>
                                </td>
                                <td style={{ minWidth: 380, maxWidth: 480, fontSize: 12.5, lineHeight: 1.5, color: "var(--text-muted)", whiteSpace: "pre-wrap" }}>{car.aiComment}</td>
                                <td style={{ whiteSpace: "nowrap" }}>
                                    <button
                                        className="btn btn-outline btn-sm"
                                        onClick={() => removeFromResults(car.id)}
                                        disabled={removingId === car.id}
                                    >
                                        {removingId === car.id ? "…" : t("deleteRow")}
                                    </button>
                                </td>
                            </tr>
                        ))}
                        </tbody>
                        </table>
                        </div>
                        <button
                            type="button"
                            onClick={() => scrollTableBy(400)}
                            disabled={!canScrollRight}
                            aria-label={t("scrollTableRight")}
                            style={{
                                flexShrink: 0,
                                width: 30,
                                marginLeft: 6,
                                border: "none",
                                borderRadius: 8,
                                background: "rgba(15,23,42,0.22)",
                                color: "#fff",
                                cursor: canScrollRight ? "pointer" : "default",
                                opacity: canScrollRight ? 1 : 0.35,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                            }}
                        >
                            <ChevronRight size={20} />
                        </button>
                    </div>
                </div>
            )}

            {fbModalCarId && (
                <PublishToFacebookModal carId={fbModalCarId} onClose={() => setFbModalCarId(null)} />
            )}
        </div>
    );
}
