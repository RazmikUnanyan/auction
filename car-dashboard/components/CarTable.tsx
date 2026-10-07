"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Check, Copy, Search, Share2, Sparkles, Trash2 } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import { searchOnFacebookMarketplace } from "@/lib/facebook";
import { hasCleanTitle, isAutoCheckRisky } from "@/lib/autocheck";
import CarThumb from "@/components/ui/CarThumb";
import PublishToFacebookModal from "@/components/PublishToFacebookModal";
import AutoCheckDetailsModal from "@/components/AutoCheckDetailsModal";
import FbDemandModal from "@/components/FbDemandModal";
import EmptyCarsState from "@/components/EmptyCarsState";
import AnalysisModal, { applyAnalysisResult } from "@/components/AnalysisModal";
import AnalysisDetailsModal from "@/components/AnalysisDetailsModal";

// Под названием — последние 6 знаков VIN (их сверяют на аукционе), а кнопка
// копирует VIN целиком: его вставляют в AutoCheck, поиск и т.п.
function VinCopy({ vin, copyLabel, copiedLabel }: { vin: string; copyLabel: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(vin);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // буфер обмена недоступен (не https и т.п.) — просто ничего не делаем
    }
  }

  return (
    <div className="vin-copy" title={vin}>
      <span className="mono">{vin.slice(-6)}</span>
      <button type="button" className={"vin-copy-btn" + (copied ? " is-copied" : "")} onClick={copy} aria-label={copied ? copiedLabel : copyLabel} title={copied ? copiedLabel : copyLabel}>
        {copied ? <Check size={12} /> : <Copy size={12} />}
      </button>
    </div>
  );
}

// MMR в таблице правится прямо в ячейке: клик — поле ввода, Enter/уход фокуса — сохранить,
// Esc — отмена, пустое значение — очистить.
function MmrCell({ value, disabled, title, onSave }: { value: string | null; disabled: boolean; title: string; onSave: (value: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const current = value ? toNumber(value) : NaN;

  function start() {
    setDraft(Number.isNaN(current) ? "" : String(Math.round(current)));
    setEditing(true);
  }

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
      onClick={start}
    >
      {Number.isNaN(current) ? "—" : `$${Math.round(current).toLocaleString()}`}
    </button>
  );
}

// Заметки по машине (с аукциона + свои) — сохраняются при уходе фокуса.
// defaultValue + key по id: поле живёт само по себе, пока его редактируют.
function NotesCell({ value, placeholder, onSave }: { value: string | null; placeholder: string; onSave: (value: string | null) => void }) {
  return (
    <textarea
      className="input textarea-notes"
      defaultValue={value ?? ""}
      placeholder={placeholder}
      onBlur={(e) => {
        const next = e.target.value.trim();
        if (next !== (value ?? "").trim()) onSave(next || null);
      }}
    />
  );
}

const SORT_KEYS = ["createdAt", "profit", "maxBid", "minBid", "mmr", "price", "line", "mileage", "make", "demand"] as const;
type SortKey = (typeof SORT_KEYS)[number];
type SortDir = "asc" | "desc";

function toNumber(value: string | null | undefined): number {
  if (!value) return NaN;
  const n = Number(String(value).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : NaN;
}

// Номер линии на аукционе — первый сегмент в car.location до "•", вида
// "A/82" (буква ряда + номер), см. carmax.js/adesa.js в auction-to-marketplace.
// Строго проверяем форму, чтобы не принять за номер линии город/штат из старых
// записей, у которых location — просто "Conroe, TX" без номера линии.
const LINE_PATTERN = /^([A-Za-z]{0,3})\s*\/?\s*(\d+)\s*$/;

function parseLine(location: string | null | undefined): { label: string; letter: string; num: number } | null {
  if (!location) return null;
  const first = location.split("•")[0].trim();
  const m = first.match(LINE_PATTERN);
  if (!m) return null;
  return { label: first, letter: m[1].toUpperCase(), num: Number(m[2]) };
}

// Ручная правка линии: приводим ввод к виду расширения ("a55" -> "A/55") и
// меняем только первый сегмент location, город/штат после "•" сохраняем.
// null — ввод не похож на номер линии; "" — линию убрали.
function normalizeLine(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === "") return "";
  const m = trimmed.match(LINE_PATTERN);
  if (!m) return null;
  const letter = m[1].toUpperCase();
  return letter ? `${letter}/${Number(m[2])}` : String(Number(m[2]));
}

function withLine(location: string | null, line: string): string | null {
  const segments = (location ?? "").split("•").map((s) => s.trim()).filter(Boolean);
  const rest = parseLine(location) ? segments.slice(1) : segments;
  const next = [line, ...rest].filter(Boolean).join(" • ");
  return next || null;
}

function LineCell({ location, disabled, title, onSave }: { location: string | null; disabled: boolean; title: string; onSave: (location: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const current = parseLine(location)?.label ?? "";
  const invalid = normalizeLine(draft) === null;

  function commit() {
    const line = normalizeLine(draft);
    setEditing(false);
    if (line === null || line === current) return;
    onSave(withLine(location, line));
  }

  if (editing) {
    return (
      <input
        className="input input-cell mono"
        style={{ width: 80, borderColor: invalid ? "var(--danger-text)" : undefined }}
        placeholder="A/55"
        autoFocus
        value={draft}
        aria-invalid={invalid}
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
      className="mmr-edit mono"
      disabled={disabled}
      title={title}
      onClick={() => {
        setDraft(current);
        setEditing(true);
      }}
    >
      {current || "—"}
    </button>
  );
}

// Колонка "Price": текущая цена на Facebook (последняя, прочитанная расширением
// при синхронизации), а пока её нет — целевая цена из анализа (aiTargetPrice),
// а если и анализа нет — прежняя цена машины. Само поле car.price не трогаем:
// его использует страница расходов как цену покупки.
function displayPrice(car: CarWithParsed, fbPrices: Record<string, number>): number {
  return fbPrices[car.id] ?? car.aiTargetPrice ?? toNumber(car.price);
}

// Мин./макс. ставка из ИИ-анализа (aiMinBid/aiMaxBid); пока анализа нет — NaN,
// такие строки при сортировке уходят в конец, в ячейке показывается "—".
function bidValue(value: number | null | undefined): number {
  return value === null || value === undefined ? NaN : value;
}

function formatMoney(value: number): string {
  return Number.isNaN(value) ? "—" : `$${Math.round(value).toLocaleString()}`;
}

const STATUS_VALUES = ["new", "listed", "sold"] as const;

type AnalysisSettings = { bidMarkupOverMmr: number; targetMarkupOverCost: number };

export default function CarTable({
  cars: initialCars,
  inquiryCounts = {},
  fbPrices = {},
  isAdmin = false,
  analysisSettings: initialAnalysisSettings,
}: {
  cars: CarWithParsed[];
  inquiryCounts?: Record<string, number>;
  fbPrices?: Record<string, number>;
  isAdmin?: boolean;
  analysisSettings: AnalysisSettings;
}) {
  const t = useTranslations("carTable");
  const tStatus = useTranslations("statuses");
  const tAnalysis = useTranslations("analysis");
  const tAutoCheck = useTranslations("autocheck");
  const tRisk = useTranslations("riskLevels");
  const [cars, setCars] = useState(initialCars);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [fbModalCarId, setFbModalCarId] = useState<string | null>(null);
  const [autoCheckCarId, setAutoCheckCarId] = useState<string | null>(null);
  const [demandCarId, setDemandCarId] = useState<string | null>(null);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [analysisDetailsCarId, setAnalysisDetailsCarId] = useState<string | null>(null);
  const [analysisSettings, setAnalysisSettings] = useState(initialAnalysisSettings);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("createdAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const router = useRouter();

  const STATUS_TABS = [
    { value: "all", label: t("statusTabAll") },
    ...STATUS_VALUES.map((v) => ({ value: v, label: tStatus(v) })),
  ];

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: cars.length };
    for (const car of cars) counts[car.status] = (counts[car.status] ?? 0) + 1;
    return counts;
  }, [cars]);

  const makes = useMemo(
    () => Array.from(new Set(cars.map((c) => c.make).filter(Boolean))) as string[],
    [cars]
  );
  const [makeFilter, setMakeFilter] = useState<string>("all");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = cars.filter((car) => {
      if (statusFilter !== "all" && car.status !== statusFilter) return false;
      if (makeFilter !== "all" && car.make !== makeFilter) return false;
      if (!q) return true;
      const haystack = [car.title, car.vin, car.make, car.model, car.trim, car.location]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    list = [...list].sort((a, b) => {
      const numericKeys: SortKey[] = ["mileage", "price", "mmr", "minBid", "maxBid", "profit"];
      if (numericKeys.includes(sortKey)) {
        const value = (car: CarWithParsed) =>
          sortKey === "price"
            ? displayPrice(car, fbPrices)
            : sortKey === "minBid"
              ? bidValue(car.aiMinBid)
              : sortKey === "maxBid"
                ? bidValue(car.aiMaxBid)
                : sortKey === "profit"
                  ? bidValue(car.aiExpectedProfit)
                  : toNumber(car[sortKey as "mileage" | "mmr"]);
        const av = value(a);
        const bv = value(b);
        // Пустые значения всегда уходят в конец списка, независимо от направления сортировки.
        if (Number.isNaN(av) && Number.isNaN(bv)) return 0;
        if (Number.isNaN(av)) return 1;
        if (Number.isNaN(bv)) return -1;
        return sortDir === "asc" ? av - bv : bv - av;
      }

      if (sortKey === "line") {
        const al = parseLine(a.location);
        const bl = parseLine(b.location);
        // Пустые (нет номера линии) — всегда в конец, независимо от направления сортировки.
        if (!al && !bl) return 0;
        if (!al) return 1;
        if (!bl) return -1;
        // Сортируем по числу после слеша; буква ряда — только при равных номерах.
        const cmp = al.num - bl.num || al.letter.localeCompare(bl.letter);
        return sortDir === "asc" ? cmp : -cmp;
      }

      if (sortKey === "demand") {
        const cmp = (inquiryCounts[a.id] ?? 0) - (inquiryCounts[b.id] ?? 0);
        return sortDir === "asc" ? cmp : -cmp;
      }

      if (sortKey === "make") {
        const cmp = (a.make || "").localeCompare(b.make || "");
        return sortDir === "asc" ? cmp : -cmp;
      }

      // createdAt (по умолчанию)
      const cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortDir === "asc" ? cmp : -cmp;
    });

    return list;
  }, [cars, search, statusFilter, makeFilter, sortKey, sortDir, inquiryCounts, fbPrices]);

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const allFilteredSelected = filtered.length > 0 && filtered.every((c) => selected.has(c.id));

  function toggleSelectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filtered.forEach((c) => next.delete(c.id));
      } else {
        filtered.forEach((c) => next.add(c.id));
      }
      return next;
    });
  }

  function openAnalysis() {
    if (selected.size < 1) return;
    setAnalysisOpen(true);
  }

  async function removeAnalysis(id: string) {
    const resp = await fetch(`/api/cars/${id}/analysis`, { method: "DELETE" });
    if (!resp.ok) return;
    setCars((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              aiTitleStatus: null, aiOpenComplaints: null, aiOwnersCount: null,
              aiMinBid: null, aiMaxBid: null, aiPurchaseFee: null, aiTargetPrice: null,
              aiSaleFee: null, aiNetProceeds: null, aiExpectedProfit: null,
              aiRiskLevel: null, aiComment: null,
            }
          : c
      )
    );
    setAnalysisDetailsCarId(null);
  }
  async function deleteCar(id: string) {
    if (!confirm(t("deleteConfirmOne"))) return;
    await fetch(`/api/cars/${id}`, { method: "DELETE" });
    setCars((prev) => prev.filter((c) => c.id !== id));
    router.refresh();
  }

  async function updateStatus(id: string, status: string) {
    setStatusUpdatingId(id);
    try {
      await fetch(`/api/cars/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      setCars((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)));
    } finally {
      setStatusUpdatingId(null);
    }
  }

  async function updateField(id: string, patch: { mmr: string | null } | { location: string | null } | { notes: string | null }) {
    setStatusUpdatingId(id);
    try {
      const resp = await fetch(`/api/cars/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (resp.ok) setCars((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    } finally {
      setStatusUpdatingId(null);
    }
  }

  async function deleteSelected() {
    if (selected.size === 0) return;
    if (!confirm(t("deleteConfirmMany", { count: selected.size }))) return;
    await Promise.all(Array.from(selected).map((id) => fetch(`/api/cars/${id}`, { method: "DELETE" })));
    const deletedIds = selected;
    setCars((prev) => prev.filter((c) => !deletedIds.has(c.id)));
    setSelected(new Set());
    router.refresh();
  }

  function sortLabel(key: SortKey): string {
    switch (key) {
      case "createdAt": return t("sortCreatedAt");
      case "make": return t("headers.car");
      case "line": return t("headers.line");
      case "mileage": return t("headers.mileage");
      case "mmr": return t("headers.mmr");
      case "minBid": return tAnalysis("headers.minBid");
      case "maxBid": return tAnalysis("headers.maxBid");
      case "profit": return tAnalysis("headers.expectedProfit");
      case "price": return t("headers.price");
      case "demand": return t("headers.demand");
    }
  }

  if (!cars.length) {
    return (
      <EmptyCarsState />
    );
  }

  return (
    <div>
      <div className="tabs">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value}
            className={"tab-btn" + (statusFilter === tab.value ? " active" : "")}
            onClick={() => setStatusFilter(tab.value)}
          >
            {t("tabWithCount", { label: tab.label, count: statusCounts[tab.value] ?? 0 })}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap", alignItems: "center" }}>
        <input
          className="input"
          style={{ maxWidth: 240 }}
          placeholder={t("searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" style={{ maxWidth: 160 }} value={makeFilter} onChange={(e) => setMakeFilter(e.target.value)}>
          <option value="all">{t("makeFilterAll")}</option>
          {makes.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>

        <select className="select" style={{ maxWidth: 200 }} value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} aria-label={t("sortBy")}>
          {SORT_KEYS.map((key) => (
            <option key={key} value={key}>{sortLabel(key)}</option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-outline btn-sm btn-icon"
          onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
          title={sortDir === "asc" ? t("sortAsc") : t("sortDesc")}
          aria-label={sortDir === "asc" ? t("sortAsc") : t("sortDesc")}
        >
          {sortDir === "asc" ? <ArrowUpNarrowWide size={14} /> : <ArrowDownWideNarrow size={14} />}
        </button>

        <div style={{ flex: 1 }} />

        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--text-muted)", cursor: "pointer" }}>
          <input type="checkbox" checked={allFilteredSelected} onChange={toggleSelectAll} />
          {t("selectAll")}
        </label>
        <button
          className="btn btn-primary btn-sm"
          onClick={openAnalysis}
          disabled={selected.size < 1}
        >
          <Sparkles size={14} style={{ marginRight: 4, verticalAlign: -2 }} />
          {t("analysisButton", { count: selected.size })}
        </button>
        {selected.size > 0 && (
          <button className="btn btn-outline btn-sm" onClick={deleteSelected} style={{ color: "var(--danger-text)" }}>
            {t("deleteSelected", { count: selected.size })}
          </button>
        )}
        {selected.size > 0 && (
          <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>
            {t("resetSelection")}
          </button>
        )}
      </div>

      <div className="car-cards">
        {filtered.map((car) => {
          const price = displayPrice(car, fbPrices);
          return (
            <div key={car.id} className={"car-card" + (selected.has(car.id) ? " is-selected" : "")}>
              <div className="car-card-main">
                <div className="car-card-head">
                  <input type="checkbox" checked={selected.has(car.id)} onChange={() => toggleSelect(car.id)} aria-label={t("selectCar")} />
                  <CarThumb carId={car.id} className="thumb car-card-thumb" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <Link href={`/cars/${car.id}`} className="link car-card-title">
                      {car.year} {car.make} {car.model}
                    </Link>
                    {car.trim && <div style={{ color: "var(--text-muted)", fontSize: 12.5 }}>{car.trim}</div>}
                    <div className="car-card-meta">
                      {car.vin && <VinCopy vin={car.vin} copyLabel={t("copyVin")} copiedLabel={t("vinCopied")} />}
                      <span title={t("headers.line")} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        {t("headers.line")}
                        <LineCell location={car.location} disabled={statusUpdatingId === car.id} title={t("headers.lineEdit")} onSave={(v) => updateField(car.id, { location: v })} />
                      </span>
                      <span>{car.mileage ? `${Number(car.mileage).toLocaleString()} mi` : "—"}</span>
                    </div>
                  </div>
                  <div className="car-card-actions">
                    <select
                      className={
                        "select select-sm badge-select " +
                        (car.status === "listed" ? "badge-success" : car.status === "sold" ? "badge-danger" : "badge-neutral")
                      }
                      value={car.status}
                      disabled={statusUpdatingId === car.id}
                      onChange={(e) => updateStatus(car.id, e.target.value)}
                      aria-label={t("headers.status")}
                    >
                      {STATUS_VALUES.map((v) => (
                        <option key={v} value={v}>
                          {tStatus(v)}
                        </option>
                      ))}
                    </select>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button
                        className="btn btn-accent btn-sm btn-icon"
                        onClick={() => setFbModalCarId(car.id)}
                        title={tAnalysis("publishToFacebook")}
                        aria-label={tAnalysis("publishToFacebook")}
                      >
                        <Share2 size={14} />
                      </button>
                      <button
                        className="btn btn-outline btn-sm btn-icon"
                        onClick={() => searchOnFacebookMarketplace(car)}
                        title={tAnalysis("marketSearch")}
                        aria-label={tAnalysis("marketSearch")}
                      >
                        <Search size={14} />
                      </button>
                      <button
                        className="btn btn-outline btn-sm btn-icon"
                        style={{ color: "var(--danger-text)" }}
                        onClick={() => deleteCar(car.id)}
                        title={t("deleteRow")}
                        aria-label={t("deleteRow")}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="car-card-stats">
                  <div className="car-stat">
                    <div className="car-stat-label">{t("headers.mmr")}</div>
                    <MmrCell value={car.mmr} disabled={statusUpdatingId === car.id} title={t("headers.mmrEdit")} onSave={(v) => updateField(car.id, { mmr: v })} />
                  </div>
                  <div className="car-stat is-highlight">
                    <div className="car-stat-label">{tAnalysis("headers.minBid")}</div>
                    <div className="car-stat-value">{formatMoney(bidValue(car.aiMinBid))}</div>
                  </div>
                  <div className="car-stat is-highlight">
                    <div className="car-stat-label">{tAnalysis("headers.maxBid")}</div>
                    <div className="car-stat-value">{formatMoney(bidValue(car.aiMaxBid))}</div>
                  </div>
                  <div className="car-stat">
                    <div className="car-stat-label">{tAnalysis("headers.expectedProfit")}</div>
                    <div
                      className="car-stat-value"
                      style={{ color: car.aiExpectedProfit === null ? undefined : car.aiExpectedProfit >= 0 ? "var(--success-text)" : "var(--danger-text)" }}
                    >
                      {formatMoney(bidValue(car.aiExpectedProfit))}
                    </div>
                  </div>
                  <div className="car-stat">
                    <div className="car-stat-label">{tAnalysis("headers.risk")}</div>
                    <div className="car-stat-value">
                      {car.aiRiskLevel ? (
                        <button
                          className={"badge " + (car.aiRiskLevel === "low" ? "badge-success" : car.aiRiskLevel === "high" ? "badge-danger" : "badge-neutral")}
                          style={{ border: "none", cursor: "pointer", fontFamily: "inherit", textDecoration: "underline" }}
                          title={t("headers.riskHint")}
                          onClick={() => setAnalysisDetailsCarId(car.id)}
                        >
                          {tRisk(car.aiRiskLevel as "low" | "medium" | "high")}
                        </button>
                      ) : "—"}
                    </div>
                  </div>
                  <div className="car-stat">
                    <div className="car-stat-label">{t("headers.price")}</div>
                    <div className="car-stat-value">{formatMoney(price)}</div>
                  </div>
                  <div className="car-stat">
                    <div className="car-stat-label" title={t("headers.demandHint")}>{t("headers.demand")}</div>
                    <div className="car-stat-value">
                      {car.status === "listed" || inquiryCounts[car.id] ? (
                        <button
                          className={"badge " + (inquiryCounts[car.id] ? "badge-success" : "badge-neutral")}
                          style={{ border: "none", cursor: "pointer", fontFamily: "inherit", textDecoration: "underline" }}
                          title={t("headers.demandHint")}
                          onClick={() => setDemandCarId(car.id)}
                        >
                          {inquiryCounts[car.id] ?? 0}
                        </button>
                      ) : "—"}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="car-stat-label" style={{ marginBottom: 4 }}>{t("headers.autocheck")}</div>
                  {car.aiComment ? (
                    // После анализа вместо бейджа — факты ИИ из отчёта (аварии,
                    // пробег, владельцы, отзывы), строки в aiComment разделены " • ".
                    // Клик по-прежнему открывает детали AutoCheck, если они есть.
                    <button
                      type="button"
                      className="ai-facts"
                      disabled={!car.hasAutoCheck}
                      title={car.hasAutoCheck ? tAutoCheck("modalTitle") : undefined}
                      onClick={() => setAutoCheckCarId(car.id)}
                    >
                      {car.aiComment.split(" • ").map((fact, i) => (
                        <div key={i}>• {fact.trim()}</div>
                      ))}
                    </button>
                  ) : car.hasAutoCheck ? (
                    <button
                      className={"badge " + (isAutoCheckRisky(car) ? "badge-danger" : "badge-success")}
                      style={{ border: "none", cursor: "pointer", fontFamily: "inherit" }}
                      onClick={() => setAutoCheckCarId(car.id)}
                    >
                      {isAutoCheckRisky(car)
                        ? tAutoCheck("badgeRisk")
                        : hasCleanTitle(car)
                          ? tAutoCheck("badgeCleanTitle")
                          : tAutoCheck("badgeYes")}
                    </button>
                  ) : (
                    <span className="badge badge-neutral">{tAutoCheck("badgeNo")}</span>
                  )}
                </div>
              </div>

              <div className="car-card-notes">
                <div className="car-stat-label" style={{ marginBottom: 4 }}>{t("headers.notes")}</div>
                <NotesCell key={car.id} value={car.notes} placeholder={t("notesPlaceholder")} onSave={(v) => updateField(car.id, { notes: v })} />
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <p style={{ color: "var(--text-muted)", fontSize: 14, padding: 16, textAlign: "center" }}>
            {t("noResults")}
          </p>
        )}
      </div>

      {fbModalCarId && (
        <PublishToFacebookModal carId={fbModalCarId} isAdmin={isAdmin} onClose={() => setFbModalCarId(null)} />
      )}

      {autoCheckCarId && (() => {
        const car = cars.find((c) => c.id === autoCheckCarId);
        return car ? <AutoCheckDetailsModal car={car} onClose={() => setAutoCheckCarId(null)} /> : null;
      })()}

      {analysisOpen && (
        <AnalysisModal
          cars={cars.filter((c) => selected.has(c.id))}
          initialBidMarkupOverMmr={analysisSettings.bidMarkupOverMmr}
          initialTargetMarkupOverCost={analysisSettings.targetMarkupOverCost}
          onReportUploaded={(id) => setCars((prev) => prev.map((c) => (c.id === id ? { ...c, hasReport: true } : c)))}
          onAnalyzed={(results, settings) => {
            const byId = new Map(results.map((r) => [r.id, r]));
            setCars((prev) => prev.map((c) => {
              const r = byId.get(c.id);
              return r ? applyAnalysisResult(c, r) : c;
            }));
            setAnalysisSettings(settings);
            setAnalysisOpen(false);
          }}
          onClose={() => setAnalysisOpen(false)}
        />
      )}

      {analysisDetailsCarId && (() => {
        const car = cars.find((c) => c.id === analysisDetailsCarId);
        return car ? (
          <AnalysisDetailsModal car={car} onRemove={() => removeAnalysis(car.id)} onClose={() => setAnalysisDetailsCarId(null)} />
        ) : null;
      })()}

      {demandCarId && (() => {
        const car = cars.find((c) => c.id === demandCarId);
        return car ? (
          <FbDemandModal carId={car.id} title={`${car.year ?? ""} ${car.make ?? ""} ${car.model ?? ""}`.trim()} onClose={() => setDemandCarId(null)} />
        ) : null;
      })()}
    </div>
  );
}
