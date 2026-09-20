"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Data = { prices: { price: number; at: string; source: string }[]; inquiries: string[] };
type Day = { key: string; label: string; price: number | null; changed: boolean; convs: number };

const DAY = 86400000;
const MAX_DAYS = 120;
// Одинаковые поля/ширина оси у обоих графиков — чтобы даты совпадали по вертикали.
const MARGIN = { top: 8, right: 12, bottom: 0, left: 0 };
const Y_WIDTH = 56;
// Цвет следует за измерением: цена — primary, диалоги — accent (см. globals.css).
const PRICE_COLOR = "var(--primary)";
const CONV_COLOR = "var(--accent)";
const GRID = "var(--border)";
const TICK = { fontSize: 11, fill: "var(--text-muted)" };

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

function buildDays(data: Data, locale: string): Day[] {
  const times = [...data.prices.map((p) => +new Date(p.at)), ...data.inquiries.map((i) => +new Date(i))];
  if (!times.length) return [];
  const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; };
  const today = startOfDay(Date.now());
  const start = Math.max(startOfDay(Math.min(...times)), today - (MAX_DAYS - 1) * DAY);

  const convByDay = new Map<string, number>();
  for (const i of data.inquiries) convByDay.set(dayKey(new Date(i)), (convByDay.get(dayKey(new Date(i))) ?? 0) + 1);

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
    });
    prev = price;
  }
  return days;
}

// Периоды постоянной цены — для сравнения "сколько диалогов в день при каждой цене".
function buildPeriods(data: Data) {
  return data.prices.map((p, i) => {
    const from = +new Date(p.at);
    const to = data.prices[i + 1] ? +new Date(data.prices[i + 1].at) : Date.now();
    const days = Math.max(1, Math.round((to - from) / DAY));
    const convs = data.inquiries.filter((x) => +new Date(x) >= from && +new Date(x) < to).length;
    return { price: p.price, from, days, convs, perDay: convs / days };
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
  const [priceInput, setPriceInput] = useState("");
  const [saving, setSaving] = useState(false);

  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/cars/${carId}/fb-demand`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Data) => { if (!cancelled) { setData(d); setError(false); } })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [carId, reloadTick]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const days = useMemo(() => (data ? buildDays(data, locale) : []), [data, locale]);
  const periods = useMemo(() => (data ? buildPeriods(data) : []), [data]);
  // Зависимость цена -> спрос: по периодам постоянной цены, от дорогих к дешёвым.
  const byPrice = useMemo(
    () => [...periods].sort((a, b) => b.price - a.price).map((p, i) => ({ key: i, label: usd(p.price), perDay: Math.round(p.perDay * 10) / 10, days: p.days, convs: p.convs })),
    [periods]
  );
  // Вывод по последнему изменению цены: как изменился темп диалогов в день.
  const insight = useMemo(() => {
    if (periods.length < 2) return null;
    const before = periods[periods.length - 2];
    const after = periods[periods.length - 1];
    const pct = before.perDay > 0 ? Math.round(((after.perDay - before.perDay) / before.perDay) * 100) : null;
    return {
      from: usd(before.price), to: usd(after.price),
      before: before.perDay.toFixed(1), after: after.perDay.toFixed(1),
      pct: pct === null ? "" : ` (${pct > 0 ? "+" : ""}${pct}%)`,
      down: after.price < before.price,
      thin: after.days < 2,
    };
  }, [periods]);
  const hasPrice = !!data && data.prices.length > 0;
  const currentPrice = hasPrice ? data!.prices[data!.prices.length - 1].price : null;

  async function savePrice() {
    if (!priceInput.trim()) return;
    setSaving(true);
    try {
      await fetch(`/api/cars/${carId}/fb-price`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price: priceInput }),
      });
      setPriceInput("");
      setReloadTick((n) => n + 1);
    } finally {
      setSaving(false);
    }
  }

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
                  {t("insightRate", { before: insight.before, after: insight.after, pct: insight.pct })}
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
                  <div style={{ fontSize: 13, fontWeight: 600, margin: "16px 0 4px" }}>{t("byPriceChart")}</div>
                  <div role="img" aria-label={t("byPriceChart")}>
                    <ResponsiveContainer width="100%" height={150}>
                      <BarChart data={byPrice} margin={MARGIN}>
                        <CartesianGrid stroke={GRID} vertical={false} />
                        <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
                        <YAxis width={Y_WIDTH} tick={TICK} tickLine={false} axisLine={false} allowDecimals />
                        <Tooltip cursor={{ fill: "var(--neutral-bg)" }} content={<ChartTooltip format={(n) => n.toFixed(1)} name={t("perDayUnit")} />} />
                        <Bar dataKey="perDay" fill={CONV_COLOR} radius={[3, 3, 0, 0]} maxBarSize={48} isAnimationActive={false} />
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

        <div className="modal-footer" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
            {t("setPrice")}
            <input
              className="input"
              inputMode="numeric"
              placeholder="12500"
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") savePrice(); }}
              style={{ width: 110 }}
            />
          </label>
          <button className="btn btn-primary btn-sm" onClick={savePrice} disabled={saving || !priceInput.trim()}>
            {t("savePrice")}
          </button>
        </div>
      </div>
    </div>
  );
}
