"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

// Шкала цен в карточке машины (VehicleCard): MMR, окно ставки (мин → макс)
// и цена в одном масштабе — видно, где ставка относительно рынка и цены.
// Рисуется только когда есть и цена, и макс. ставка.

type Marker = {
  key: "mmr" | "min" | "mmrMin" | "max" | "price";
  value: number;
  label: string;
  content: ReactNode;
  // Вторичные подписи прячем, если им не хватает места.
  secondary?: boolean;
  accent?: boolean;
};

const LABEL_GAP = 90; // минимум между центрами подписей, px
const LABEL_HALF = 45; // половина ширины подписи — чтобы не вылезала за край

function money(v: number): string {
  return `$${Math.round(v).toLocaleString()}`;
}

function finite(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

// Раскладка подписей в пикселях: не ближе LABEL_GAP друг к другу и в пределах
// шкалы. Если всё равно тесно — прячем вторичные (отдельные MMR / мин. ставку).
function layoutLabels(xs: number[], width: number): number[] | null {
  const lo = LABEL_HALF;
  const hi = width - LABEL_HALF;
  if (!xs.length) return xs;
  const out = xs.map((x) => Math.min(Math.max(x, lo), hi));
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1] + LABEL_GAP);
  out[out.length - 1] = Math.min(out[out.length - 1], hi);
  for (let i = out.length - 2; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] - LABEL_GAP);
  return out[0] >= lo - 0.5 ? out : null;
}

export default function PriceLadder({
  mmr,
  minBid,
  maxBid,
  price,
  mmrContent,
}: {
  mmr: number | null;
  minBid: number | null;
  maxBid: number | null;
  price: number | null;
  mmrContent: ReactNode; // значение MMR (в карточке — редактируемое по клику)
}) {
  const t = useTranslations("vehicleCard");
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const visible = finite(price) && finite(maxBid);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  if (!finite(price) || !finite(maxBid)) return null;
  const windowMin = finite(minBid) ? minBid : finite(mmr) ? mmr : maxBid;

  const lowest = Math.min(...[mmr, minBid, maxBid].filter(finite));
  const highest = Math.max(...[price, maxBid, mmr].filter(finite));
  const lo = Math.floor((lowest * 0.85) / 500) * 500;
  const hi = Math.ceil((highest * 1.035) / 500) * 500;
  if (hi <= lo) return null;
  const pct = (v: number) => ((v - lo) / (hi - lo)) * 100;

  const markers: Marker[] = [];
  if (finite(mmr) && finite(minBid) && Math.round(mmr) === Math.round(minBid)) {
    markers.push({ key: "mmrMin", value: minBid, label: `${t("mmr")} · ${t("minBid")}`, content: mmrContent });
  } else {
    if (finite(mmr)) markers.push({ key: "mmr", value: mmr, label: t("mmr"), content: mmrContent, secondary: true });
    if (finite(minBid)) markers.push({ key: "min", value: minBid, label: t("minBid"), content: money(minBid), secondary: true });
  }
  markers.push({ key: "max", value: maxBid, label: t("maxBid"), content: money(maxBid), accent: true });
  markers.push({ key: "price", value: price, label: t("price"), content: money(price) });
  markers.sort((a, b) => a.value - b.value);

  // Позиции подписей: по измеренной ширине — с разводкой; до измерения — по процентам.
  let shown = markers;
  let xs: number[] | null = null;
  if (width) {
    xs = layoutLabels(shown.map((m) => (pct(m.value) / 100) * width), width);
    if (!xs) {
      shown = markers.filter((m) => !m.secondary);
      xs = layoutLabels(shown.map((m) => (pct(m.value) / 100) * width), width);
    }
  }

  const windowLeft = pct(windowMin);
  const windowWidth = Math.max(pct(maxBid) - windowLeft, 0);

  return (
    <div className="pl" ref={ref}>
      <div className="pl-window-label" style={{ left: `${windowLeft + windowWidth / 2}%` }}>
        {t("bidWindow")}
      </div>
      <div className="pl-track" />
      <div className="pl-window" style={{ left: `${windowLeft}%`, width: `${windowWidth}%` }} />
      {markers.map((m) => (
        <div key={m.key} className={"pl-marker" + (m.accent ? " pl-marker--accent" : "")} style={{ left: `${pct(m.value)}%` }} />
      ))}
      {shown.map((m, i) => {
        const p = pct(m.value);
        // До измерения ширины: у краёв (меньше 6% / больше 94%) прижимаем к краю.
        const style = xs
          ? { left: `${xs[i]}px` }
          : p < 6
            ? { left: 0, transform: "none", textAlign: "left" as const }
            : p > 94
              ? { left: "auto", right: 0, transform: "none", textAlign: "right" as const }
              : { left: `${p}%` };
        return (
          <div key={m.key} className={"pl-label" + (m.accent ? " pl-label--accent" : "")} style={style}>
            <div className="pl-label-name">{m.label}</div>
            <div className="pl-label-value">{m.content}</div>
          </div>
        );
      })}
    </div>
  );
}
