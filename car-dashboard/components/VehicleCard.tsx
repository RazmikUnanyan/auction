"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Check, ChevronDown, Copy, ExternalLink, MapPin, MoreVertical, Search, Share2, Trash2 } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import { normalizeLine, parseLine, placeFromLocation, toNumber, withLine } from "@/lib/car-line";
import { AUCTION_NAMES, auctionSource } from "@/lib/auction-source";
import { buildAutoCheckStrip, type AutoCheckItem } from "@/lib/autocheck-strip";
import { hasCleanTitle } from "@/lib/autocheck";
import CarThumb from "@/components/ui/CarThumb";

// Карточка одной машины на дашборде (см. CarTable). Слева — шапка (фото,
// название, линия, VIN, пробег, статус, действия), три группы цифр
// (Оценка / Диапазон ставки / Прогноз) и полоса AutoCheck; справа — заметки.

export const STATUS_VALUES = ["new", "listed", "sold"] as const;

function formatMoney(value: number | null | undefined): string | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return `$${Math.round(value).toLocaleString()}`;
}

function Empty() {
  return <span className="vc-empty">—</span>;
}

// Последние 6 знаков VIN — их сверяют на аукционе; копируется VIN целиком.
function VinChip({ vin }: { vin: string }) {
  const t = useTranslations("vehicleCard");
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(vin);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // буфер обмена недоступен (не https и т.п.) — просто ничего не делаем
    }
  }

  return (
    <button type="button" className="vc-chip vc-vin" onClick={copy} title={t("copyVin", { vin })}>
      <span className="mono">{vin.slice(-6)}</span>
      {copied ? <span className="vc-copied">{t("copied")}</span> : <Copy size={13} className="vc-vin-icon" />}
    </button>
  );
}

// Номер линии — клик переключает в поле ввода; Enter/уход фокуса — сохранить, Esc — отмена.
function LineBadge({ location, disabled, onSave }: { location: string | null; disabled: boolean; onSave: (location: string | null) => void }) {
  const t = useTranslations("vehicleCard");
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

  return (
    <span className="vc-line">
      <span className="vc-line-label">{t("line")}</span>
      {editing ? (
        <input
          className="vc-line-input mono"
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
      ) : (
        <button
          type="button"
          className="vc-line-value"
          disabled={disabled}
          title={t("lineEdit")}
          onClick={() => {
            setDraft(current);
            setEditing(true);
          }}
        >
          {current || "—"}
        </button>
      )}
    </span>
  );
}

// MMR правится прямо в карточке: клик — поле ввода, пустое значение — очистить.
function MmrValue({ value, disabled, onSave }: { value: string | null; disabled: boolean; onSave: (value: string | null) => void }) {
  const t = useTranslations("vehicleCard");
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
        className="vc-mmr-input"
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
      className="vc-link-value"
      disabled={disabled}
      title={t("mmrEdit")}
      onClick={() => {
        setDraft(Number.isNaN(current) ? "" : String(Math.round(current)));
        setEditing(true);
      }}
    >
      {formatMoney(current) ?? "—"}
    </button>
  );
}

// Откуда машина: аукцион (по ссылке на лот) и место продажи. Ссылка ведёт на
// страницу лота на аукционе.
function SourceChip({ sourceUrl, location }: { sourceUrl: string | null; location: string | null }) {
  const t = useTranslations("vehicleCard");
  const source = auctionSource(sourceUrl);
  const place = placeFromLocation(location);
  if (!source && !place) return null;
  const label = [source ? AUCTION_NAMES[source] : null, place].filter(Boolean).join(" · ");
  // Ссылкой делаем только обычный http(s)-адрес лота.
  const href = sourceUrl && /^https?:\/\//i.test(sourceUrl) ? sourceUrl : null;
  const content = (
    <>
      <MapPin size={13} className="vc-source-icon" />
      <span className="vc-source-text">{label}</span>
      {href && <ExternalLink size={12} className="vc-source-icon" />}
    </>
  );
  return href ? (
    <a className="vc-chip vc-source" href={href} target="_blank" rel="noreferrer" title={t("openLot", { label })}>
      {content}
    </a>
  ) : (
    <span className="vc-chip vc-source" title={label}>{content}</span>
  );
}

function Metric({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="vc-metric">
      <div className="vc-metric-label">{label}</div>
      <div className="vc-metric-value">{children}</div>
    </div>
  );
}

function OverflowMenu({ onDelete }: { onDelete: () => void }) {
  const t = useTranslations("vehicleCard");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="vc-menu-wrap" ref={ref}>
      <button
        type="button"
        className="vc-icon-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("moreActions")}
        title={t("moreActions")}
        onClick={() => setOpen((v) => !v)}
      >
        <MoreVertical size={16} />
      </button>
      {open && (
        <div className="vc-menu" role="menu">
          <button
            type="button"
            role="menuitem"
            className="vc-menu-item vc-menu-item--danger"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
          >
            <Trash2 size={14} /> {t("deleteVehicle")}
          </button>
        </div>
      )}
    </div>
  );
}

const DOT_CLASS: Record<AutoCheckItem["severity"], string> = { high: "vc-dot--high", medium: "vc-dot--medium", info: "vc-dot--info" };
const MAX_CHIPS = 4;

function AutoCheckStripView({ car, onOpenReport }: { car: CarWithParsed; onOpenReport: () => void }) {
  const t = useTranslations("vehicleCard");
  const [open, setOpen] = useState(false);
  const strip = buildAutoCheckStrip(car, hasCleanTitle(car));
  const expandable = strip.items.length > 0 || car.hasAutoCheck;
  const chips = strip.tone === "issues" ? strip.items : [];
  const shown = chips.slice(0, MAX_CHIPS);

  const summary =
    strip.tone === "issues" ? (
      <>
        {shown.map((item, i) => (
          <span key={i} className="vc-flag">
            <span className={"vc-dot " + DOT_CLASS[item.severity]} />
            {item.summary}
          </span>
        ))}
        {chips.length > MAX_CHIPS && <span className="vc-flag">+{chips.length - MAX_CHIPS}</span>}
      </>
    ) : strip.tone === "clean" ? (
      <span className="vc-clean-text">
        <Check size={14} /> {strip.cleanTitle ? t("cleanTitle") : t("noIssues")}
      </span>
    ) : (
      <span className="vc-none-text">{t("noReport")}</span>
    );

  return (
    <div className={"vc-ac vc-ac--" + strip.tone}>
      <button
        type="button"
        className="vc-ac-head"
        disabled={!expandable}
        aria-expanded={expandable ? open : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="vc-ac-label">{t("autocheck")}</span>
        {summary}
        {expandable && (
          <span className="vc-ac-toggle">
            {open ? t("hideReport") : t("fullReport")}
            <ChevronDown size={14} className={"vc-chevron" + (open ? " is-open" : "")} />
          </span>
        )}
      </button>
      {open && expandable && (
        <div className="vc-ac-body">
          {strip.items.map((item, i) => (
            <div key={i} className="vc-ac-row">
              <div className="vc-ac-row-label">
                <span className={"vc-dot vc-dot--lg " + DOT_CLASS[item.severity]} />
                {item.label ?? t(`categories.${item.category}`)}
              </div>
              <div className="vc-ac-row-text">{item.text}</div>
            </div>
          ))}
          {car.hasAutoCheck && (
            <div className="vc-ac-row vc-ac-row--action">
              <button type="button" className="vc-text-link" onClick={onOpenReport}>
                {t("openReport")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Автосохранение заметок: через ~800 мс после последнего ввода и сразу при уходе фокуса.
const NOTES_SAVE_DELAY = 800;

function NotesField({ value, onSave }: { value: string | null; onSave: (value: string | null) => void }) {
  const t = useTranslations("vehicleCard");
  const [draft, setDraft] = useState(value ?? "");
  const saved = useRef((value ?? "").trim());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function flush(text: string) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = text.trim();
    if (next === saved.current) return;
    saved.current = next;
    onSave(next || null);
  }

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <>
      <div className="vc-notes-head">
        <span className="vc-group-label vc-group-label--muted">{t("notes")}</span>
        {draft.length > 0 && <span className="vc-notes-count">{t("chars", { count: draft.length })}</span>}
      </div>
      <textarea
        className="vc-notes"
        value={draft}
        placeholder={t("notesPlaceholder")}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => flush(text), NOTES_SAVE_DELAY);
        }}
        onBlur={(e) => flush(e.target.value)}
      />
    </>
  );
}

const RISK_CLASS: Record<string, string> = { low: "vc-pill--green", medium: "vc-pill--amber", high: "vc-pill--red" };

export default function VehicleCard({
  car,
  price,
  demand,
  selected,
  busy,
  onToggleSelect,
  onStatusChange,
  onFieldSave,
  onNotesSave,
  onPublish,
  onDelete,
  onOpenRisk,
  onOpenDemand,
  onOpenAutoCheck,
  onSearchSimilar,
}: {
  car: CarWithParsed;
  price: number;
  demand: number | null; // null — у машины нет объявления и диалогов, спрос не показываем
  selected: boolean;
  busy: boolean;
  onToggleSelect: () => void;
  onStatusChange: (status: string) => void;
  onFieldSave: (patch: { mmr: string | null } | { location: string | null }) => void;
  onNotesSave: (notes: string | null) => void;
  onPublish: () => void;
  onDelete: () => void;
  onOpenRisk: () => void;
  onOpenDemand: () => void;
  onOpenAutoCheck: () => void;
  onSearchSimilar: () => void;
}) {
  const t = useTranslations("vehicleCard");
  const tStatus = useTranslations("statuses");
  const tRisk = useTranslations("riskLevels");
  const tAnalysis = useTranslations("analysis");
  const profit = car.aiExpectedProfit;

  return (
    <div className={"vc" + (selected ? " is-selected" : "")}>
      <div className="vc-main">
        <div className="vc-head">
          <input type="checkbox" className="vc-check" checked={selected} onChange={onToggleSelect} aria-label={t("select")} />
          <CarThumb carId={car.id} className="vc-photo" />

          <div className="vc-identity">
            <div className="vc-title-row">
              <Link href={`/cars/${car.id}`} className="vc-title">
                {car.year} {car.make} {car.model}
              </Link>
              {car.trim && <span className="vc-trim">{car.trim}</span>}
            </div>
            <div className="vc-meta">
              <LineBadge location={car.location} disabled={busy} onSave={(location) => onFieldSave({ location })} />
              {car.vin && <VinChip vin={car.vin} />}
              {car.mileage && <span className="vc-chip vc-mileage">{Number(car.mileage).toLocaleString()} mi</span>}
              <SourceChip sourceUrl={car.sourceUrl} location={car.location} />
            </div>
          </div>

          <div className="vc-side">
            <div className="vc-side-row">
              <div className="vc-status-wrap">
                <select
                  className={"vc-status vc-status--" + car.status}
                  value={car.status}
                  disabled={busy}
                  onChange={(e) => onStatusChange(e.target.value)}
                  aria-label={t("status")}
                >
                  {STATUS_VALUES.map((v) => (
                    <option key={v} value={v}>
                      {tStatus(v)}
                    </option>
                  ))}
                </select>
                <ChevronDown size={12} className="vc-status-chevron" />
              </div>
              <OverflowMenu onDelete={onDelete} />
            </div>
            <div className="vc-side-row vc-side-row--wrap">
              <button type="button" className="vc-btn vc-btn--secondary" onClick={onSearchSimilar} title={tAnalysis("marketSearch")}>
                <Search size={14} /> {t("seeSimilar")}
              </button>
              <button type="button" className="vc-btn vc-btn--primary" onClick={onPublish}>
                <Share2 size={14} /> {tAnalysis("publishToFacebook")}
              </button>
            </div>
          </div>
        </div>

        <div className="vc-groups">
          <div className="vc-group vc-group--valuation">
            <div className="vc-group-label vc-group-label--muted">{t("valuation")}</div>
            <div className="vc-metrics">
              <Metric label={t("price")}>
                {formatMoney(price) ? <span className="vc-strong">{formatMoney(price)}</span> : <Empty />}
              </Metric>
              <Metric label={t("mmr")}>
                <MmrValue value={car.mmr} disabled={busy} onSave={(mmr) => onFieldSave({ mmr })} />
              </Metric>
            </div>
          </div>

          <div className="vc-group vc-group--bid">
            <div className="vc-group-label vc-group-label--purple">{t("bidRange")}</div>
            <div className="vc-metrics">
              <Metric label={t("minBid")}>{formatMoney(car.aiMinBid) ? <span className="vc-semi">{formatMoney(car.aiMinBid)}</span> : <Empty />}</Metric>
              <Metric label={t("maxBid")}>{formatMoney(car.aiMaxBid) ? <span className="vc-semi">{formatMoney(car.aiMaxBid)}</span> : <Empty />}</Metric>
            </div>
          </div>

          <div className="vc-group vc-group--outlook">
            <div className="vc-group-label vc-group-label--muted">{t("outlook")}</div>
            <div className="vc-metrics">
              <Metric label={t("expectedProfit")}>
                {formatMoney(profit) ? (
                  <span className={"vc-strong " + ((profit ?? 0) >= 0 ? "vc-positive" : "vc-negative")}>{formatMoney(profit)}</span>
                ) : (
                  <Empty />
                )}
              </Metric>
              <Metric label={t("risk")}>
                {car.aiRiskLevel ? (
                  <button type="button" className={"vc-pill " + (RISK_CLASS[car.aiRiskLevel] ?? "vc-pill--amber")} onClick={onOpenRisk} title={t("riskHint")}>
                    {tRisk(car.aiRiskLevel as "low" | "medium" | "high")}
                  </button>
                ) : (
                  <Empty />
                )}
              </Metric>
              <Metric label={t("demand")}>
                {demand !== null ? (
                  <button type="button" className={"vc-pill vc-pill--link " + (demand > 0 ? "vc-pill--green" : "vc-pill--gray")} onClick={onOpenDemand} title={t("demandHint")}>
                    {demand}
                  </button>
                ) : (
                  <Empty />
                )}
              </Metric>
            </div>
          </div>
        </div>

        <AutoCheckStripView car={car} onOpenReport={onOpenAutoCheck} />
      </div>

      <div className="vc-notes-col">
        <NotesField value={car.notes} onSave={onNotesSave} />
      </div>
    </div>
  );
}
