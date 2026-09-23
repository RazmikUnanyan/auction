"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { CalendarOff, PiggyBank, Sparkles } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import CarThumb from "@/components/ui/CarThumb";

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
            className="input input-cell"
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

const STATUS_FILTER_VALUES = ["all", "sold", "listed"] as const;
type StatusFilter = (typeof STATUS_FILTER_VALUES)[number];

export default function ExpensesPage({ cars: initialCars }: { cars: CarWithParsed[] }) {
    const t = useTranslations("expenses");
    const tStatus = useTranslations("statuses");
    const locale = useLocale();
    const [cars, setCars] = useState(initialCars);
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
    const [savingId, setSavingId] = useState<string | null>(null);
    const [calcId, setCalcId] = useState<string | null>(null);
    const [calcErrors, setCalcErrors] = useState<Record<string, string>>({});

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
    const monthTotals = useMemo(() => sumRows(monthRows), [monthRows]);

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
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginBottom: 16 }}>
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
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 20 }}>
                    <SummaryStat label={t("yearSummary.spent")} value={fmt(yearTotals.spent)} />
                    <SummaryStat label={t("yearSummary.earned")} value={fmt(yearTotals.earned)} />
                    <SummaryStat
                        label={t("yearSummary.profit")}
                        value={fmt(yearTotals.profit)}
                        color={yearTotals.profit >= 0 ? "var(--success-text)" : "var(--danger-text)"}
                    />
                    <SummaryStat label={t("yearSummary.sold")} value={String(yearTotals.soldCount)} />
                </div>
            </div>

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

            {monthRows.length === 0 ? (
                <EmptyState
                    icon={<CalendarOff size={28} />}
                    title={t("monthNoCars")}
                    subtitle={t("monthNoCarsHint")}
                />
            ) : (
                <div className="card table-wrap" style={{ padding: 16 }}>
                    <table className="data-table" style={{ minWidth: 1180 }}>
                        <thead>
                            <tr>
                                <th style={{ cursor: "default" }}></th>
                                <th style={{ cursor: "default" }}>{t("headers.car")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.vin")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.status")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.soldDate")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.purchasePrice")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.expenses")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.totalCost")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.soldPrice")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.profit")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {monthRows.map(({ car, purchasePrice, expensesTotal, totalCost, soldPrice, profit }) => (
                                <tr key={car.id} style={{ verticalAlign: "top" }}>
                                    <td>
                                        <CarThumb carId={car.id} />
                                    </td>
                                    <td>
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
                                    <td>{(() => { const d = displayDate(car); return d ? dateFormatter.format(d) : "—"; })()}</td>
                                    <td>
                                        <EditableAmount
                                            key={`price-${car.id}-${purchasePrice}`}
                                            value={purchasePrice || null}
                                            placeholder={t("purchasePricePlaceholder")}
                                            disabled={savingId === car.id}
                                            onSave={(v) => savePrice(car.id, v)}
                                        />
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
                                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                                            <button
                                                type="button"
                                                className="btn btn-outline btn-sm"
                                                style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                                                onClick={() => recalcExpenses(car.id)}
                                                disabled={calcId === car.id}
                                            >
                                                <Sparkles size={13} />
                                                {calcId === car.id ? t("recalculating") : t("recalcButton")}
                                            </button>
                                        </div>
                                        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>
                                            {t("aiTotalLabel")} <strong style={{ color: "var(--text)" }}>{fmt(expensesTotal)}</strong>
                                        </div>
                                        {calcErrors[car.id] && (
                                            <div style={{ fontSize: 12, color: "var(--danger-text)", marginTop: 4 }}>
                                                {calcErrors[car.id]}
                                            </div>
                                        )}
                                    </td>
                                    <td className="cell-highlight">{fmt(totalCost)}</td>
                                    <td>
                                        <EditableAmount
                                            key={`sold-${car.id}-${soldPrice}`}
                                            value={soldPrice}
                                            placeholder={t("soldPricePlaceholder")}
                                            disabled={savingId === car.id}
                                            onSave={(v) => saveSoldPrice(car.id, v)}
                                        />
                                    </td>
                                    <td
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
                            ))}
                        </tbody>
                        <tfoot>
                            <tr>
                                <td colSpan={7} style={{ textAlign: "right", fontWeight: 600, color: "var(--text-muted)" }}>
                                    {t("totals.label")}
                                </td>
                                <td style={{ fontWeight: 700 }}>{fmt(monthTotals.spent)}</td>
                                <td style={{ fontWeight: 700 }}>{fmt(monthTotals.earned)}</td>
                                <td
                                    style={{
                                        fontWeight: 700,
                                        color: monthTotals.profit >= 0 ? "var(--success-text)" : "var(--danger-text)",
                                    }}
                                >
                                    {fmt(monthTotals.profit)}
                                </td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            )}
        </div>
    );
}

function SummaryStat({ label, value, color }: { label: string; value: string; color?: string }) {
    return (
        <div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 2 }}>{label}</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: color ?? "var(--text)" }}>{value}</div>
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
