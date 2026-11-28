"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ArrowDown, ArrowUp, ArrowUpRight, Bookmark, Check, ChevronDown, CircleAlert, Copy, ExternalLink, Eye, Flame, LineChart, Megaphone, MessageCircle, MoreVertical, Search, Share2, Trash2 } from "lucide-react";
import type { Heat } from "@/lib/fb-heat";
import type { CarWithParsed } from "@/lib/car";
import { normalizeLine, parseLine, placeFromLocation, toNumber, withLine } from "@/lib/car-line";
import { AUCTION_NAMES, auctionSource } from "@/lib/auction-source";
import { buildAutoCheckTiles } from "@/lib/autocheck-strip";
import CarThumb from "@/components/ui/CarThumb";
import { useSessionState } from "@/lib/use-session-state";

// Карточка лота на дашборде (см. CarTable), вариант 2f "Violet": тёмная
// верхняя полоса (Lane/Run, номер, пробег, статус, меню), строка с фото,
// названием и действиями, сетка цифр (Оценка / Ставка / Прогноз), полоса
// AutoCheck с чипами и раскрывающимся отчётом; справа — заметки.
//
// Три вида (переключатель в CarTable):
//  - "horizontal" — широкая карточка на всю строку;
//  - "vertical"   — та же разметка, сложенная в колонку (сетка из карточек);
//  - "list"       — компактная строка как в таблице (без AutoCheck и заметок),
//                   заголовки колонок — VehicleListHeader.

// bought — машина куплена на аукционе, но ещё не выложена.
// testing — объявление выложено на пробу (проверить спрос/цену): на Facebook
// оно есть, но на /expenses такие машины не попадают (см. app/[locale]/expenses/page.tsx).
export const STATUS_VALUES = ["new", "bought", "listed", "testing", "sold"] as const;
// Статус testing (пробное объявление) виден только админам и роли FB (см. canUseFbFeatures).
export function visibleStatuses(fbFeatures: boolean): readonly (typeof STATUS_VALUES)[number][] {
  return fbFeatures ? STATUS_VALUES : STATUS_VALUES.filter((v) => v !== "testing");
}

export type CarsLayout = "horizontal" | "vertical" | "list";

function formatMoney(value: number | null | undefined): string | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return `$${Math.round(value).toLocaleString()}`;
}

function Empty() {
  return <span className="vc-empty">—</span>;
}

// VIN в верхней полосе — последние 6 знаков (их сверяют на аукционе); копируется VIN целиком.
function StockCell({ vin, className = "vc-bar-cell" }: { vin: string; className?: string }) {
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
    <div className={className}>
      <span className="vc-bar-label">{t("stock")}</span>
      <span>{vin.slice(-6)}</span>
      <button
        type="button"
        className={"vc-copy" + (copied ? " is-copied" : "")}
        onClick={copy}
        title={copied ? t("copied") : t("copyVin", { vin })}
        aria-label={copied ? t("copied") : t("copyVin", { vin })}
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </button>
    </div>
  );
}

// Lane/Run — клик переключает в поле ввода; Enter/уход фокуса — сохранить, Esc — отмена.
function LaneCell({
  location,
  disabled,
  onSave,
  className = "vc-bar-cell vc-lane",
  showLabel = true,
}: {
  location: string | null;
  disabled: boolean;
  onSave: (location: string | null) => void;
  className?: string;
  // В списке подпись есть в заголовке колонки — в строках только значение.
  showLabel?: boolean;
}) {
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
    <div className={className}>
      {showLabel && <span className="vc-bar-label">{t("line")}</span>}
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
    </div>
  );
}

// MMR правится прямо в карточке: клик — поле ввода, пустое значение — очистить.
// Без MMR не считаются ставки и прибыль — вместо "—" показываем
// предупреждение (в списке колонка узкая: только значок, текст в подсказке).
function MmrValue({ value, disabled, onSave, compact = false }: { value: string | null; disabled: boolean; onSave: (value: string | null) => void; compact?: boolean }) {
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

  const startEditing = () => {
    setDraft(Number.isNaN(current) ? "" : String(Math.round(current)));
    setEditing(true);
  };

  if (Number.isNaN(current)) {
    return (
      <button type="button" className={"vc-mmr-missing" + (compact ? " is-compact" : "")} disabled={disabled} title={t("mmrRequiredHint")} onClick={startEditing}>
        <CircleAlert size={14} aria-hidden="true" />
        {compact ? <span className="sr-only">{t("mmrRequired")}</span> : <span>{t("mmrRequired")}</span>}
      </button>
    );
  }

  return (
    <button type="button" className="vc-mmr-value" disabled={disabled} title={t("mmrEdit")} onClick={startEditing}>
      {formatMoney(current)}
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
      <ArrowUpRight size={14} className="vc-source-icon" />
    </a>
  ) : (
    <span className="vc-source" title={label}>
      <span className="vc-source-text">{label}</span>
    </span>
  );
}

// Куда ведёт кнопка "Открыть в Facebook" у опубликованной (listed/testing/sold)
// машины: на само объявление, если расширение поймало его ID (см.
// /api/cars/[id]/fb-listing), иначе — на "Ваши объявления". У остальных
// статусов null — вместо неё кнопка публикации. Чтобы опубликовать машину
// заново, достаточно вернуть ей статус New.
function fbListingHref(car: CarWithParsed): string | null {
  if (car.status !== "listed" && car.status !== "testing" && car.status !== "sold") return null;
  return car.fbListingId
    ? `https://www.facebook.com/marketplace/item/${car.fbListingId}/`
    : "https://www.facebook.com/marketplace/you/selling";
}

function OverflowMenu({ onDelete, onAddToFacebook }: { onDelete: () => void; onAddToFacebook?: () => void }) {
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
        className="vc-kebab"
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
          {onAddToFacebook && (
            <button
              type="button"
              role="menuitem"
              className="vc-menu-item"
              onClick={() => {
                setOpen(false);
                onAddToFacebook();
              }}
            >
              <Megaphone size={14} /> {t("addToFacebook")}
            </button>
          )}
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

// Чипы-флажки в полосе AutoCheck: сколько видно сразу, остальные — "+N".
const MAX_CHIPS = 4;
const CHIP_MAX_CHARS = 32;

function shortText(text: string): string {
  return text.length > CHIP_MAX_CHARS ? text.slice(0, CHIP_MAX_CHARS - 1).trimEnd() + "…" : text;
}

// Логотип AutoCheck вместо подписи — файл кладётся в public/. Пока файла нет
// (или он не загрузился) — показываем текстовую подпись, как раньше.
const AUTOCHECK_LOGO_SRC = "/autocheck-logo.png";

function AutoCheckLogo() {
  const t = useTranslations("vehicleCard");
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="vc-section-label">{t("autocheck")}</span>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- маленький статичный логотип из public/, next/image тут не нужен
    <img src={AUTOCHECK_LOGO_SRC} alt={t("autocheck")} className="vc-ac-logo" onError={() => setFailed(true)} />
  );
}

// AutoCheck: полоса с чипами и кнопкой "показать/скрыть отчёт"; отчёт — по
// строке на пункт (свёрнут по умолчанию). Проблемные пункты — с красной точкой
// и первыми.
function AutoCheckSection({ car, onOpenReport }: { car: CarWithParsed; onOpenReport: () => void }) {
  const t = useTranslations("vehicleCard");
  // Раскрытый отчёт остаётся раскрытым после возврата на страницу.
  const [open, setOpen] = useSessionState(`af.cars.autocheck.${car.id}`, false, {
    parse: (raw) => (typeof raw === "boolean" ? raw : undefined),
  });
  const { tiles, hasData } = buildAutoCheckTiles(car);
  const withValue = tiles.filter((tile) => tile.value !== null);
  const chips = withValue.slice(0, MAX_CHIPS);
  const rest = withValue.length - chips.length;

  return (
    <div className="vc-ac">
      <div className="vc-ac-bar">
        <AutoCheckLogo />
        {hasData ? (
          <>
            {chips.map((tile) => (
              <span key={tile.key} className="vc-chip" title={tile.value ?? undefined}>
                <span className={"vc-dot" + (tile.problem ? " is-danger" : "")} />
                {shortText(tile.value ?? "")}
              </span>
            ))}
            {rest > 0 && <span className="vc-chip vc-chip--more">+{rest}</span>}
            <button type="button" className="vc-ac-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {open ? t("hideReport") : t("showReport")}
              <ChevronDown size={14} className={"vc-chevron" + (open ? " is-open" : "")} />
            </button>
          </>
        ) : (
          <span className="vc-ac-none">{t("noReport")}</span>
        )}
      </div>

      {hasData && open && (
        <div className="vc-report">
          {tiles.map((tile) => (
            <div key={tile.key} className="vc-report-row">
              <div className="vc-report-key">
                <span className={"vc-dot" + (tile.problem ? " is-danger" : "")} />
                {t(`categories.${tile.key}`)}
              </div>
              <div className="vc-report-value">{tile.value ?? <Empty />}</div>
            </div>
          ))}
          {car.hasAutoCheck && (
            <button type="button" className="vc-report-link" onClick={onOpenReport}>
              {t("openReport")} <ArrowUpRight size={14} />
            </button>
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
        <span className="vc-section-label">{t("notes")}</span>
      </div>
      <textarea
        className="vc-notes"
        value={draft}
        placeholder={t("notesPlaceholder")}
        aria-label={t("notes")}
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

function Metric({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={"vc-metric" + (className ? " " + className : "")}>
      <div className="vc-metric-label">{label}</div>
      <div className="vc-metric-value">{children}</div>
    </div>
  );
}

// Заголовки колонок для вида "список" — колонки те же, что у VehicleRow (CSS .vr).
// Колонки, у которых есть ключ сортировки (тот же список, что в селекте
// "Sort by" в CarTable), сортируют по клику; повторный клик — смена направления.
export function VehicleListHeader({ sortKey, sortDir, onSort, showDemand = false, allSelected, someSelected, onToggleAll }: {
  sortKey: string;
  sortDir: "asc" | "desc";
  onSort: (key: string) => void;
  showDemand?: boolean;
  allSelected: boolean;
  someSelected: boolean;
  onToggleAll: () => void;
}) {
  const t = useTranslations("vehicleCard");
  const tTable = useTranslations("carTable");

  function head(label: string, key: string | null, className = "") {
    const active = key !== null && key === sortKey;
    return (
      <div className={"vr-cell" + (className ? " " + className : "")}>
        {key ? (
          <button type="button" className={"vr-sort" + (active ? " is-active" : "")} onClick={() => onSort(key)}>
            {label}
            {active && (sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
          </button>
        ) : (
          label
        )}
      </div>
    );
  }

  return (
    <div className="vr vr-head">
      <div className="vr-cell vr-check-cell vr-sticky">
        {/* "Выбрать все" по отфильтрованному списку; частичный выбор — indeterminate. */}
        <input
          type="checkbox"
          className="vc-check"
          checked={allSelected}
          ref={(el) => {
            if (el) el.indeterminate = someSelected && !allSelected;
          }}
          onChange={onToggleAll}
          aria-label={tTable("selectAll")}
          title={tTable("selectAll")}
        />
      </div>
      {head(tTable("headers.car"), "make", "vr-car-cell vr-sticky")}
      {head(t("risk"), null)}
      {head(t("price"), "price", "vr-num")}
      {head(t("mmr"), "mmr", "vr-num")}
      {head(t("minBid"), "minBid", "vr-num vr-bid vr-min vr-sticky")}
      {head(t("maxBid"), "maxBid", "vr-num vr-bid vr-max vr-sticky")}
      {head(t("expectedProfit"), "profit", "vr-num")}
      {head(t("line"), "line")}
      {showDemand && head(t("demand"), "demand")}
      {head(t("status"), null)}
      <div className="vr-cell vr-actions vr-sticky" />
    </div>
  );
}

// Спрос: сообщения / сохранения / клики с иконками, огонь у горячих и тёплых
// предложений (lib/fb-heat.ts) и отдельная кнопка графика (FbDemandModal).
// Без данных с Facebook (heat нет) — только число диалогов.
function DemandValue({ value, heat, onOpen }: { value: number; heat: Heat | null; onOpen: () => void }) {
  const t = useTranslations("vehicleCard");
  const hint = heat
    ? t("heatHint", { messages: heat.messages, saves: heat.saves, clicks: heat.clicks, days: heat.days, perDay: heat.perDay })
    : undefined;
  const stat = (n: number, title: string, icon: React.ReactNode) => (
    <span className={"vc-stat" + (n === 0 ? " is-zero" : "")} title={title}>
      {icon} {n}
    </span>
  );
  return (
    <span className="vc-demand">
      {heat && heat.level !== "cold" && (
        <span className={"vc-heat is-" + heat.level} title={hint}>
          <Flame size={13} /> {t(heat.level === "hot" ? "heatHot" : "heatWarm")}
        </span>
      )}
      {stat(value, t("statMessages"), <MessageCircle size={14} />)}
      {heat && (
        <>
          {stat(heat.saves, t("statSaves"), <Bookmark size={14} />)}
          {stat(heat.clicks, t("statClicks"), <Eye size={14} />)}
        </>
      )}
      <button type="button" className="vc-demand-btn" onClick={onOpen} title={t("openStats")} aria-label={t("openStats")}>
        <LineChart size={15} />
      </button>
    </span>
  );
}

type VehicleCardProps = {
  car: CarWithParsed;
  price: number;
  demand: number; // число диалогов; у машин без объявления — 0
  heat: Heat | null; // "горячее предложение" — только у опубликованных с данными FB
  showDemand?: boolean; // функции синхронизации с Facebook (колонка "Спрос", статус Testing) — админам и роли FB
  selected: boolean;
  busy: boolean;
  layout?: CarsLayout;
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
  // Модуль /facebook: копирует машину в свой список (только для роли FB).
  onAddToFacebook?: () => void;
};

function StatusSelect({ status, disabled, onChange, className, withDot = false, fbFeatures = false }: { status: string; disabled: boolean; onChange: (s: string) => void; className: string; withDot?: boolean; fbFeatures?: boolean }) {
  const t = useTranslations("vehicleCard");
  const tStatus = useTranslations("statuses");
  return (
    <div className={className}>
      {withDot && <span className={"vr-status-dot is-" + status} aria-hidden="true" />}
      <select className="vc-status" value={status} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={t("status")}>
        {/* Уже стоящий статус оставляем в списке, даже если он скрыт, — иначе select покажет не то значение. */}
        {STATUS_VALUES.filter((v) => visibleStatuses(fbFeatures).includes(v) || v === status).map((v) => (
          <option key={v} value={v}>
            {tStatus(v)}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="vc-status-chevron" />
    </div>
  );
}

// Вид "список": одна строка таблицы на машину. Колонки (CSS .vr): выбор,
// машина (фото, название, VIN, пробег), риск, цена, MMR, мин./макс. ставка,
// прибыль, Lane/Run, спрос, статус, действия. Выбор, машина, ставки и действия
// закреплены при горизонтальной прокрутке (.vr-sticky). Удаление — отдельной
// кнопкой (выпадающее меню обрезалось бы в прокручиваемом списке); у удаления
// и так есть "Отменить".
function VehicleRow(props: VehicleCardProps) {
  const { car, price, demand, selected, busy } = props;
  const t = useTranslations("vehicleCard");
  const tRisk = useTranslations("riskLevels");
  const tAnalysis = useTranslations("analysis");
  const profit = car.aiExpectedProfit;
  const profitText = formatMoney(profit);
  const source = auctionSource(car.sourceUrl);
  const fbHref = fbListingHref(car);

  return (
    <div className={"vr" + (selected ? " is-selected" : "")}>
      <div className="vr-cell vr-check-cell vr-sticky">
        <input type="checkbox" className="vc-check" checked={selected} onChange={props.onToggleSelect} aria-label={t("select")} />
      </div>
      <div className="vr-cell vr-car-cell vr-sticky">
        <CarThumb carId={car.id} className="vr-photo" />
        <div className="vr-car">
          <div className="vr-title-row">
            <Link href={`/cars/${car.id}`} className="vr-title">
              {car.year} {car.make} {car.model}
            </Link>
            {car.trim && <span className="vr-trim" title={car.trim}>{car.trim}</span>}
          </div>
          <div className="vr-meta">
            {car.vin && <StockCell vin={car.vin} className="vr-vin" />}
            {car.mileage && <span className="vr-meta-item">{Number(car.mileage).toLocaleString()} mi</span>}
            {source && <span className="vr-meta-item">{AUCTION_NAMES[source]}</span>}
          </div>
        </div>
      </div>
      <div className="vr-cell">
        {car.aiRiskLevel ? (
          <button
            type="button"
            className={"vr-risk is-" + car.aiRiskLevel}
            onClick={props.onOpenRisk}
            title={t("riskHint")}
          >
            <span className="vr-risk-dot" aria-hidden="true" />
            {tRisk(car.aiRiskLevel as "low" | "medium" | "high")}
          </button>
        ) : (
          <Empty />
        )}
      </div>
      <div className="vr-cell vr-num vr-price">{formatMoney(price) ?? <Empty />}</div>
      <div className="vr-cell vr-num">
        <MmrValue value={car.mmr} disabled={busy} onSave={(mmr) => props.onFieldSave({ mmr })} compact />
      </div>
      <div className="vr-cell vr-num vr-bid vr-min vr-sticky">{formatMoney(car.aiMinBid) ?? <Empty />}</div>
      <div className="vr-cell vr-num vr-bid vr-max vr-sticky">{formatMoney(car.aiMaxBid) ?? <Empty />}</div>
      <div className={"vr-cell vr-num" + (profitText ? ((profit ?? 0) >= 0 ? " vr-profit" : " vr-loss") : "")}>
        {profitText ? ((profit ?? 0) < 0 ? `−${formatMoney(Math.abs(profit ?? 0))}` : profitText) : <Empty />}
      </div>
      <div className="vr-cell">
        <LaneCell location={car.location} disabled={busy} onSave={(location) => props.onFieldSave({ location })} className="vr-lane" showLabel={false} />
      </div>
      {props.showDemand && (
        <div className="vr-cell vr-demand-cell">
          <DemandValue value={demand} heat={props.heat} onOpen={props.onOpenDemand} />
        </div>
      )}
      <div className="vr-cell">
        <StatusSelect status={car.status} disabled={busy} onChange={props.onStatusChange} className="vr-status" withDot fbFeatures={props.showDemand} />
      </div>
      <div className="vr-cell vr-actions vr-sticky">
        {fbHref ? (
          <a className="vr-icon vr-icon--accent" href={fbHref} target="_blank" rel="noreferrer" title={t("openFbListing")} aria-label={t("openFbListing")}>
            <ExternalLink size={15} />
          </a>
        ) : (
          <button type="button" className="vr-icon vr-icon--accent" onClick={props.onPublish} title={tAnalysis("publishToFacebook")} aria-label={tAnalysis("publishToFacebook")}>
            <Share2 size={15} />
          </button>
        )}
        {props.onAddToFacebook && (
          <button type="button" className="vr-icon" onClick={props.onAddToFacebook} title={t("addToFacebook")} aria-label={t("addToFacebook")}>
            <Megaphone size={15} />
          </button>
        )}
        <button type="button" className="vr-icon" onClick={props.onSearchSimilar} title={tAnalysis("marketSearch")} aria-label={tAnalysis("marketSearch")}>
          <Search size={15} />
        </button>
        <button type="button" className="vr-icon vr-icon--danger" onClick={props.onDelete} title={t("deleteVehicle")} aria-label={t("deleteVehicle")}>
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  );
}

export default function VehicleCard(props: VehicleCardProps) {
  if (props.layout === "list") return <VehicleRow {...props} />;
  return <VehicleCardBlock {...props} />;
}

function VehicleCardBlock({
  car,
  price,
  demand,
  heat,
  showDemand = false,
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
  onAddToFacebook,
  layout = "horizontal",
}: VehicleCardProps) {
  const t = useTranslations("vehicleCard");
  const tRisk = useTranslations("riskLevels");
  const tAnalysis = useTranslations("analysis");
  const profit = car.aiExpectedProfit;
  const profitText = formatMoney(profit);

  const fbHref = fbListingHref(car);
  return (
    <div className={"vc" + (layout === "vertical" ? " vc--vertical" : "") + (selected ? " is-selected" : "")}>
      <div className="vc-main">
        <div className="vc-bar">
          <LaneCell location={car.location} disabled={busy} onSave={(location) => onFieldSave({ location })} />
          {car.vin && <StockCell vin={car.vin} />}
          {car.mileage && (
            <div className="vc-bar-cell">
              {Number(car.mileage).toLocaleString()} <span className="vc-bar-label">mi</span>
            </div>
          )}
          <div className="vc-bar-spacer" />
          <StatusSelect status={car.status} disabled={busy} onChange={onStatusChange} className="vc-bar-cell vc-status-cell" fbFeatures={showDemand} />
          <OverflowMenu onDelete={onDelete} onAddToFacebook={onAddToFacebook} />
        </div>

        <div className="vc-hero">
          <input type="checkbox" className="vc-check" checked={selected} onChange={onToggleSelect} aria-label={t("select")} />
          <CarThumb carId={car.id} className="vc-photo" />
          <div className="vc-identity">
            <div className="vc-title-row">
              <Link href={`/cars/${car.id}`} className="vc-title">
                {car.year} {car.make} {car.model}
              </Link>
              {car.trim && <span className="vc-trim" title={car.trim}>{car.trim}</span>}
            </div>
            <SourceLink sourceUrl={car.sourceUrl} location={car.location} />
          </div>
          <div className="vc-actions">
            {fbHref ? (
              <a className="vc-btn vc-btn--fb" href={fbHref} target="_blank" rel="noreferrer" title={t("openFbListing")}>
                <ExternalLink size={16} /> {t("onFacebook")}
              </a>
            ) : (
              <button type="button" className="vc-btn vc-btn--primary" onClick={onPublish}>
                <Share2 size={16} /> {tAnalysis("publishToFacebook")}
              </button>
            )}
            <button type="button" className="vc-btn vc-btn--secondary" onClick={onSearchSimilar} title={tAnalysis("marketSearch")}>
              <Search size={16} /> {t("seeSimilar")}
            </button>
          </div>
        </div>

        <div className="vc-metrics">
          <div className="vc-group vc-group--2">
            <div className="vc-group-head vc-section-label">{t("valuation")}</div>
            <div className="vc-group-cells">
              <Metric label={t("price")}>{formatMoney(price) ?? <Empty />}</Metric>
              <Metric label={t("mmr")}>
                <MmrValue value={car.mmr} disabled={busy} onSave={(mmr) => onFieldSave({ mmr })} />
              </Metric>
            </div>
          </div>
          {/* Ставка — главное решение на карточке, группа выделена цветом. */}
          <div className="vc-group vc-group--2 vc-group--bid">
            <div className="vc-group-head vc-section-label">{t("bidRange")}</div>
            <div className="vc-group-cells">
              <Metric label={t("minBid")}>{formatMoney(car.aiMinBid) ?? <Empty />}</Metric>
              <Metric label={t("maxBid")} className="vc-metric--max">{formatMoney(car.aiMaxBid) ?? <Empty />}</Metric>
            </div>
          </div>
          <div className={"vc-group " + (showDemand ? "vc-group--3" : "vc-group--2")}>
            <div className="vc-group-head vc-section-label">{t("outlook")}</div>
            <div className="vc-group-cells">
              <Metric
                label={t("expectedProfit")}
                className={profitText ? ((profit ?? 0) >= 0 ? "vc-metric--profit" : "vc-metric--loss") : undefined}
              >
                {profitText ? ((profit ?? 0) < 0 ? `−${formatMoney(Math.abs(profit ?? 0))}` : profitText) : <Empty />}
              </Metric>
              <Metric label={t("risk")}>
                {car.aiRiskLevel ? (
                  <button
                    type="button"
                    className={"vc-risk is-" + car.aiRiskLevel}
                    onClick={onOpenRisk}
                    title={t("riskHint")}
                  >
                    {tRisk(car.aiRiskLevel as "low" | "medium" | "high")}
                  </button>
                ) : (
                  <Empty />
                )}
              </Metric>
              {showDemand && (
                <Metric label={t("demand")}>
                  <DemandValue value={demand} heat={heat} onOpen={onOpenDemand} />
                </Metric>
              )}
            </div>
          </div>
        </div>

        <AutoCheckSection car={car} onOpenReport={onOpenAutoCheck} />
      </div>

      <div className="vc-notes-col">
        <NotesField value={car.notes} onSave={onNotesSave} />
      </div>
    </div>
  );
}
