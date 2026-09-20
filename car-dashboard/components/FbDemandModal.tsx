"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Data = { prices: { price: number; at: string; source: string }[]; inquiries: string[]; clicks: { at: string; clicks: number }[] };
type Day = { key: string; label: string; price: number | null; changed: boolean; convs: number; clicks: number };
type Metric = "clicks" | "convs";

const DAY = 86400000;
const MAX_DAYS = 120;
// Одинаковые поля/ширина оси у обоих графиков — чтобы даты совпадали по вертикали.
const MARGIN = { top: 8, right: 12, bottom: 0, left: 0 };
const Y_WIDTH = 56;
// Цвет следует за измерением: цена — primary, диалоги — accent (см. globals.css).
const PRICE_COLOR = "var(--primary)";
const CONV_COLOR = "var(--accent)";
const CLICK_COLOR = "#0d9488";
const GRID = "var(--border)";
const TICK = { fontSize: 11, fill: "var(--text-muted)" };

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

// "N clicks on listing" — скользящее окно за 14 дней, поэтому берём только
// ПРИРОСТ между снимками (уменьшение из-за выпадения старых дней игнорируем) и
// строим накопленную кусочно-линейную функцию. Клики за период = cum(to) - cum(from).
// Всё, что было до первого снимка, неизвестно и не учитывается.
function cumulativeClicks(snaps: Data["clicks"]): (t: number) => number {
  const pts: { t: number; c: number }[] = [];
  let acc = 0;
  let prev: number | null = null;
  for (const s of snaps) {
    acc += prev === null ? 0 : Math.max(0, s.clicks - prev);
    prev = s.clicks;
    pts.push({ t: +new Date(s.at), c: acc });
  }
  return (t) => {
    if (!pts.length) return 0;
    if (t <= pts[0].t) return pts[0].c;
    const last = pts[pts.length - 1];
    if (t >= last.t) return last.c;
    for (let i = 1; i < pts.length; i++) {
      if (t <= pts[i].t) {
        const a = pts[i - 1];
        const b = pts[i];
        return a.c + (b.c - a.c) * ((t - a.t) / (b.t - a.t || 1));
      }
    }
    return last.c;
  };
}

function buildDays(data: Data, locale: string): Day[] {
  const times = [...data.prices.map((p) => +new Date(p.at)), ...data.inquiries.map((i) => +new Date(i)), ...data.clicks.map((c) => +new Date(c.at))];
  if (!times.length) return [];
  const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; };
  const today = startOfDay(Date.now());
  const start = Math.max(startOfDay(Math.min(...times)), today - (MAX_DAYS - 1) * DAY);

  const convByDay = new Map<string, number>();
  for (const i of data.inquiries) convByDay.set(dayKey(new Date(i)), (convByDay.get(dayKey(new Date(i))) ?? 0) + 1);

  const cum = cumulativeClicks(data.clicks);
  const days: Day[] = [];
  let prev: number | null = null;
  for (let t = start; t <= today; t += DAY) {
    const d = new Date(t);
    const endOfDay = t + DAY - 1;
    // Цена на конец дня = последний снимок не позже этого момента (ступенька держится до следующего изменения).
    let price: number | null = null;
    for (const p of data.prices) if (+new Date(p.at) <= endOfDay) price = p.price;
    days.push({
      key: dayKey(d),
      label: d.toLocaleDateString(locale, { month: "short", day: "numeric" }),
      price,
      changed: price !== null && price !== prev,
      convs: convByDay.get(dayKey(d)) ?? 0,
      clicks: Math.round((cum(t + DAY) - cum(t)) * 10) / 10,
    });
    prev = price;
  }
  return days;
}

// Периоды постоянной цены — для сравнения "сколько диалогов в день при каждой цене".
function buildPeriods(data: Data) {
  const cum = cumulativeClicks(data.clicks);
  return data.prices.map((p, i) => {
    const from = +new Date(p.at);
    const to = data.prices[i + 1] ? +new Date(data.prices[i + 1].at) : Date.now();
    const days = Math.max(1, Math.round((to - from) / DAY));
    const convs = data.inquiries.filter((x) => +new Date(x) >= from && +new Date(x) < to).length;
    const clicks = cum(to) - cum(from);
    return { price: p.price, from, days, convs, perDay: convs / days, clicks, clicksPerDay: clicks / days };
  });
}

function ChartTooltip({ active, payload, label, format, name }: {
  active?: boolean; payload?: { value?: number | null }[]; label?: string; format: (n: number) => string; name: string;
}) {
  const v = payload?.[0]?.value;
  if (!active || v === undefined || v === null) return null;
  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, padding: "6px 10px", fontSize: 12, boxShadow: "var(--shadow-md)" }}>
      <div style={{ color: "var(--text-muted)" }}>{label}</div>
      <div><b>{format(v)}</b> {name}</div>
    </div>
  );
}

export default function FbDemandModal({ carId, title, onClose }: { carId: string; title: string; onClose: () => void }) {
  const t = useTranslations("fbDemand");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  const [metric, setMetric] = useState<Metric | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/cars/${carId}/fb-demand`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Data) => { if (!cancelled) { setData(d); setError(false); } })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [carId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const days = useMemo(() => (data ? buildDays(data, locale) : []), [data, locale]);
  const periods = useMemo(() => (data ? buildPeriods(data) : []), [data]);
  // Клики доступны, когда есть хотя бы два снимка (нужен прирост).
  const hasClicks = (data?.clicks.length ?? 0) >= 2;
  const active: Metric = metric ?? (hasClicks ? "clicks" : "convs");
  // Зависимость цена -> спрос: по периодам постоянной цены, от дорогих к дешёвым.
  const byPrice = useMemo(
    () => [...periods].sort((a, b) => b.price - a.price).map((p, i) => ({ key: i, label: usd(p.price), perDay: Math.round((active === "clicks" ? p.clicksPerDay : p.perDay) * 10) / 10 })),
    [periods, active]
  );
  // Вывод по последнему изменению цены: как изменился темп выбранного показателя в день.
  const insight = useMemo(() => {
    if (periods.length < 2) return null;
    const before = periods[periods.length - 2];
    const after = periods[periods.length - 1];
    const b = active === "clicks" ? before.clicksPerDay : before.perDay;
    const a = active === "clicks" ? after.clicksPerDay : after.perDay;
    const pct = b > 0 ? Math.round(((a - b) / b) * 100) : null;
    return {
      from: usd(before.price), to: usd(after.price),
      before: b.toFixed(1), after: a.toFixed(1),
      pct: pct === null ? "" : ` (${pct > 0 ? "+" : ""}${pct}%)`,
      down: after.price < before.price,
      thin: after.days < 2,
    };
  }, [periods, active]);
  const hasPrice = !!data && data.prices.length > 0;
  const currentPrice = hasPrice ? data!.prices[data!.prices.length - 1].price : null;

  const xAxis = <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={24} />;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{t("modalTitle")}</div>
            <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{title}</div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label={tCommon("cancel")}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {error && <p style={{ color: "var(--danger-text)", fontSize: 13 }}>{t("loadError")}</p>}
          {!data && !error && <p style={{ fontSize: 13, color: "var(--text-muted)" }}>…</p>}

          {data && days.length === 0 && <p style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("noData")}</p>}

          {data && days.length > 0 && (
            <>
              {insight && (
                <div style={{ padding: "8px 12px", borderRadius: 8, background: "var(--primary-soft)", fontSize: 13, marginBottom: 12 }}>
                  <b>{insight.down ? t("insightDown", { from: insight.from, to: insight.to }) : t("insightUp", { from: insight.from, to: insight.to })}</b>{" "}
                  {t(active === "clicks" ? "insightRateClicks" : "insightRate", { before: insight.before, after: insight.after, pct: insight.pct })}
                  {insight.thin && <span style={{ color: "var(--text-muted)" }}> · {t("insightThin")}</span>}
                </div>
              )}

              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
                {t("priceChart")}
                {currentPrice !== null && <span style={{ fontWeight: 400, color: "var(--text-muted)" }}> · {t("current", { price: usd(currentPrice) })}</span>}
              </div>
              {hasPrice ? (
                <div role="img" aria-label={t("priceChart")}>
                  <ResponsiveContainer width="100%" height={170}>
                    <LineChart data={days} syncId="fbDemand" margin={MARGIN}>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      {xAxis}
                      <YAxis width={Y_WIDTH} tick={TICK} tickLine={false} axisLine={false} tickFormatter={usd} domain={["auto", "auto"]} />
                      <Tooltip content={<ChartTooltip format={usd} name="" />} />
                      <Line
                        type="stepAfter"
                        dataKey="price"
                        stroke={PRICE_COLOR}
                        strokeWidth={2}
                        connectNulls={false}
                        isAnimationActive={false}
                        // Маркер только там, где цена сменилась — по нему видно момент снижения.
                        dot={(p: { cx?: number; cy?: number; index?: number; payload?: Day }) =>
                          p.payload?.changed && p.cx !== undefined && p.cy !== undefined ? (
                            <circle key={p.index} cx={p.cx} cy={p.cy} r={4.5} fill={PRICE_COLOR} stroke="var(--surface)" strokeWidth={2} />
                          ) : (
                            <g key={p.index} />
                          )
                        }
                        activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "4px 0 12px" }}>{t("noPrice")}</p>
              )}

              {hasClicks && (
                <>
                  <div style={{ fontSize: 13, fontWeight: 600, margin: "12px 0 4px" }}>{t("clicksChart")}</div>
                  <div role="img" aria-label={t("clicksChart")}>
                    <ResponsiveContainer width="100%" height={150}>
                      <BarChart data={days} syncId="fbDemand" margin={MARGIN}>
                        <CartesianGrid stroke={GRID} vertical={false} />
                        {xAxis}
                        <YAxis width={Y_WIDTH} tick={TICK} tickLine={false} axisLine={false} allowDecimals={false} />
                        <Tooltip cursor={{ fill: "var(--neutral-bg)" }} content={<ChartTooltip format={(n) => n.toFixed(1)} name={t("clicksUnit")} />} />
                        <Bar dataKey="clicks" fill={CLICK_COLOR} radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}

              <div style={{ fontSize: 13, fontWeight: 600, margin: "12px 0 4px" }}>{t("convChart")}</div>
              <div role="img" aria-label={t("convChart")}>
                <ResponsiveContainer width="100%" height={150}>
                  <BarChart data={days} syncId="fbDemand" margin={MARGIN}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    {xAxis}
                    <YAxis width={Y_WIDTH} tick={TICK} tickLine={false} axisLine={false} allowDecimals={false} />
                    <Tooltip cursor={{ fill: "var(--neutral-bg)" }} content={<ChartTooltip format={(n) => String(n)} name={t("convUnit")} />} />
                    <Bar dataKey="convs" fill={CONV_COLOR} radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {byPrice.length > 1 && (
                <>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", margin: "16px 0 4px" }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{t(active === "clicks" ? "byPriceClicks" : "byPriceChart")}</div>
                    {hasClicks && (
                      <div style={{ display: "flex", gap: 4 }}>
                        <button className={"tab-btn" + (active === "clicks" ? " active" : "")} onClick={() => setMetric("clicks")}>{t("metricClicks")}</button>
                        <button className={"tab-btn" + (active === "convs" ? " active" : "")} onClick={() => setMetric("convs")}>{t("metricConvs")}</button>
                      </div>
                    )}
                  </div>
                  <div role="img" aria-label={t(active === "clicks" ? "byPriceClicks" : "byPriceChart")}>
                    <ResponsiveContainer width="100%" height={150}>
                      <BarChart data={byPrice} margin={MARGIN}>
                        <CartesianGrid stroke={GRID} vertical={false} />
                        <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
                        <YAxis width={Y_WIDTH} tick={TICK} tickLine={false} axisLine={false} allowDecimals />
                        <Tooltip cursor={{ fill: "var(--neutral-bg)" }} content={<ChartTooltip format={(n) => n.toFixed(1)} name={t(active === "clicks" ? "clicksPerDayUnit" : "perDayUnit")} />} />
                        <Bar dataKey="perDay" fill={active === "clicks" ? CLICK_COLOR : CONV_COLOR} radius={[3, 3, 0, 0]} maxBarSize={48} isAnimationActive={false} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}

              {periods.length > 0 && (
                <>
                  <div style={{ fontSize: 13, fontWeight: 600, margin: "16px 0 6px" }}>{t("periodsTitle")}</div>
                  <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ color: "var(--text-muted)", textAlign: "left" }}>
                        <th style={{ fontWeight: 500, padding: "4px 0" }}>{t("colFrom")}</th>
                        <th style={{ fontWeight: 500 }}>{t("colPrice")}</th>
                        <th style={{ fontWeight: 500 }}>{t("colDays")}</th>
                        {hasClicks && <th style={{ fontWeight: 500 }}>{t("colClicks")}</th>}
                        {hasClicks && <th style={{ fontWeight: 500 }}>{t("colClicksPerDay")}</th>}
                        <th style={{ fontWeight: 500 }}>{t("colConvs")}</th>
                        <th style={{ fontWeight: 500 }}>{t("colPerDay")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {periods.map((p) => (
                        <tr key={p.from} style={{ borderTop: "1px solid var(--border)" }}>
                          <td style={{ padding: "6px 0" }}>{new Date(p.from).toLocaleDateString(locale, { month: "short", day: "numeric" })}</td>
                          <td><b>{usd(p.price)}</b></td>
                          <td>{p.days}</td>
                          {hasClicks && <td>{Math.round(p.clicks)}</td>}
                          {hasClicks && <td>{p.clicksPerDay.toFixed(1)}</td>}
                          <td>{p.convs}</td>
                          <td>{p.perDay.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
              <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "12px 0 0" }}>{t("note")}</p>
            </>
          )}
        </div>

      </div>
    </div>
  );
}
