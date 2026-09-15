"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronUp, ChevronDown } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";

const STATUS_LABELS: Record<string, string> = {
  new: "Новая",
  listed: "Опубликована",
  sold: "Продана",
};

type SortKey = "createdAt" | "year" | "mileage" | "price" | "mmr" | "make";
type SortDir = "asc" | "desc";

function toNumber(value: string | null | undefined): number {
  if (!value) return NaN;
  const n = Number(String(value).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : NaN;
}

export default function CarTable({ cars }: { cars: CarWithParsed[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortKey, setSortKey] = useState<SortKey>("createdAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const router = useRouter();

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
      const numericKeys: SortKey[] = ["year", "mileage", "price", "mmr"];
      if (numericKeys.includes(sortKey)) {
        const av = toNumber(a[sortKey] as string | null | undefined);
        const bv = toNumber(b[sortKey] as string | null | undefined);
        // Пустые значения всегда уходят в конец списка, независимо от направления сортировки.
        if (Number.isNaN(av) && Number.isNaN(bv)) return 0;
        if (Number.isNaN(av)) return 1;
        if (Number.isNaN(bv)) return -1;
        return sortDir === "asc" ? av - bv : bv - av;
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
  }, [cars, search, statusFilter, makeFilter, sortKey, sortDir]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  }

  function sortArrow(key: SortKey) {
    if (sortKey !== key) return null;
    return sortDir === "asc" ? <ChevronUp size={12} /> : <ChevronDown size={12} />;
  }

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

  function openCompare() {
    if (selected.size < 2) return;
    router.push(`/analysis?ids=${Array.from(selected).join(",")}`);
  }
  async function deleteCar(id: string) {
    if (!confirm("Удалить эту машину из списка?")) return;
    await fetch(`/api/cars/${id}`, { method: "DELETE" });
    router.refresh();
  }

  async function deleteSelected() {
    if (selected.size === 0) return;
    if (!confirm(`Удалить ${selected.size} машин(ы) из списка?`)) return;
    await Promise.all(Array.from(selected).map((id) => fetch(`/api/cars/${id}`, { method: "DELETE" })));
    setSelected(new Set());
    router.refresh();
  }

  function publishToFacebook(car: CarWithParsed) {
    const apiBase = window.location.origin;
    const url = `https://www.facebook.com/marketplace/create/vehicle?fillFromApp=${car.id}&apiBase=${encodeURIComponent(apiBase)}`;
    window.open(url, "_blank");
  }

  if (!cars.length) {
    return (
      <p style={{ color: "var(--text-muted)", fontSize: 14, padding: 8 }}>
        Машин пока нет. Собери их через расширение Auction → FB Marketplace прямо со страницы аукциона.
      </p>
    );
  }

  return (
    <div>
      <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap", alignItems: "center" }}>
        <input
          className="input"
          style={{ maxWidth: 240 }}
          placeholder="Поиск: VIN, марка, модель..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" style={{ maxWidth: 160 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">Все статусы</option>
          <option value="new">Новые</option>
          <option value="listed">Опубликованные</option>
          <option value="sold">Проданные</option>
        </select>
        <select className="select" style={{ maxWidth: 160 }} value={makeFilter} onChange={(e) => setMakeFilter(e.target.value)}>
          <option value="all">Все марки</option>
          {makes.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>

        <div style={{ flex: 1 }} />

        <button
          className="btn btn-outline btn-sm"
          onClick={openCompare}
          disabled={selected.size < 2}
        >
          Сравнить ({selected.size})
        </button>
        {selected.size > 0 && (
          <button className="btn btn-outline btn-sm" onClick={deleteSelected} style={{ color: "var(--danger-text)" }}>
            Удалить выбранные ({selected.size})
          </button>
        )}
        {selected.size > 0 && (
          <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>
            Сбросить
          </button>
        )}
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ cursor: "default" }}>
                <input type="checkbox" checked={allFilteredSelected} onChange={toggleSelectAll} />
              </th>
              <th style={{ cursor: "default" }}></th>
              <th onClick={() => toggleSort("make")}>Машина <span className="sort-arrow">{sortArrow("make")}</span></th>
              <th style={{ cursor: "default" }}>VIN</th>
              <th onClick={() => toggleSort("year")}>Год <span className="sort-arrow">{sortArrow("year")}</span></th>
              <th onClick={() => toggleSort("mileage")}>Пробег <span className="sort-arrow">{sortArrow("mileage")}</span></th>
              <th onClick={() => toggleSort("mmr")}>MMR <span className="sort-arrow">{sortArrow("mmr")}</span></th>
              <th onClick={() => toggleSort("price")}>Цена <span className="sort-arrow">{sortArrow("price")}</span></th>
              <th style={{ cursor: "default" }}>Статус</th>
              <th style={{ cursor: "default" }}></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((car) => (
              <tr key={car.id}>
                <td>
                  <input type="checkbox" checked={selected.has(car.id)} onChange={() => toggleSelect(car.id)} />
                </td>
                <td>
                  {car.images[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={car.images[0]} alt="" className="thumb" />
                  ) : (
                    <div className="thumb" style={{ background: "var(--neutral-bg)" }} />
                  )}
                </td>
                <td>
                  <Link href={`/cars/${car.id}`} className="link">
                    {car.year} {car.make} {car.model}
                  </Link>
                  {car.trim && <div style={{ color: "var(--text-muted)", fontSize: 12 }}>{car.trim}</div>}
                </td>
                <td className="mono">{car.vin || "—"}</td>
                <td>{car.year || "—"}</td>
                <td>{car.mileage ? `${Number(car.mileage).toLocaleString()} mi` : "—"}</td>
                <td>{car.mmr ? `$${Number(toNumber(car.mmr)).toLocaleString()}` : "—"}</td>
                <td>{car.price ? `$${Number(toNumber(car.price)).toLocaleString()}` : "—"}</td>
                <td>
                  <span className={
                    "badge " + (car.status === "listed" ? "badge-success" : car.status === "sold" ? "badge-danger" : "badge-neutral")
                  }>
                    {STATUS_LABELS[car.status] ?? car.status}
                  </span>
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn btn-accent btn-sm" style={{ marginRight: 6 }} onClick={() => publishToFacebook(car)}>
                    В Facebook
                  </button>
                  <button className="btn btn-outline btn-sm" onClick={() => deleteCar(car.id)}>
                    Удалить
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <p style={{ color: "var(--text-muted)", fontSize: 14, padding: 16, textAlign: "center" }}>
            Ничего не найдено по этим фильтрам.
          </p>
        )}
      </div>
    </div>
  );
}
