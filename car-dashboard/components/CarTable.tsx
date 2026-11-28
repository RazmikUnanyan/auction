"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, LayoutGrid, List, RectangleHorizontal, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import { searchOnFacebookMarketplace } from "@/lib/facebook";
import { parseLine, toNumber } from "@/lib/car-line";
import VehicleCard, { VehicleListHeader, visibleStatuses, type CarsLayout } from "@/components/VehicleCard";
import PublishToFacebookModal from "@/components/PublishToFacebookModal";
import AutoCheckDetailsModal from "@/components/AutoCheckDetailsModal";
import FbDemandModal from "@/components/FbDemandModal";
import type { Heat } from "@/lib/fb-heat";
import { useSessionScroll, useSessionState } from "@/lib/use-session-state";
import EmptyCarsState from "@/components/EmptyCarsState";
import AnalysisModal, { applyAnalysisResult } from "@/components/AnalysisModal";
import AnalysisDetailsModal from "@/components/AnalysisDetailsModal";

const SORT_KEYS = ["createdAt", "profit", "maxBid", "minBid", "mmr", "price", "line", "mileage", "make", "demand"] as const;
type SortKey = (typeof SORT_KEYS)[number];
type SortDir = "asc" | "desc";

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

// Вид списка машин запоминается в браузере (только удобство, не данные).
const LAYOUT_STORAGE_KEY = "af.carsLayout";
const LAYOUTS: CarsLayout[] = ["horizontal", "vertical", "list"];

// Состояние списка (фильтры, поиск, сортировка, выделение, прокрутка)
// запоминается на вкладку браузера: после перехода в карточку машины и
// "Назад" список открывается в том же виде (см. lib/use-session-state.ts).
const STATE_KEY = "af.cars.";
const isString = (v: unknown) => (typeof v === "string" ? v : undefined);

// Сколько держим карточку "удалено — Отменить", прежде чем реально архивировать машину.
const UNDO_DELETE_MS = 6000;

type AnalysisSettings = { bidMarkupOverMmr: number; targetMarkupOverCost: number };

export default function CarTable({
  cars: initialCars,
  inquiryCounts = {},
  heat = {},
  fbPrices = {},
  isAdmin = false,
  fbFeatures = false,
  analysisSettings: initialAnalysisSettings,
}: {
  cars: CarWithParsed[];
  inquiryCounts?: Record<string, number>;
  heat?: Record<string, Heat>;
  fbPrices?: Record<string, number>;
  isAdmin?: boolean;
  // функции синхронизации с Facebook (админы и роль FB, см. canUseFbFeatures)
  fbFeatures?: boolean;
  analysisSettings: AnalysisSettings;
}) {
  const t = useTranslations("carTable");
  const tStatus = useTranslations("statuses");
  const tAnalysis = useTranslations("analysis");
  const tCard = useTranslations("vehicleCard");
  const [cars, setCars] = useState(initialCars);
  const [selected, setSelected] = useSessionState<Set<string>>(STATE_KEY + "selected", new Set(), {
    // Машины, которых больше нет в списке (удалены в другой вкладке), отбрасываем.
    parse: (raw) => (Array.isArray(raw) ? new Set(raw.filter((id) => initialCars.some((c) => c.id === id))) : undefined),
    serialize: (value) => Array.from(value),
  });
  const [fbModalCarId, setFbModalCarId] = useState<string | null>(null);
  // "Add to Facebook" (модуль /facebook): копирует машины в отдельный список.
  const [fbAddBusy, setFbAddBusy] = useState(false);
  const [fbAddNotice, setFbAddNotice] = useState<string | null>(null);
  const [autoCheckCarId, setAutoCheckCarId] = useState<string | null>(null);
  const [demandCarId, setDemandCarId] = useState<string | null>(null);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [analysisDetailsCarId, setAnalysisDetailsCarId] = useState<string | null>(null);
  const [analysisSettings, setAnalysisSettings] = useState(initialAnalysisSettings);
  const [search, setSearch] = useSessionState(STATE_KEY + "search", "", { parse: isString });
  const [statusFilter, setStatusFilter] = useSessionState(STATE_KEY + "status", "all", {
    // Запомненный фильтр по скрытому для пользователя статусу (testing) сбрасываем.
    parse: (raw) => (typeof raw === "string" && (raw === "all" || (visibleStatuses(fbFeatures) as readonly string[]).includes(raw)) ? raw : undefined),
  });
  const [makeFilter, setMakeFilter] = useSessionState(STATE_KEY + "make", "all", { parse: isString });
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [sortKey, setSortKey] = useSessionState<SortKey>(STATE_KEY + "sortKey", "createdAt", {
    parse: (raw) => (SORT_KEYS.includes(raw as SortKey) ? (raw as SortKey) : undefined),
  });
  const [sortDir, setSortDir] = useSessionState<SortDir>(STATE_KEY + "sortDir", "desc", {
    parse: (raw) => (raw === "asc" || raw === "desc" ? raw : undefined),
  });
  // По умолчанию — список; выбранный вид запоминается (см. ниже).
  const [layout, setLayout] = useState<CarsLayout>("list");
  // Строка фильтров (марка, сортировка, "выбрать все") под тулбаром —
  // сворачивается кнопкой "Filters". Открыта по умолчанию: раньше эти
  // контролы были видны всегда.
  const [filtersOpen, setFiltersOpen] = useSessionState(STATE_KEY + "filtersOpen", true, {
    parse: (raw) => (typeof raw === "boolean" ? raw : undefined),
  });
  useSessionScroll(STATE_KEY + "scroll");
  // Тени у закреплённых колонок списка: справа от Max bid — когда таблица
  // прокручена вправо, слева от действий — пока не докручена до конца.
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollEdges, setScrollEdges] = useState({ scrolled: false, atEnd: true });

  function updateScrollEdges() {
    const el = listRef.current;
    if (!el) return;
    const scrolled = el.scrollLeft > 0;
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    setScrollEdges((prev) => (prev.scrolled === scrolled && prev.atEnd === atEnd ? prev : { scrolled, atEnd }));
  }

  useEffect(() => {
    const el = listRef.current;
    if (!el || layout !== "list") return;
    updateScrollEdges();
    const ro = new ResizeObserver(updateScrollEdges);
    ro.observe(el);
    return () => ro.disconnect();
  }, [layout, cars.length]);

  // Сохранённый вид читаем после монтирования — на сервере localStorage нет,
  // иначе разметка разошлась бы с серверной.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LAYOUT_STORAGE_KEY) as CarsLayout | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- синхронизация с localStorage (внешний источник)
      if (saved && LAYOUTS.includes(saved)) setLayout(saved);
    } catch {
      // хранилище недоступно (приватный режим и т.п.) — остаётся вид по умолчанию
    }
  }, []);

  function changeLayout(next: CarsLayout) {
    setLayout(next);
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, next);
    } catch {
      // не сохранилось — не страшно, вид просто не запомнится
    }
  }
  // Удалённые, но ещё не отправленные на сервер машины (окно "Отменить").
  const [pendingDeletes, setPendingDeletes] = useState<Set<string>>(new Set());
  const deleteTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const router = useRouter();

  // Колонка/сортировка "Спрос" (данные синхронизации с Facebook) — только админам и роли FB.
  const sortKeys: readonly SortKey[] = fbFeatures ? SORT_KEYS : SORT_KEYS.filter((k) => k !== "demand");
  const effectiveSortKey: SortKey = sortKeys.includes(sortKey) ? sortKey : "createdAt";

  const STATUS_TABS = [
    { value: "all", label: t("statusTabAll") },
    ...visibleStatuses(fbFeatures).map((v) => ({ value: v, label: tStatus(v) })),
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
      if (numericKeys.includes(effectiveSortKey)) {
        const value = (car: CarWithParsed) =>
          effectiveSortKey === "price"
            ? displayPrice(car, fbPrices)
            : effectiveSortKey === "minBid"
              ? bidValue(car.aiMinBid)
              : effectiveSortKey === "maxBid"
                ? bidValue(car.aiMaxBid)
                : effectiveSortKey === "profit"
                  ? bidValue(car.aiExpectedProfit)
                  : toNumber(car[effectiveSortKey as "mileage" | "mmr"]);
        const av = value(a);
        const bv = value(b);
        // Пустые значения всегда уходят в конец списка, независимо от направления сортировки.
        if (Number.isNaN(av) && Number.isNaN(bv)) return 0;
        if (Number.isNaN(av)) return 1;
        if (Number.isNaN(bv)) return -1;
        return sortDir === "asc" ? av - bv : bv - av;
      }

      if (effectiveSortKey === "line") {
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

      if (effectiveSortKey === "demand") {
        // Сначала по темпу спроса (горячие выше), при равенстве — по числу диалогов.
        const cmp = (heat[a.id]?.perDay ?? 0) - (heat[b.id]?.perDay ?? 0) || (inquiryCounts[a.id] ?? 0) - (inquiryCounts[b.id] ?? 0);
        return sortDir === "asc" ? cmp : -cmp;
      }

      if (effectiveSortKey === "make") {
        const cmp = (a.make || "").localeCompare(b.make || "");
        return sortDir === "asc" ? cmp : -cmp;
      }

      // createdAt (по умолчанию)
      const cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortDir === "asc" ? cmp : -cmp;
    });

    return list;
  }, [cars, search, statusFilter, makeFilter, effectiveSortKey, sortDir, inquiryCounts, heat, fbPrices]);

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
  // Удаление из меню карточки: сначала карточка сменяется плашкой "удалено —
  // Отменить", а запрос (архивация, см. DELETE /api/cars/[id]) уходит только
  // по истечении UNDO_DELETE_MS. Уход со страницы отправляет отложенные сразу.
  function deleteCar(id: string) {
    setPendingDeletes((prev) => new Set(prev).add(id));
    setSelected((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    deleteTimers.current.set(id, setTimeout(() => commitDelete(id), UNDO_DELETE_MS));
  }

  async function commitDelete(id: string) {
    deleteTimers.current.delete(id);
    await fetch(`/api/cars/${id}`, { method: "DELETE" });
    setCars((prev) => prev.filter((c) => c.id !== id));
    setPendingDeletes((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function undoDelete(id: string) {
    const timer = deleteTimers.current.get(id);
    if (timer) clearTimeout(timer);
    deleteTimers.current.delete(id);
    setPendingDeletes((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  useEffect(() => {
    const timers = deleteTimers.current;
    return () => {
      for (const [id, timer] of timers) {
        clearTimeout(timer);
        fetch(`/api/cars/${id}`, { method: "DELETE", keepalive: true });
      }
      timers.clear();
    };
  }, []);

  // Заметки сохраняются тихо, без блокировки остальных полей карточки.
  async function saveNotes(id: string, notes: string | null) {
    const resp = await fetch(`/api/cars/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes }),
    });
    if (resp.ok) setCars((prev) => prev.map((c) => (c.id === id ? { ...c, notes } : c)));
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

  async function updateField(id: string, patch: { mmr: string | null } | { location: string | null }) {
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

  async function addToFacebook(ids: string[]) {
    if (ids.length === 0 || fbAddBusy) return;
    setFbAddBusy(true);
    setFbAddNotice(null);
    try {
      const resp = await fetch("/api/facebook/from-auction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        error?: string;
        results?: { status: "created" | "existing" | "skipped"; fbCarId?: string }[];
      };
      if (!resp.ok || !data.results) {
        setFbAddNotice(data.error ?? t("fbAddFailed"));
        return;
      }
      // Одна машина — сразу открываем её в модуле (новую или уже существующую).
      const only = data.results.length === 1 ? data.results[0] : null;
      if (only?.fbCarId) {
        router.push(`/facebook/cars/${only.fbCarId}`);
        return;
      }
      const count = (st: string) => data.results!.filter((r) => r.status === st).length;
      setFbAddNotice(t("fbAddResult", { created: count("created"), existing: count("existing"), skipped: count("skipped") }));
    } catch {
      setFbAddNotice(t("fbAddFailed"));
    } finally {
      setFbAddBusy(false);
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

  // Клик по заголовку колонки в списке: та же сортировка, что и в селекте —
  // повторный клик по активной колонке меняет направление.
  function sortByHeader(key: string) {
    if (!sortKeys.includes(key as SortKey)) return;
    if (key === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key as SortKey);
      setSortDir("desc");
    }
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
      <div className="card" style={{ padding: 16 }}>
        <EmptyCarsState />
      </div>
    );
  }

  return (
    <div>
      <div className="inv-toolbar">
        <div className="seg" role="tablist">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.value}
              className={"seg-btn" + (statusFilter === tab.value ? " is-active" : "")}
              onClick={() => setStatusFilter(tab.value)}
            >
              {tab.label}
              <span className="seg-count">{statusCounts[tab.value] ?? 0}</span>
            </button>
          ))}
        </div>

        <div className="inv-spacer" />

        <label className="inv-search">
          <Search size={15} className="inv-search-icon" aria-hidden="true" />
          <input
            className="inv-input"
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>

        <button
          type="button"
          className={"inv-btn" + (filtersOpen ? " is-on" : "")}
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
        >
          <SlidersHorizontal size={15} /> {t("filters")}
        </button>

        <div className="seg seg--icons" role="group" aria-label={t("viewLabel")}>
          {([
            ["horizontal", RectangleHorizontal, t("viewHorizontal")],
            ["vertical", LayoutGrid, t("viewVertical")],
            ["list", List, t("viewList")],
          ] as const).map(([value, Icon, label]) => (
            <button
              key={value}
              type="button"
              className={"seg-btn" + (layout === value ? " is-active" : "")}
              onClick={() => changeLayout(value)}
              aria-pressed={layout === value}
              title={label}
              aria-label={label}
            >
              <Icon size={15} />
            </button>
          ))}
        </div>

        <button type="button" className="inv-analysis" onClick={openAnalysis} disabled={selected.size < 1}>
          <Sparkles size={15} />
          {t("analysisButton", { count: selected.size })}
        </button>
        {fbFeatures && selected.size > 0 && (
          <button type="button" className="inv-btn inv-btn--ghost" onClick={() => addToFacebook(Array.from(selected))} disabled={fbAddBusy}>
            {fbAddBusy ? t("fbAdding") : t("fbAddSelected", { count: selected.size })}
          </button>
        )}
        {fbAddNotice && (
          <span className="inv-fb-notice" role="status">
            {fbAddNotice}{" "}
            <Link href="/facebook/cars">{t("fbOpenCars")}</Link>
          </span>
        )}
        {selected.size > 0 && (
          <button type="button" className="inv-btn inv-btn--danger" onClick={deleteSelected}>
            {t("deleteSelected", { count: selected.size })}
          </button>
        )}
        {selected.size > 0 && (
          <button type="button" className="inv-btn inv-btn--ghost" onClick={() => setSelected(new Set())}>
            {t("resetSelection")}
          </button>
        )}
      </div>

      {filtersOpen && (
        <div className="inv-filters">
          <label className="inv-field">
            <span>{t("makeLabel")}</span>
            <select className="inv-select" value={makeFilter} onChange={(e) => setMakeFilter(e.target.value)}>
              <option value="all">{t("makeFilterAll")}</option>
              {makes.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>

          <div className="inv-field">
            <label htmlFor="inv-sort">{t("sortBy")}</label>
            <select id="inv-sort" className="inv-select" value={effectiveSortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}>
              {sortKeys.map((key) => (
                <option key={key} value={key}>{sortLabel(key)}</option>
              ))}
            </select>
            <button
              type="button"
              className="inv-icon-btn"
              onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              title={sortDir === "asc" ? t("sortAsc") : t("sortDesc")}
              aria-label={sortDir === "asc" ? t("sortAsc") : t("sortDesc")}
            >
              {sortDir === "asc" ? <ArrowUpNarrowWide size={15} /> : <ArrowDownWideNarrow size={15} />}
            </button>
          </div>

          <div className="inv-spacer" />

          {/* В виде "список" "Выбрать все" — чекбокс в шапке таблицы (VehicleListHeader). */}
          {layout !== "list" && (
            <label className="inv-check-label">
              <input type="checkbox" className="inv-checkbox" checked={allFilteredSelected} onChange={toggleSelectAll} />
              {t("selectAll")}
            </label>
          )}
        </div>
      )}

      <div
        ref={layout === "list" ? listRef : undefined}
        onScroll={layout === "list" ? updateScrollEdges : undefined}
        className={
          "car-cards car-cards--" + layout +
          (layout === "list" && scrollEdges.scrolled ? " is-scrolled" : "") +
          (layout === "list" && !scrollEdges.atEnd ? " is-not-end" : "") +
          (fbFeatures ? "" : " car-cards--no-demand")
        }
      >
        {layout === "list" && filtered.length > 0 && <VehicleListHeader sortKey={effectiveSortKey} sortDir={sortDir} onSort={sortByHeader} showDemand={fbFeatures}
          allSelected={allFilteredSelected} someSelected={filtered.some((c) => selected.has(c.id))} onToggleAll={toggleSelectAll} />}
        {filtered.map((car) =>
          pendingDeletes.has(car.id) ? (
            <div key={car.id} className="vc-removed">
              <span>{tCard("removed", { title: `${car.year ?? ""} ${car.make ?? ""} ${car.model ?? ""}`.trim() })}</span>
              <button type="button" className="vc-text-link" onClick={() => undoDelete(car.id)}>
                {tCard("undo")}
              </button>
            </div>
          ) : (
            <VehicleCard
              key={car.id}
              car={car}
              price={displayPrice(car, fbPrices)}
              demand={inquiryCounts[car.id] ?? 0}
              heat={heat[car.id] ?? null}
              showDemand={fbFeatures}
              selected={selected.has(car.id)}
              busy={statusUpdatingId === car.id}
              layout={layout}
              onToggleSelect={() => toggleSelect(car.id)}
              onStatusChange={(status) => updateStatus(car.id, status)}
              onFieldSave={(patch) => updateField(car.id, patch)}
              onNotesSave={(notes) => saveNotes(car.id, notes)}
              onPublish={() => setFbModalCarId(car.id)}
              onDelete={() => deleteCar(car.id)}
              onOpenRisk={() => setAnalysisDetailsCarId(car.id)}
              onOpenDemand={() => setDemandCarId(car.id)}
              onOpenAutoCheck={() => setAutoCheckCarId(car.id)}
              onSearchSimilar={() => searchOnFacebookMarketplace(car)}
              onAddToFacebook={fbFeatures ? () => addToFacebook([car.id]) : undefined}
            />
          )
        )}
        {filtered.length === 0 && (
          <p className="inv-empty">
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

      {fbFeatures && demandCarId && (() => {
        const car = cars.find((c) => c.id === demandCarId);
        return car ? (
          <FbDemandModal carId={car.id} title={`${car.year ?? ""} ${car.make ?? ""} ${car.model ?? ""}`.trim()} onClose={() => setDemandCarId(null)} />
        ) : null;
      })()}
    </div>
  );
}
