"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Bot, ChevronRight, Gauge, MapPin, RotateCcw, Search, Share2, Trash2 } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import { hasCleanTitle, isAutoCheckRisky } from "@/lib/autocheck";
import CarThumb from "@/components/ui/CarThumb";

export const STATUS_VALUES = ["new", "listed", "sold"] as const;

// "row" — горизонтальная карточка (по умолчанию): фото слева, цифры и анализ
// в одну строку, удобно сравнивать машины друг под другом. "grid" — плитка.
export type CardLayout = "row" | "grid";

export function toNumber(value: string | null | undefined): number {
    if (!value) return NaN;
    const n = Number(String(value).replace(/[^\d.]/g, ""));
    return Number.isFinite(n) ? n : NaN;
}

function fmtMoney(n: number | null | undefined): string {
    if (n === null || n === undefined || Number.isNaN(n)) return "—";
    return (n < 0 ? "−$" : "$") + Math.abs(Math.round(n)).toLocaleString();
}

// Номер линии на аукционе — первый сегмент в car.location до "•", вида
// "A/82" (буква ряда + номер), см. carmax.js/adesa.js в auction-to-marketplace.
// Строго проверяем форму, чтобы не принять за номер линии город/штат из старых
// записей, у которых location — просто "Conroe, TX" без номера линии.
const LINE_PATTERN = /^([A-Za-z]{0,3})\s*\/?\s*(\d+)\s*$/;

export function parseLine(location: string | null | undefined): { label: string; letter: string; num: number } | null {
    if (!location) return null;
    const first = location.split("•")[0].trim();
    const m = first.match(LINE_PATTERN);
    if (!m) return null;
    return { label: first, letter: m[1].toUpperCase(), num: Number(m[2]) };
}

// Цена: текущая на Facebook (последняя, прочитанная расширением при
// синхронизации), а пока её нет — целевая из анализа (aiTargetPrice), а если и
// анализа нет — прежняя цена машины. Само поле car.price не трогаем: его
// использует страница расходов как цену покупки.
export function displayPrice(car: CarWithParsed, fbPrices: Record<string, number>): number {
    return fbPrices[car.id] ?? car.aiTargetPrice ?? toNumber(car.price);
}

export function isAnalyzed(car: CarWithParsed): boolean {
    return car.aiExpectedProfit !== null && car.aiExpectedProfit !== undefined;
}

// MMR правится прямо в карточке: клик — поле ввода, Enter/уход фокуса —
// сохранить, Esc — отмена, пустое значение — очистить.
function MmrValue({ value, disabled, title, onSave }: { value: string | null; disabled: boolean; title: string; onSave: (value: string | null) => void }) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState("");
    const current = value ? toNumber(value) : NaN;

    function commit() {
        setEditing(false);
        const trimmed = draft.trim();
        if (trimmed === "") {
            if (value) onSave(null);
            return;
        }
        const n = Number(trimmed);
        if (Number.isFinite(n) && n >= 0 && n !== current) onSave(String(Math.round(n)));
    }

    if (editing) {
        return (
            <input
                className="input input-cell"
                style={{ width: "100%", padding: "2px 6px", fontSize: 13.5 }}
                type="number"
                inputMode="numeric"
                min={0}
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setEditing(false);
                }}
            />
        );
    }

    return (
        <button
            type="button"
            className="mmr-edit"
            disabled={disabled}
            title={title}
            onClick={() => {
                setDraft(Number.isNaN(current) ? "" : String(Math.round(current)));
                setEditing(true);
            }}
        >
            {Number.isNaN(current) ? "—" : `$${Math.round(current).toLocaleString()}`}
        </button>
    );
}

function Stat({ label, children, title }: { label: string; children: React.ReactNode; title?: string }) {
    return (
        <div className="car-card-stat" title={title}>
            <div className="car-stat-label">{label}</div>
            <div className="car-stat-value">{children}</div>
        </div>
    );
}

export default function CarCard({
    car,
    layout,
    rank,
    selected,
    inquiryCount,
    fbPrice,
    busy,
    onToggleSelect,
    onStatusChange,
    onMmrChange,
    onAnalyze,
    onClearAnalysis,
    onPublish,
    onMarketSearch,
    onShowAutoCheck,
    onShowDemand,
    onDelete,
}: {
    car: CarWithParsed;
    layout: CardLayout;
    rank: number | null;
    selected: boolean;
    inquiryCount: number;
    fbPrice: number | undefined;
    busy: boolean;
    onToggleSelect: () => void;
    onStatusChange: (status: string) => void;
    onMmrChange: (mmr: string | null) => void;
    onAnalyze: () => void;
    onClearAnalysis: () => void;
    onPublish: () => void;
    onMarketSearch: () => void;
    onShowAutoCheck: () => void;
    onShowDemand: () => void;
    onDelete: () => void;
}) {
    const t = useTranslations("carTable");
    const tA = useTranslations("analysis");
    const tStatus = useTranslations("statuses");
    const tRisk = useTranslations("riskLevels");
    const tAutoCheck = useTranslations("autocheck");

    const name = `${car.year ?? ""} ${car.make ?? ""} ${car.model ?? ""}`.trim();
    const line = parseLine(car.location)?.label;
    const price = fbPrice ?? car.aiTargetPrice ?? toNumber(car.price);
    const analyzed = isAnalyzed(car);
    const profit = car.aiExpectedProfit ?? 0;
    const showDemand = car.status === "listed" || inquiryCount > 0;

    return (
        <article className={"car-card" + (layout === "row" ? " car-card--row" : "") + (selected ? " is-selected" : "")}>
            <div className="car-card-media">
                <Link href={`/cars/${car.id}`} aria-label={name} tabIndex={-1}>
                    <CarThumb carId={car.id} className="car-card-img" />
                </Link>
                <label className="car-card-check" title={t("selectCar")}>
                    <input type="checkbox" checked={selected} onChange={onToggleSelect} aria-label={t("selectCarNamed", { name })} />
                </label>
                <select
                    className={
                        "select select-sm badge-select car-card-status " +
                        (car.status === "listed" ? "badge-success" : car.status === "sold" ? "badge-danger" : "badge-neutral")
                    }
                    value={car.status}
                    disabled={busy}
                    onChange={(e) => onStatusChange(e.target.value)}
                    aria-label={t("headers.status")}
                >
                    {STATUS_VALUES.map((v) => (
                        <option key={v} value={v}>
                            {tStatus(v)}
                        </option>
                    ))}
                </select>
                {rank !== null && (
                    <span className={"car-card-rank" + (rank === 1 ? " is-top" : "")} title={t("rankHint")}>
                        {t("rankBadge", { rank })}
                    </span>
                )}
            </div>

            <div className="car-card-body">
                <div className="car-card-head">
                    <Link href={`/cars/${car.id}`} className="car-card-title">
                        {name || "—"}
                    </Link>
                    <div className="car-card-meta">
                        {car.trim && <span>{car.trim}</span>}
                        {car.mileage && (
                            <span className="car-chip">
                                <Gauge size={13} /> {t("mileageValue", { value: Number(car.mileage).toLocaleString() })}
                            </span>
                        )}
                        {line && (
                            <span className="car-chip car-chip--accent">
                                <MapPin size={13} /> {t("lineValue", { line })}
                            </span>
                        )}
                        {car.vin && (
                            <span className="mono" title={car.vin}>
                                …{car.vin.slice(-6)}
                            </span>
                        )}
                        {car.hasAutoCheck && (
                            <button
                                className={"badge " + (isAutoCheckRisky(car) ? "badge-danger" : "badge-success")}
                                style={{ border: "none", cursor: "pointer", fontFamily: "inherit", padding: "2px 8px", fontSize: 11.5 }}
                                onClick={onShowAutoCheck}
                                title={tAutoCheck("modalTitle")}
                            >
                                {isAutoCheckRisky(car)
                                    ? tAutoCheck("badgeRisk")
                                    : hasCleanTitle(car)
                                      ? tAutoCheck("badgeCleanTitle")
                                      : `AutoCheck ${tAutoCheck("badgeYes")}`}
                            </button>
                        )}
                    </div>
                </div>

                <div className="car-card-stats">
                    <Stat label={t("headers.mmr")} title={t("headers.mmrEdit")}>
                        <MmrValue value={car.mmr} disabled={busy} title={t("headers.mmrEdit")} onSave={onMmrChange} />
                    </Stat>
                    <Stat label={t("headers.price")} title={fbPrice !== undefined ? t("priceFromFacebook") : undefined}>
                        {Number.isNaN(price) ? "—" : fmtMoney(price)}
                    </Stat>
                    <Stat label={t("headers.demand")} title={t("headers.demandHint")}>
                        {showDemand ? (
                            <button className="car-stat-link" onClick={onShowDemand} title={t("headers.demandHint")}>
                                {t("demandValue", { count: inquiryCount })}
                            </button>
                        ) : (
                            <span style={{ color: "var(--text-muted)" }}>—</span>
                        )}
                    </Stat>
                </div>

                {analyzed ? (
                    <div className="car-analysis">
                        <div className="car-analysis-head">
                            <div>
                                <div className="car-stat-label">{tA("headers.expectedProfit")}</div>
                                <div className="car-analysis-profit" style={{ color: profit >= 0 ? "var(--success-text)" : "var(--danger-text)" }}>
                                    {fmtMoney(car.aiExpectedProfit)}
                                </div>
                            </div>
                            {car.aiRiskLevel && (
                                <span
                                    className={"badge " + (car.aiRiskLevel === "low" ? "badge-success" : car.aiRiskLevel === "high" ? "badge-danger" : "badge-neutral")}
                                    title={tA("headers.risk")}
                                >
                                    {t("riskValue", { level: tRisk(car.aiRiskLevel as "low" | "medium" | "high") })}
                                </span>
                            )}
                        </div>
                        <div className="car-analysis-row">
                            <div>
                                <div className="car-stat-label">{t("bidRange")}</div>
                                <div className="car-stat-value" style={{ fontSize: 13.5 }}>
                                    {fmtMoney(car.aiMinBid)} – {fmtMoney(car.aiMaxBid)}
                                </div>
                            </div>
                            <div>
                                <div className="car-stat-label">{tA("headers.targetPrice")}</div>
                                <div className="car-stat-value" style={{ fontSize: 13.5 }}>{fmtMoney(car.aiTargetPrice)}</div>
                            </div>
                        </div>
                        <details>
                            <summary>
                                <ChevronRight size={14} className="details-chevron" style={{ transition: "transform .15s" }} />
                                {t("analysisDetails")}
                            </summary>
                            {car.aiComment && <p className="car-analysis-comment">{car.aiComment}</p>}
                            <dl className="car-analysis-dl">
                                <dt>{tA("headers.titleAccident")}</dt>
                                <dd style={{ fontWeight: 500 }}>{car.aiTitleStatus || "—"}</dd>
                                <dt>{tA("headers.openRecalls")}</dt>
                                <dd style={{ fontWeight: 500 }}>{car.aiOpenComplaints || "—"}</dd>
                                <dt>{tA("headers.owners")}</dt>
                                <dd>{car.aiOwnersCount || "—"}</dd>
                                <dt>{tA("headers.purchaseFee")}</dt>
                                <dd>{fmtMoney(car.aiPurchaseFee)}</dd>
                                <dt>{tA("headers.maxCost")}</dt>
                                <dd>{fmtMoney((car.aiMaxBid ?? 0) + (car.aiPurchaseFee ?? 0))}</dd>
                                <dt>{tA("headers.saleFee")}</dt>
                                <dd>{fmtMoney(car.aiSaleFee)}</dd>
                                <dt>{tA("headers.netProceeds")}</dt>
                                <dd>{fmtMoney(car.aiNetProceeds)}</dd>
                            </dl>
                            <div className="car-analysis-actions">
                                <button className="btn btn-outline btn-sm" onClick={onAnalyze} disabled={busy}>
                                    <RotateCcw size={13} /> {t("rerunAnalysis")}
                                </button>
                                <button className="btn btn-ghost btn-sm" onClick={onClearAnalysis} disabled={busy}>
                                    {t("clearAnalysis")}
                                </button>
                            </div>
                        </details>
                    </div>
                ) : (
                    <div className="car-analysis-empty">
                        <span>{t("notAnalyzed")}</span>
                        <button className="btn btn-outline btn-sm" onClick={onAnalyze} disabled={busy} style={{ color: "var(--primary)" }}>
                            <Bot size={14} /> {t("analyze")}
                        </button>
                    </div>
                )}
            </div>

            <div className="car-card-footer">
                <button className="btn btn-accent btn-sm" onClick={onPublish}>
                    <Share2 size={14} /> {tA("publishToFacebook")}
                </button>
                <div className="car-card-footer-icons">
                    <button className="btn btn-outline btn-sm btn-icon" onClick={onMarketSearch} title={tA("marketSearch")} aria-label={tA("marketSearch")}>
                        <Search size={14} />
                    </button>
                    <button
                        className="btn btn-outline btn-sm btn-icon"
                        style={{ color: "var(--danger-text)" }}
                        onClick={onDelete}
                        disabled={busy}
                        title={t("deleteRow")}
                        aria-label={t("deleteRow")}
                    >
                        <Trash2 size={14} />
                    </button>
                </div>
            </div>
        </article>
    );
}
