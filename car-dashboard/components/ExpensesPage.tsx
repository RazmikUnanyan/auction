"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import {
    CalendarOff,
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    PiggyBank,
    Search,
    SearchX,
    Sparkles,
    X,
} from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import CarThumb from "@/components/ui/CarThumb";
import { KpiCard } from "@/components/ui/Kpi";

function toNumber(value: string | null | undefined): number {
    if (!value) return 0;
    const n = Number(String(value).replace(/[^\d.]/g, ""));
    return Number.isFinite(n) ? n : 0;
}

function fmt(n: number) {
    const sign = n < 0 ? "-" : "";
    return sign + "$" + Math.round(Math.abs(n)).toLocaleString();
}

// Месяц, в который попадает машина на этой странице. Проданные — по дате
// продажи (soldAt; для старых записей до появления этого поля падаем на
// updatedAt, чтобы машина не пропала со страницы). Опубликованные, но ещё
// не проданные — всегда в текущем месяце: это вычисляется на лету при
// каждом рендере, поэтому такая машина сама "переезжает" в новую вкладку
// месяца, как только наступает следующий месяц, без каких-либо крон-джобов.
function bucketDate(car: CarWithParsed): Date {
    if (car.status === "sold") return new Date(car.soldAt ?? car.updatedAt);
    return new Date();
}

// Дата, которая показывается в столбце таблицы — в отличие от bucketDate,
// это не "текущая дата" для listed-машин, а реальная дата события (когда
// опубликована), иначе колонка была бы одинаковой у всех неproданных строк.
function displayDate(car: CarWithParsed): Date | null {
    if (car.status === "sold") return new Date(car.soldAt ?? car.updatedAt);
    return car.listedAt ? new Date(car.listedAt) : null;
}

type Row = {
    car: CarWithParsed;
    purchasePrice: number;
    expensesTotal: number;
    totalCost: number;
    soldPrice: number | null;
    profit: number | null;
};

function buildRow(car: CarWithParsed): Row {
    const purchasePrice = toNumber(car.price);
    const expensesTotal = car.expensesTotal ?? 0;
    const totalCost = purchasePrice + expensesTotal;
    const soldPrice = car.soldPrice ?? null;
    const profit = soldPrice !== null ? soldPrice - totalCost : null;
    return { car, purchasePrice, expensesTotal, totalCost, soldPrice, profit };
}

function sumRows(rows: Row[]) {
    let spent = 0;
    let earned = 0;
    let profit = 0;
    let soldCount = 0;
    for (const r of rows) {
        spent += r.totalCost;
        if (r.soldPrice !== null) {
            earned += r.soldPrice;
            profit += r.profit ?? 0;
            soldCount++;
        }
    }
    return { spent, earned, profit, soldCount };
}

type SortKey = "car" | "date" | "purchasePrice" | "totalCost" | "soldPrice" | "profit";
type SortDir = "asc" | "desc";

// Пустые значения (машина ещё не продана — soldPrice/profit нет, или нет
// даты) всегда уходят в конец списка, независимо от направления сортировки
// — так же, как в CarTable на дашборде.
function compareNullable(a: number | null, b: number | null, dir: SortDir): number {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return dir === "asc" ? a - b : b - a;
}

function sortRows(rows: Row[], key: SortKey, dir: SortDir): Row[] {
    const sorted = [...rows];
    sorted.sort((a, b) => {
        switch (key) {
            case "car": {
                const an = `${a.car.year ?? ""} ${a.car.make ?? ""} ${a.car.model ?? ""}`.trim();
                const bn = `${b.car.year ?? ""} ${b.car.make ?? ""} ${b.car.model ?? ""}`.trim();
                const cmp = an.localeCompare(bn);
                return dir === "asc" ? cmp : -cmp;
            }
            case "date":
                return compareNullable(displayDate(a.car)?.getTime() ?? null, displayDate(b.car)?.getTime() ?? null, dir);
            case "purchasePrice":
                return dir === "asc" ? a.purchasePrice - b.purchasePrice : b.purchasePrice - a.purchasePrice;
            case "totalCost":
                return dir === "asc" ? a.totalCost - b.totalCost : b.totalCost - a.totalCost;
            case "soldPrice":
                return compareNullable(a.soldPrice, b.soldPrice, dir);
            case "profit":
                return compareNullable(a.profit, b.profit, dir);
            default:
                return 0;
        }
    });
    return sorted;
}

// Компактное редактируемое числовое поле ячейки таблицы — для цены покупки
// и цены продажи. Сохраняет по blur/Enter, а не на каждое нажатие, чтобы не
// заваливать API запросами. Ремонтируется (через key на месте использования)
// при каждом изменении value снаружи — так это состояние не нужно
// синхронизировать эффектом.
function EditableAmount({
    value,
    placeholder,
    disabled,
    onSave,
}: {
    value: number | null;
    placeholder: string;
    disabled: boolean;
    onSave: (value: number | null) => void;
}) {
    const [draft, setDraft] = useState(value === null ? "" : String(value));

    function commit() {
        const trimmed = draft.trim();
        if (trimmed === "") {
            if (value !== null) onSave(null);
            return;
        }
        const n = Number(trimmed);
        if (Number.isFinite(n) && n !== value) onSave(n);
    }

    return (
        <input
            className="input input-cell num"
            type="number"
            inputMode="decimal"
            placeholder={placeholder}
            value={draft}
            disabled={disabled}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
        />
    );
}

// Небольшая зелёная галочка с подписью, которая появляется на секунду-две
// после успешного сохранения поля — иначе автосохранение по blur проходит
// незаметно, и не всегда понятно, применилось ли изменение.
function SavedFlash({ label }: { label: string }) {
    return (
        <span
            style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                fontSize: 11.5,
                fontWeight: 600,
                color: "var(--success-text)",
            }}
        >
            <Check size={12} /> {label}
        </span>
    );
}

const STATUS_FILTER_VALUES = ["all", "sold", "listed"] as const;
type StatusFilter = (typeof STATUS_FILTER_VALUES)[number];

export default function ExpensesPage({ cars: initialCars }: { cars: CarWithParsed[] }) {
    const t = useTranslations("expenses");
    const tStatus = useTranslations("statuses");
    const locale = useLocale();
    const [cars, setCars] = useState(initialCars);
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
    const [search, setSearch] = useState("");
    const [savingId, setSavingId] = useState<string | null>(null);
    const [calcId, setCalcId] = useState<string | null>(null);
    const [calcErrors, setCalcErrors] = useState<Record<string, string>>({});
    const [sortKey, setSortKey] = useState<SortKey>("date");
    const [sortDir, setSortDir] = useState<SortDir>("desc");
    const [flashKey, setFlashKey] = useState<string | null>(null);
    const flashTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

    function flashSaved(key: string) {
        if (flashTimeout.current) clearTimeout(flashTimeout.current);
        setFlashKey(key);
        flashTimeout.current = setTimeout(() => setFlashKey(null), 1600);
    }

    function toggleSort(key: SortKey) {
        if (sortKey === key) {
            setSortDir((d) => (d === "asc" ? "desc" : "asc"));
        } else {
            setSortKey(key);
            setSortDir(key === "car" ? "asc" : "desc");
        }
    }

    function sortArrow(key: SortKey) {
        if (sortKey !== key) return null;
        return sortDir === "asc" ? <ChevronUp size={12} /> : <ChevronDown size={12} />;
    }

    const statusCounts = useMemo(() => {
        const counts: Record<string, number> = { all: cars.length };
        for (const car of cars) counts[car.status] = (counts[car.status] ?? 0) + 1;
        return counts;
    }, [cars]);

    // Отфильтрованный по статусу набор — из него считаются года, вкладки
    // месяцев и суммы. Сам `cars` не трогаем: полный список нужен, чтобы
    // верхний empty-state ("нет вообще ни одной машины") не путался с
    // "у этого фильтра/месяца пусто" (см. монтаж ниже).
    const filteredCars = useMemo(
        () => (statusFilter === "all" ? cars : cars.filter((c) => c.status === statusFilter)),
        [cars, statusFilter]
    );

    const years = useMemo(() => {
        const set = new Set<number>();
        set.add(new Date().getFullYear());
        for (const car of filteredCars) set.add(bucketDate(car).getFullYear());
        return Array.from(set).sort((a, b) => b - a);
    }, [filteredCars]);

    const [year, setYear] = useState<number>(() => years[0] ?? new Date().getFullYear());
    const safeYear = years.includes(year) ? year : years[0];

    const monthFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { month: "long" }), [locale]);
    const dateFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short" }), [locale]);
    const fullDateFormatter = useMemo(
        () => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short", year: "numeric" }),
        [locale]
    );

    const monthGroups = useMemo(() => {
        const groups: CarWithParsed[][] = Array.from({ length: 12 }, () => []);
        for (const car of filteredCars) {
            const d = bucketDate(car);
            if (d.getFullYear() !== safeYear) continue;
            groups[d.getMonth()].push(car);
        }
        return groups;
    }, [filteredCars, safeYear]);

    const monthsWithData = useMemo(
        () => monthGroups.map((_, i) => i).filter((i) => monthGroups[i].length > 0),
        [monthGroups]
    );

    const [month, setMonth] = useState<number>(() => new Date().getMonth());
    const activeMonth = monthGroups[month]?.length > 0 ? month : monthsWithData[0] ?? month;

    // Поиск ищет по всем годам и месяцам сразу (в пределах фильтра по
    // статусу) — не нужно вспоминать, в каком месяце продалась нужная
    // машина, чтобы её найти. Пока поиск активен, переключатель года и
    // вкладки месяцев скрыты — они не имеют смысла для результатов,
    // разбросанных по разным периодам.
    const isSearching = search.trim().length > 0;
    const searchRows = useMemo(() => {
        if (!isSearching) return [];
        const q = search.trim().toLowerCase();
        return filteredCars
            .filter((c) => {
                const haystack = [c.year, c.make, c.model, c.trim, c.vin].filter(Boolean).join(" ").toLowerCase();
                return haystack.includes(q);
            })
            .map(buildRow);
    }, [filteredCars, search, isSearching]);

    async function savePrice(id: string, value: number | null) {
        setSavingId(id);
        const priceStr = value === null ? null : String(value);
        setCars((prev) => prev.map((c) => (c.id === id ? { ...c, price: priceStr } : c)));
        try {
            await fetch(`/api/cars/${id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ price: priceStr }),
            });
            flashSaved(`${id}:price`);
        } finally {
            setSavingId(null);
        }
    }

    async function saveSoldPrice(id: string, value: number | null) {
        setSavingId(id);
        setCars((prev) => prev.map((c) => (c.id === id ? { ...c, soldPrice: value } : c)));
        try {
            await fetch(`/api/cars/${id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ soldPrice: value }),
            });
            flashSaved(`${id}:soldPrice`);
        } finally {
            setSavingId(null);
        }
    }

    async function saveExpensesNotes(id: string, text: string) {
        setSavingId(id);
        setCars((prev) => prev.map((c) => (c.id === id ? { ...c, expensesNotes: text } : c)));
        try {
            await fetch(`/api/cars/${id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ expensesNotes: text }),
            });
            flashSaved(`${id}:notes`);
        } finally {
            setSavingId(null);
        }
    }

    async function recalcExpenses(id: string) {
        setCalcId(id);
        setCalcErrors((prev) => ({ ...prev, [id]: "" }));
        try {
            const resp = await fetch(`/api/cars/${id}/expenses-total`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ locale }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || t("recalcError"));
            setCars((prev) => prev.map((c) => (c.id === id ? { ...c, expensesTotal: data.expensesTotal } : c)));
        } catch (e) {
            setCalcErrors((prev) => ({ ...prev, [id]: e instanceof Error ? e.message : t("recalcError") }));
        } finally {
            setCalcId(null);
        }
    }

    const yearRows = useMemo(
        () => filteredCars.filter((c) => bucketDate(c).getFullYear() === safeYear).map(buildRow),
        [filteredCars, safeYear]
    );
    const yearTotals = useMemo(() => sumRows(yearRows), [yearRows]);

    const monthRows = useMemo(() => (monthGroups[activeMonth] ?? []).map(buildRow), [monthGroups, activeMonth]);

    const activeRows = isSearching ? searchRows : monthRows;
    const activeTotals = useMemo(() => sumRows(activeRows), [activeRows]);
    const displayedRows = useMemo(() => sortRows(activeRows, sortKey, sortDir), [activeRows, sortKey, sortDir]);

    // Стрелки прокрутки таблицы вбок + "прилипающая" колонка "Машина" — те же
    // паттерны, что на /analysis, чтобы на узких экранах не приходилось
    // гадать, что таблицу вообще можно листать по горизонтали.
    const [carColScrolled, setCarColScrolled] = useState(false);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);
    const tableWrapRef = useRef<HTMLDivElement>(null);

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

    useEffect(() => {
        const el = tableWrapRef.current;
        if (!el) return;
        updateScrollButtons(el);
        const observer = new ResizeObserver(() => updateScrollButtons(el));
        observer.observe(el);
        return () => observer.disconnect();
    }, [displayedRows.length]);

    if (cars.length === 0) {
        return (
            <EmptyState
                icon={<PiggyBank size={30} />}
                title={t("noCars")}
                subtitle={t("noCarsHint")}
            />
        );
    }

    return (
        <div>
            <div className="tabs" style={{ marginBottom: 16 }}>
                {STATUS_FILTER_VALUES.map((v) => (
                    <button
                        key={v}
                        className={"tab-btn" + (statusFilter === v ? " active" : "")}
                        onClick={() => setStatusFilter(v)}
                    >
                        {t("tabWithCount", {
                            label: v === "all" ? t("statusTabAll") : tStatus(v),
                            count: statusCounts[v] ?? 0,
                        })}
                    </button>
                ))}
            </div>

            <div className="card" style={{ padding: 16, marginBottom: 16 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginBottom: 16 }}>
                <div style={{ position: "relative", flex: "1 1 260px", maxWidth: 360 }}>
                    <Search
                        size={15}
                        style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", pointerEvents: "none" }}
                    />
                    <input
                        className="input"
                        style={{ paddingLeft: 34, paddingRight: search ? 34 : 12 }}
                        placeholder={t("searchPlaceholder")}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                    {search && (
                        <button
                            type="button"
                            onClick={() => setSearch("")}
                            aria-label={t("clearSearch")}
                            style={{
                                position: "absolute",
                                right: 6,
                                top: "50%",
                                transform: "translateY(-50%)",
                                border: "none",
                                background: "none",
                                color: "var(--text-muted)",
                                cursor: "pointer",
                                display: "flex",
                                padding: 4,
                                borderRadius: 6,
                            }}
                        >
                            <X size={14} />
                        </button>
                    )}
                </div>

                {!isSearching && (
                    <>
                        <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("yearLabel")}</span>
                        <select
                            className="select"
                            style={{ width: "auto" }}
                            value={safeYear}
                            onChange={(e) => setYear(Number(e.target.value))}
                        >
                            {years.map((y) => (
                                <option key={y} value={y}>
                                    {y}
                                </option>
                            ))}
                        </select>
                    </>
                )}
            </div>

            {!isSearching && (
                <div
                    style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                        gap: 12,
                    }}
                >
                    <KpiCard label={t("yearSummary.spent")} value={fmt(yearTotals.spent)} />
                    <KpiCard label={t("yearSummary.earned")} value={fmt(yearTotals.earned)} />
                    <KpiCard
                        label={t("yearSummary.profit")}
                        value={fmt(yearTotals.profit)}
                        accent={yearTotals.profit >= 0 ? "success" : "danger"}
                    />
                    <KpiCard label={t("yearSummary.sold")} value={String(yearTotals.soldCount)} />
                </div>
            )}
            </div>

            {isSearching ? (
                <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text)", marginBottom: 12 }}>
                    {t("searchResultsCount", { count: displayedRows.length, query: search.trim() })}
                </div>
            ) : (
                <div className="tabs">
                    {monthGroups.map((group, i) => (
                        <button
                            key={i}
                            className={"tab-btn" + (activeMonth === i ? " active" : "")}
                            onClick={() => setMonth(i)}
                            disabled={group.length === 0}
                            style={group.length === 0 ? { opacity: 0.4, cursor: "default" } : undefined}
                        >
                            {capitalize(monthFormatter.format(new Date(safeYear, i, 1)))} ({group.length})
                        </button>
                    ))}
                </div>
            )}

            {displayedRows.length === 0 ? (
                isSearching ? (
                    <EmptyState icon={<SearchX size={28} />} title={t("searchNoResults")} subtitle={t("searchNoResultsHint")} />
                ) : (
                    <EmptyState
                        icon={<CalendarOff size={28} />}
                        title={t("monthNoCars")}
                        subtitle={t("monthNoCarsHint")}
                    />
                )
            ) : (
                <div className="card" style={{ padding: 16 }}>
                    <div style={{ display: "flex", alignItems: "stretch" }}>
                        <button
                            type="button"
                            onClick={() => scrollTableBy(-400)}
                            disabled={!canScrollLeft}
                            aria-label={t("scrollTableLeft")}
                            style={{
                                flexShrink: 0,
                                width: 26,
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
                            <ChevronLeft size={18} />
                        </button>

                        <div
                            ref={tableWrapRef}
                            onScroll={handleTableScroll}
                            className={"table-wrap" + (carColScrolled ? " is-scrolled" : "")}
                            style={{ flex: 1, minWidth: 0 }}
                        >
                            <table className="data-table" style={{ minWidth: 1180 }}>
                                <thead>
                                    <tr>
                                        <th style={{ cursor: "default" }}></th>
                                        <th className="col-sticky" onClick={() => toggleSort("car")} style={{ minWidth: 200 }}>
                                            {t("headers.car")} <span className="sort-arrow">{sortArrow("car")}</span>
                                        </th>
                                        <th style={{ cursor: "default" }}>{t("headers.vin")}</th>
                                        <th style={{ cursor: "default" }}>{t("headers.status")}</th>
                                        <th onClick={() => toggleSort("date")}>
                                            {t("headers.soldDate")} <span className="sort-arrow">{sortArrow("date")}</span>
                                        </th>
                                        <th className="num" onClick={() => toggleSort("purchasePrice")}>
                                            {t("headers.purchasePrice")} <span className="sort-arrow">{sortArrow("purchasePrice")}</span>
                                        </th>
                                        <th style={{ cursor: "default" }}>{t("headers.expenses")}</th>
                                        <th className="num" onClick={() => toggleSort("totalCost")}>
                                            {t("headers.totalCost")} <span className="sort-arrow">{sortArrow("totalCost")}</span>
                                        </th>
                                        <th className="num" onClick={() => toggleSort("soldPrice")}>
                                            {t("headers.soldPrice")} <span className="sort-arrow">{sortArrow("soldPrice")}</span>
                                        </th>
                                        <th className="num" onClick={() => toggleSort("profit")}>
                                            {t("headers.profit")} <span className="sort-arrow">{sortArrow("profit")}</span>
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {displayedRows.map(({ car, purchasePrice, expensesTotal, totalCost, soldPrice, profit }) => {
                                        const d = displayDate(car);
                                        return (
                                            <tr key={car.id} style={{ verticalAlign: "top" }}>
                                                <td>
                                                    <CarThumb carId={car.id} />
                                                </td>
                                                <td className="col-sticky">
                                                    <Link href={`/cars/${car.id}`} className="link">
                                                        {car.year} {car.make} {car.model}
                                                    </Link>
                                                    {car.trim && <div style={{ color: "var(--text-muted)", fontSize: 12 }}>{car.trim}</div>}
                                                </td>
                                                <td className="mono">{(car.vin || "").slice(-6) || "—"}</td>
                                                <td>
                                                    <span className={"badge " + (car.status === "sold" ? "badge-danger" : "badge-success")}>
                                                        {tStatus(car.status)}
                                                    </span>
                                                </td>
                                                <td>{d ? (isSearching ? fullDateFormatter.format(d) : dateFormatter.format(d)) : "—"}</td>
                                                <td>
                                                    <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
                                                        <EditableAmount
                                                            key={`price-${car.id}-${purchasePrice}`}
                                                            value={purchasePrice || null}
                                                            placeholder={t("purchasePricePlaceholder")}
                                                            disabled={savingId === car.id}
                                                            onSave={(v) => savePrice(car.id, v)}
                                                        />
                                                        {flashKey === `${car.id}:price` && <SavedFlash label={t("savedFlash")} />}
                                                    </div>
                                                </td>
                                                <td>
                                                    <textarea
                                                        key={`notes-${car.id}`}
                                                        className="input textarea-cell"
                                                        defaultValue={car.expensesNotes ?? ""}
                                                        placeholder={t("notesPlaceholder")}
                                                        disabled={savingId === car.id}
                                                        onBlur={(e) => {
                                                            if (e.target.value !== (car.expensesNotes ?? "")) {
                                                                saveExpensesNotes(car.id, e.target.value);
                                                            }
                                                        }}
                                                    />
                                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 8 }}>
                                                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                                                            {t("aiTotalLabel")} <strong style={{ color: "var(--text)" }}>{fmt(expensesTotal)}</strong>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline btn-sm"
                                                            style={{ display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0 }}
                                                            onClick={() => recalcExpenses(car.id)}
                                                            disabled={calcId === car.id}
                                                        >
                                                            <Sparkles size={13} />
                                                            {calcId === car.id ? t("recalculating") : t("recalcButton")}
                                                        </button>
                                                    </div>
                                                    {flashKey === `${car.id}:notes` && (
                                                        <div style={{ marginTop: 4 }}>
                                                            <SavedFlash label={t("savedFlash")} />
                                                        </div>
                                                    )}
                                                    {calcErrors[car.id] && (
                                                        <div style={{ fontSize: 12, color: "var(--danger-text)", marginTop: 4 }}>
                                                            {calcErrors[car.id]}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="num cell-highlight">{fmt(totalCost)}</td>
                                                <td>
                                                    <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
                                                        <EditableAmount
                                                            key={`sold-${car.id}-${soldPrice}`}
                                                            value={soldPrice}
                                                            placeholder={t("soldPricePlaceholder")}
                                                            disabled={savingId === car.id}
                                                            onSave={(v) => saveSoldPrice(car.id, v)}
                                                        />
                                                        {flashKey === `${car.id}:soldPrice` && <SavedFlash label={t("savedFlash")} />}
                                                    </div>
                                                </td>
                                                <td
                                                    className="num"
                                                    style={{
                                                        fontWeight: 700,
                                                        color:
                                                            profit === null
                                                                ? "var(--text-muted)"
                                                                : profit >= 0
                                                                    ? "var(--success-text)"
                                                                    : "var(--danger-text)",
                                                    }}
                                                >
                                                    {profit === null ? "—" : fmt(profit)}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <td colSpan={7} style={{ textAlign: "right", fontWeight: 600, color: "var(--text-muted)" }}>
                                            {isSearching ? t("totals.searchLabel") : t("totals.label")}
                                        </td>
                                        <td className="num" style={{ fontWeight: 700 }}>{fmt(activeTotals.spent)}</td>
                                        <td className="num" style={{ fontWeight: 700 }}>{fmt(activeTotals.earned)}</td>
                                        <td
                                            className="num"
                                            style={{
                                                fontWeight: 700,
                                                color: activeTotals.profit >= 0 ? "var(--success-text)" : "var(--danger-text)",
                                            }}
                                        >
                                            {fmt(activeTotals.profit)}
                                        </td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>

                        <button
                            type="button"
                            onClick={() => scrollTableBy(400)}
                            disabled={!canScrollRight}
                            aria-label={t("scrollTableRight")}
                            style={{
                                flexShrink: 0,
                                width: 26,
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
                            <ChevronRight size={18} />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

function EmptyState({ icon, title, subtitle }: { icon: ReactNode; title: string; subtitle: string }) {
    return (
        <div className="card empty-state">
            <div className="empty-state-icon">{icon}</div>
            <div className="empty-state-title">{title}</div>
            <div className="empty-state-subtitle">{subtitle}</div>
        </div>
    );
}

function capitalize(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}
