"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { Bot, CheckCircle2, LayoutGrid, Rows3, Search, Trash2, X } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import { searchOnFacebookMarketplace } from "@/lib/facebook";
import CarCard, { STATUS_VALUES, displayPrice, isAnalyzed, parseLine, toNumber, type CardLayout } from "@/components/CarCard";
import AnalyzeModal, { applyAnalysisResult } from "@/components/AnalyzeModal";
import PublishToFacebookModal from "@/components/PublishToFacebookModal";
import AutoCheckDetailsModal from "@/components/AutoCheckDetailsModal";
import FbDemandModal from "@/components/FbDemandModal";
import EmptyCarsState from "@/components/EmptyCarsState";

// Один вариант сортировки = поле + направление: на карточках нет заголовков
// колонок, по которым можно было бы кликать, поэтому всё в одном селекте.
const SORTS = ["newest", "oldest", "profit", "priceAsc", "priceDesc", "mileageAsc", "mmrDesc", "demand", "line", "make"] as const;
type SortValue = (typeof SORTS)[number];

// Выбранный вид карточек запоминаем в браузере.
const LAYOUT_STORAGE_KEY = "dashboard-card-layout";

// Пустые значения всегда уходят в конец, независимо от направления.
function compareNumbers(a: number, b: number, dir: 1 | -1): number {
    const aEmpty = Number.isNaN(a);
    const bEmpty = Number.isNaN(b);
    if (aEmpty && bEmpty) return 0;
    if (aEmpty) return 1;
    if (bEmpty) return -1;
    return (a - b) * dir;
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
        aiAnalyzedAt: null,
    };
}

export default function CarBoard({
    cars: initialCars,
    inquiryCounts = {},
    fbPrices = {},
    isAdmin = false,
    initialBidMarkupOverMmr,
    initialTargetMarkupOverCost,
}: {
    cars: CarWithParsed[];
    inquiryCounts?: Record<string, number>;
    fbPrices?: Record<string, number>;
    isAdmin?: boolean;
    initialBidMarkupOverMmr: number;
    initialTargetMarkupOverCost: number;
}) {
    const t = useTranslations("carTable");
    const tStatus = useTranslations("statuses");
    const router = useRouter();

    const [cars, setCars] = useState(initialCars);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<string>("all");
    const [makeFilter, setMakeFilter] = useState<string>("all");
    const [sort, setSort] = useState<SortValue>("newest");
    const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
    const [bulkBusy, setBulkBusy] = useState(false);
    const [markup, setMarkup] = useState({ bidMarkupOverMmr: initialBidMarkupOverMmr, targetMarkupOverCost: initialTargetMarkupOverCost });
    const [analyzeIds, setAnalyzeIds] = useState<string[] | null>(null);
    const [notice, setNotice] = useState<number | null>(null);
    const [fbModalCarId, setFbModalCarId] = useState<string | null>(null);
    const [autoCheckCarId, setAutoCheckCarId] = useState<string | null>(null);
    const [demandCarId, setDemandCarId] = useState<string | null>(null);
    const [layout, setLayout] = useState<CardLayout>("row");
    // Плавающая панель действий нужна, только когда строка выбора в тулбаре
    // уехала за экран — иначе одни и те же кнопки были бы видны дважды.
    const selectionRowRef = useRef<HTMLDivElement>(null);
    const [selectionRowVisible, setSelectionRowVisible] = useState(true);

    useEffect(() => {
        try {
            const stored = localStorage.getItem(LAYOUT_STORAGE_KEY);
            // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage доступен только после монтирования
            if (stored === "row" || stored === "grid") setLayout(stored);
        } catch {
            // хранилище недоступно — остаётся вид по умолчанию
        }
    }, []);

    useEffect(() => {
        const el = selectionRowRef.current;
        if (!el) return;
        const observer = new IntersectionObserver(([entry]) => setSelectionRowVisible(entry.isIntersecting));
        observer.observe(el);
        return () => observer.disconnect();
    }, [cars.length]);

    function changeLayout(next: CardLayout) {
        setLayout(next);
        try {
            localStorage.setItem(LAYOUT_STORAGE_KEY, next);
        } catch {
            // не запомнили — не страшно
        }
    }

    const statusCounts = useMemo(() => {
        const counts: Record<string, number> = { all: cars.length };
        for (const car of cars) counts[car.status] = (counts[car.status] ?? 0) + 1;
        return counts;
    }, [cars]);

    const makes = useMemo(() => Array.from(new Set(cars.map((c) => c.make).filter(Boolean))).sort() as string[], [cars]);

    // Место по ожидаемой прибыли среди всех проанализированных машин — не
    // только видимых: фильтр не должен менять, какая машина "№1".
    const ranks = useMemo(() => {
        const analyzed = cars.filter(isAnalyzed).sort((a, b) => (b.aiExpectedProfit ?? 0) - (a.aiExpectedProfit ?? 0));
        return new Map(analyzed.map((c, i) => [c.id, i + 1]));
    }, [cars]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        const list = cars.filter((car) => {
            if (statusFilter !== "all" && car.status !== statusFilter) return false;
            if (makeFilter !== "all" && car.make !== makeFilter) return false;
            if (!q) return true;
            return [car.title, car.vin, car.make, car.model, car.trim, car.location, car.year]
                .filter(Boolean)
                .join(" ")
                .toLowerCase()
                .includes(q);
        });

        const byCreated = (a: CarWithParsed, b: CarWithParsed) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        return list.sort((a, b) => {
            switch (sort) {
                case "oldest":
                    return byCreated(a, b);
                case "profit":
                    return compareNumbers(a.aiExpectedProfit ?? NaN, b.aiExpectedProfit ?? NaN, -1);
                case "priceAsc":
                    return compareNumbers(displayPrice(a, fbPrices), displayPrice(b, fbPrices), 1);
                case "priceDesc":
                    return compareNumbers(displayPrice(a, fbPrices), displayPrice(b, fbPrices), -1);
                case "mileageAsc":
                    return compareNumbers(toNumber(a.mileage), toNumber(b.mileage), 1);
                case "mmrDesc":
                    return compareNumbers(toNumber(a.mmr), toNumber(b.mmr), -1);
                case "demand":
                    return (inquiryCounts[b.id] ?? 0) - (inquiryCounts[a.id] ?? 0);
                case "line": {
                    // По числу после слеша; буква ряда — только при равных номерах.
                    const al = parseLine(a.location);
                    const bl = parseLine(b.location);
                    if (!al && !bl) return 0;
                    if (!al) return 1;
                    if (!bl) return -1;
                    return al.num - bl.num || al.letter.localeCompare(bl.letter);
                }
                case "make":
                    return (a.make || "").localeCompare(b.make || "") || (a.model || "").localeCompare(b.model || "");
                default:
                    return byCreated(b, a);
            }
        });
    }, [cars, search, statusFilter, makeFilter, sort, inquiryCounts, fbPrices]);

    const allFilteredSelected = filtered.length > 0 && filtered.every((c) => selected.has(c.id));
    const selectedAnalyzedCount = cars.filter((c) => selected.has(c.id) && isAnalyzed(c)).length;

    function toggleSelect(id: string) {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    function toggleSelectAll() {
        setSelected((prev) => {
            const next = new Set(prev);
            filtered.forEach((c) => (allFilteredSelected ? next.delete(c.id) : next.add(c.id)));
            return next;
        });
    }

    async function withBusy(id: string, fn: () => Promise<void>) {
        setBusyIds((prev) => new Set(prev).add(id));
        try {
            await fn();
        } finally {
            setBusyIds((prev) => {
                const next = new Set(prev);
                next.delete(id);
                return next;
            });
        }
    }

    function patchCar(id: string, body: Record<string, unknown>) {
        return withBusy(id, async () => {
            const resp = await fetch(`/api/cars/${id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            if (resp.ok) setCars((prev) => prev.map((c) => (c.id === id ? { ...c, ...body } : c)));
        });
    }

    function deleteCar(id: string) {
        if (!confirm(t("deleteConfirmOne"))) return;
        return withBusy(id, async () => {
            await fetch(`/api/cars/${id}`, { method: "DELETE" });
            setCars((prev) => prev.filter((c) => c.id !== id));
            setSelected((prev) => {
                const next = new Set(prev);
                next.delete(id);
                return next;
            });
            router.refresh();
        });
    }

    function clearAnalysis(id: string) {
        return withBusy(id, async () => {
            await fetch(`/api/cars/${id}/analysis`, { method: "DELETE" });
            setCars((prev) => prev.map((c) => (c.id === id ? clearAiFields(c) : c)));
        });
    }

    async function deleteSelected() {
        if (selected.size === 0 || !confirm(t("deleteConfirmMany", { count: selected.size }))) return;
        setBulkBusy(true);
        try {
            const ids = new Set(selected);
            await Promise.all(Array.from(ids).map((id) => fetch(`/api/cars/${id}`, { method: "DELETE" })));
            setCars((prev) => prev.filter((c) => !ids.has(c.id)));
            setSelected(new Set());
            router.refresh();
        } finally {
            setBulkBusy(false);
        }
    }

    async function clearSelectedAnalysis() {
        const ids = cars.filter((c) => selected.has(c.id) && isAnalyzed(c)).map((c) => c.id);
        if (ids.length === 0 || !confirm(t("clearAnalysisConfirm", { count: ids.length }))) return;
        setBulkBusy(true);
        try {
            await Promise.all(ids.map((id) => fetch(`/api/cars/${id}/analysis`, { method: "DELETE" })));
            const idSet = new Set(ids);
            setCars((prev) => prev.map((c) => (idSet.has(c.id) ? clearAiFields(c) : c)));
        } finally {
            setBulkBusy(false);
        }
    }

    const closeAnalyze = useCallback(() => setAnalyzeIds(null), []);

    function analyzeSelected() {
        setAnalyzeIds(cars.filter((c) => selected.has(c.id)).map((c) => c.id));
    }

    // Одни и те же действия над выбранными — в строке тулбара и в плавающей панели.
    function bulkActions(variant: "toolbar" | "bar") {
        const none = selected.size === 0;
        return (
            <>
                <button className="btn btn-primary btn-sm" onClick={analyzeSelected} disabled={none || bulkBusy}>
                    <Bot size={14} /> {t("analyzeSelected", { count: selected.size })}
                </button>
                {selectedAnalyzedCount > 0 && (
                    <button className={"btn btn-sm " + (variant === "bar" ? "btn-ghost" : "btn-outline")} onClick={clearSelectedAnalysis} disabled={bulkBusy}>
                        {t("clearAnalysisSelected", { count: selectedAnalyzedCount })}
                    </button>
                )}
                <button
                    className={"btn btn-sm " + (variant === "bar" ? "btn-danger-ghost" : "btn-outline")}
                    style={variant === "toolbar" ? { color: "var(--danger-text)" } : undefined}
                    onClick={deleteSelected}
                    disabled={none || bulkBusy}
                >
                    <Trash2 size={14} /> {t("deleteSelected", { count: selected.size })}
                </button>
                {!none && (
                    <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>
                        {t("resetSelection")}
                    </button>
                )}
            </>
        );
    }

    if (!cars.length) return <EmptyCarsState />;

    const STATUS_TABS = [{ value: "all", label: t("statusTabAll") }, ...STATUS_VALUES.map((v) => ({ value: v, label: tStatus(v) }))];

    return (
        <div>
            <div className="tabs" role="tablist">
                {STATUS_TABS.map((tab) => (
                    <button
                        key={tab.value}
                        role="tab"
                        aria-selected={statusFilter === tab.value}
                        className={"tab-btn" + (statusFilter === tab.value ? " active" : "")}
                        onClick={() => setStatusFilter(tab.value)}
                    >
                        {t("tabWithCount", { label: tab.label, count: statusCounts[tab.value] ?? 0 })}
                    </button>
                ))}
            </div>

            <div className="board-toolbar">
                <div className="board-search">
                    <Search size={15} className="board-search-icon" />
                    <input className="input" type="search" placeholder={t("searchPlaceholder")} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t("searchPlaceholder")} />
                </div>
                <select className="select" value={makeFilter} onChange={(e) => setMakeFilter(e.target.value)} aria-label={t("makeFilterAll")}>
                    <option value="all">{t("makeFilterAll")}</option>
                    {makes.map((m) => (
                        <option key={m} value={m}>
                            {m}
                        </option>
                    ))}
                </select>
                <select className="select" value={sort} onChange={(e) => setSort(e.target.value as SortValue)} aria-label={t("sortLabel")}>
                    {SORTS.map((s) => (
                        <option key={s} value={s}>
                            {t(`sort.${s}`)}
                        </option>
                    ))}
                </select>
                <div className="view-toggle" role="group" aria-label={t("viewLabel")}>
                    <button className={layout === "row" ? "is-active" : ""} aria-pressed={layout === "row"} onClick={() => changeLayout("row")} title={t("viewRows")} aria-label={t("viewRows")}>
                        <Rows3 size={16} />
                    </button>
                    <button className={layout === "grid" ? "is-active" : ""} aria-pressed={layout === "grid"} onClick={() => changeLayout("grid")} title={t("viewGrid")} aria-label={t("viewGrid")}>
                        <LayoutGrid size={16} />
                    </button>
                </div>
            </div>

            <div ref={selectionRowRef} className={"board-selection" + (selected.size > 0 ? " has-selection" : "")}>
                <label className="board-select-all">
                    <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        ref={(el) => {
                            if (el) el.indeterminate = !allFilteredSelected && filtered.some((c) => selected.has(c.id));
                        }}
                        onChange={toggleSelectAll}
                        disabled={filtered.length === 0}
                    />
                    {selected.size > 0 ? t("selectedCount", { count: selected.size }) : t("selectAll", { count: filtered.length })}
                </label>
                {selected.size === 0 && <span className="board-selection-hint">{t("selectionHint")}</span>}
                <div className="board-selection-actions">{bulkActions("toolbar")}</div>
            </div>

            {notice !== null && (
                <div className="board-notice" role="status">
                    <CheckCircle2 size={16} />
                    <span>{t("analysisDone", { count: notice })}</span>
                    {sort !== "profit" && (
                        <button className="btn btn-outline btn-sm" onClick={() => setSort("profit")}>
                            {t("sortByProfit")}
                        </button>
                    )}
                    <button className="btn btn-ghost btn-sm btn-icon" style={{ marginLeft: "auto", color: "inherit" }} onClick={() => setNotice(null)} aria-label={t("dismiss")}>
                        <X size={14} />
                    </button>
                </div>
            )}

            {filtered.length === 0 ? (
                <p style={{ color: "var(--text-muted)", fontSize: 14, padding: 32, textAlign: "center" }}>{t("noResults")}</p>
            ) : (
                <div className={"car-grid" + (layout === "row" ? " is-rows" : "")}>
                    {filtered.map((car) => (
                        <CarCard
                            key={car.id}
                            car={car}
                            layout={layout}
                            rank={ranks.get(car.id) ?? null}
                            selected={selected.has(car.id)}
                            inquiryCount={inquiryCounts[car.id] ?? 0}
                            fbPrice={fbPrices[car.id]}
                            busy={busyIds.has(car.id) || bulkBusy}
                            onToggleSelect={() => toggleSelect(car.id)}
                            onStatusChange={(status) => patchCar(car.id, { status })}
                            onMmrChange={(mmr) => patchCar(car.id, { mmr })}
                            onAnalyze={() => setAnalyzeIds([car.id])}
                            onClearAnalysis={() => clearAnalysis(car.id)}
                            onPublish={() => setFbModalCarId(car.id)}
                            onMarketSearch={() => searchOnFacebookMarketplace(car)}
                            onShowAutoCheck={() => setAutoCheckCarId(car.id)}
                            onShowDemand={() => setDemandCarId(car.id)}
                            onDelete={() => deleteCar(car.id)}
                        />
                    ))}
                </div>
            )}

            {selected.size > 0 && !selectionRowVisible && (
                <div className="selection-bar" role="region" aria-label={t("selectedCount", { count: selected.size })}>
                    <span className="selection-bar-count">{t("selectedCount", { count: selected.size })}</span>
                    {bulkActions("bar")}
                </div>
            )}

            {analyzeIds && (
                <AnalyzeModal
                    carIds={analyzeIds}
                    cars={cars}
                    initialBidMarkupOverMmr={markup.bidMarkupOverMmr}
                    initialTargetMarkupOverCost={markup.targetMarkupOverCost}
                    onCarsChange={setCars}
                    onAnalyzed={(results, savedMarkup) => {
                        const byId = new Map(results.map((r) => [r.id, r]));
                        setCars((prev) => prev.map((c) => (byId.has(c.id) ? applyAnalysisResult(c, byId.get(c.id)!) : c)));
                        setMarkup(savedMarkup);
                        setNotice(results.length);
                        setSelected(new Set());
                        setAnalyzeIds(null);
                    }}
                    onClose={closeAnalyze}
                />
            )}

            {fbModalCarId && <PublishToFacebookModal carId={fbModalCarId} isAdmin={isAdmin} onClose={() => setFbModalCarId(null)} />}

            {autoCheckCarId &&
                (() => {
                    const car = cars.find((c) => c.id === autoCheckCarId);
                    return car ? <AutoCheckDetailsModal car={car} onClose={() => setAutoCheckCarId(null)} /> : null;
                })()}

            {demandCarId &&
                (() => {
                    const car = cars.find((c) => c.id === demandCarId);
                    return car ? (
                        <FbDemandModal carId={car.id} title={`${car.year ?? ""} ${car.make ?? ""} ${car.model ?? ""}`.trim()} onClose={() => setDemandCarId(null)} />
                    ) : null;
                })()}
        </div>
    );
}
