"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ArrowUpRight, Check, ChevronDown, Copy, MoreHorizontal, Search, Share2, Trash2 } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import { normalizeLine, parseLine, placeFromLocation, toNumber, withLine } from "@/lib/car-line";
import { AUCTION_NAMES, auctionSource } from "@/lib/auction-source";
import { buildAutoCheckTiles } from "@/lib/autocheck-strip";
import CarThumb from "@/components/ui/CarThumb";
import PriceLadder from "@/components/PriceLadder";

// Карточка лота на дашборде (см. CarTable), вариант "Bid ladder": главное —
// сколько ставить, поэтому макс. ставка — самое крупное число, а под ней
// шкала, где MMR, окно ставки и цена показаны в одном масштабе.
// Шапка — фото, название, Lane/Run, VIN, пробег, откуда машина и действия;
// тело — цифры, шкала, плитки AutoCheck; справа — заметки.

export const STATUS_VALUES = ["new", "listed", "sold"] as const;

function formatMoney(value: number | null | undefined): string | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return `$${Math.round(value).toLocaleString()}`;
}

function Empty() {
  return <span className="vc-empty">—</span>;
}

// Последние 6 знаков VIN — их сверяют на аукционе; копируется VIN целиком.
function LotNumber({ vin }: { vin: string }) {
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
    <span className="vc-lot">
      <span className="vc-lot-number">#{vin.slice(-6)}</span>
      <button
        type="button"
        className={"vc-copy" + (copied ? " is-copied" : "")}
        onClick={copy}
        title={copied ? t("copied") : t("copyVin", { vin })}
        aria-label={copied ? t("copied") : t("copyVin", { vin })}
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </button>
    </span>
  );
}

// Lane/Run — клик переключает в поле ввода; Enter/уход фокуса — сохранить, Esc — отмена.
function LaneChip({ location, disabled, onSave }: { location: string | null; disabled: boolean; onSave: (location: string | null) => void }) {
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
    <span className="vc-lane">
      <span className="vc-lane-label">{t("line")}</span>
      {editing ? (
        <input
          className="vc-lane-input"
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
          className="vc-lane-value"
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
      className="vc-mmr-value"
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

// Откуда машина: аукцион (по ссылке на лот) и место продажи — ссылкой на лот.
function SourceLink({ sourceUrl, location }: { sourceUrl: string | null; location: string | null }) {
  const t = useTranslations("vehicleCard");
  const source = auctionSource(sourceUrl);
  const place = placeFromLocation(location);
  if (!source && !place) return null;
  const label = [source ? AUCTION_NAMES[source] : null, place].filter(Boolean).join(" · ");
  // Ссылкой делаем только обычный http(s)-адрес лота.
  const href = sourceUrl && /^https?:\/\//i.test(sourceUrl) ? sourceUrl : null;
  return href ? (
    <a className="vc-source" href={href} target="_blank" rel="noreferrer" title={t("openLot", { label })}>
      <span className="vc-source-text">{label}</span>
      <ArrowUpRight size={13} className="vc-source-icon" />
    </a>
  ) : (
    <span className="vc-source" title={label}>
      <span className="vc-source-text">{label}</span>
    </span>
  );
}

function Stat({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={"vc-stat" + (className ? " " + className : "")}>
      <div className="vc-stat-label">{label}</div>
      <div className="vc-stat-value">{children}</div>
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
        className="vc-more"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("moreActions")}
        title={t("moreActions")}
        onClick={() => setOpen((v) => !v)}
      >
        <MoreHorizontal size={18} />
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

// Плитки AutoCheck: проблемные (красные) — первыми, подробности — в отчёте.
function AutoCheckTiles({ car, onOpenReport }: { car: CarWithParsed; onOpenReport: () => void }) {
  const t = useTranslations("vehicleCard");
  const { tiles, hasData } = buildAutoCheckTiles(car);

  return (
    <div className="vc-ac">
      <div className="vc-ac-head">
        <span className="vc-section-label">{t("autocheck")}</span>
        {car.hasAutoCheck && (
          <button type="button" className="vc-ac-link" onClick={onOpenReport}>
            {t("openReport")} <ArrowUpRight size={13} />
          </button>
        )}
      </div>
      {hasData ? (
        <div className="vc-ac-tiles">
          {tiles.map((tile) => (
            <div key={tile.key} className={"vc-tile" + (tile.problem ? " is-problem" : "")} title={tile.value ?? undefined}>
              <div className="vc-tile-label">
                {tile.problem && <span className="vc-tile-dot" />}
                {t(`categories.${tile.key}`)}
              </div>
              <div className="vc-tile-value">{tile.value ?? <Empty />}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="vc-ac-empty">{t("noReport")}</div>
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
      <span className="vc-section-label">{t("notes")}</span>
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

const RISK_CLASS: Record<string, string> = { low: "vc-risk--low", medium: "vc-risk--medium", high: "vc-risk--high" };

function finiteOrNull(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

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
  const mmrNumber = finiteOrNull(car.mmr ? toNumber(car.mmr) : null);
  const priceNumber = finiteOrNull(price);
  const mmrValue = <MmrValue value={car.mmr} disabled={busy} onSave={(mmr) => onFieldSave({ mmr })} />;
  // Шкала видна только при цене и макс. ставке — иначе MMR и цена остаются в ряду цифр.
  const ladderShown = priceNumber !== null && finiteOrNull(car.aiMaxBid) !== null;

  return (
    <div className={"vc" + (selected ? " is-selected" : "")}>
      <div className="vc-head">
        <input type="checkbox" className="vc-check" checked={selected} onChange={onToggleSelect} aria-label={t("select")} />
        <CarThumb carId={car.id} className="vc-photo" />

        <div className="vc-identity">
          <div className="vc-title-row">
            <Link href={`/cars/${car.id}`} className="vc-title">
              {car.year} {car.make} {car.model}
            </Link>
            {car.trim && <span className="vc-trim" title={car.trim}>{car.trim}</span>}
          </div>
          <div className="vc-meta">
            <LaneChip location={car.location} disabled={busy} onSave={(location) => onFieldSave({ location })} />
            {car.vin && <LotNumber vin={car.vin} />}
            {car.mileage && (
              <>
                <span className="vc-dot-sep">·</span>
                <span className="vc-mileage">{Number(car.mileage).toLocaleString()} mi</span>
              </>
            )}
            {(car.sourceUrl || placeFromLocation(car.location)) && <span className="vc-dot-sep">·</span>}
            <SourceLink sourceUrl={car.sourceUrl} location={car.location} />
          </div>
        </div>

        <div className="vc-actions">
          <button type="button" className="vc-btn vc-btn--secondary" onClick={onSearchSimilar} title={tAnalysis("marketSearch")}>
            <Search size={14} /> {t("seeSimilar")}
          </button>
          <button type="button" className="vc-btn vc-btn--primary" onClick={onPublish}>
            <Share2 size={14} /> {tAnalysis("publishToFacebook")}
          </button>
          <div className="vc-status-wrap">
            <select
              className="vc-status"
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
            <ChevronDown size={14} className="vc-status-chevron" />
          </div>
          <OverflowMenu onDelete={onDelete} />
        </div>
      </div>

      <div className="vc-body">
        <div className="vc-main">
          <div className="vc-stats">
            <Stat label={t("maxBid")} className="vc-stat--max">
              {formatMoney(car.aiMaxBid) ?? <Empty />}
            </Stat>
            <Stat label={t("minBid")}>{formatMoney(car.aiMinBid) ?? <Empty />}</Stat>
            {/* MMR редактируется на шкале; без шкалы (или без MMR на ней) — здесь. */}
            {(!ladderShown || mmrNumber === null) && <Stat label={t("mmr")}>{mmrValue}</Stat>}
            {!ladderShown && <Stat label={t("price")}>{formatMoney(priceNumber) ?? <Empty />}</Stat>}
            <div className="vc-stats-divider" />
            <Stat label={t("expectedProfit")} className="vc-stat--profit">
              {formatMoney(profit) ? (
                <span className={(profit ?? 0) >= 0 ? "vc-positive" : "vc-negative"}>
                  {(profit ?? 0) >= 0 ? "+" : "−"}
                  {formatMoney(Math.abs(profit ?? 0))}
                </span>
              ) : (
                <Empty />
              )}
            </Stat>
            <Stat label={t("risk")}>
              {car.aiRiskLevel ? (
                <button type="button" className={"vc-risk " + (RISK_CLASS[car.aiRiskLevel] ?? "vc-risk--medium")} onClick={onOpenRisk} title={t("riskHint")}>
                  {tRisk(car.aiRiskLevel as "low" | "medium" | "high")}
                </button>
              ) : (
                <Empty />
              )}
            </Stat>
            <Stat label={t("demand")}>
              {demand !== null ? (
                <button type="button" className="vc-demand" onClick={onOpenDemand} title={t("demandHint")}>
                  {demand}
                </button>
              ) : (
                <Empty />
              )}
            </Stat>
          </div>

          <PriceLadder
            mmr={mmrNumber}
            minBid={finiteOrNull(car.aiMinBid)}
            maxBid={finiteOrNull(car.aiMaxBid)}
            price={priceNumber}
            mmrContent={mmrValue}
          />

          <AutoCheckTiles car={car} onOpenReport={onOpenAutoCheck} />
        </div>

        <div className="vc-notes-col">
          <NotesField value={car.notes} onSave={onNotesSave} />
        </div>
      </div>
    </div>
  );
}
