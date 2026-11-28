"use client";

import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { CarFront, Plus, Search } from "lucide-react";
import type { FbCarDto, FbCarListItem } from "@/lib/facebook/cars";
import { carTitle } from "@/components/facebook/CarStatusBadge";
import AddCarDrawer from "@/components/facebook/AddCarDrawer";

type Defaults = { zip: string; city: string; condition: string };

// Cars panel (redesign v2): search + Add car, then Car / Price / Status /
// Group posts. A row opens the car drawer, where every action lives.
export default function CarsTable({
    cars,
    setCars,
    defaults,
    adding,
    setAdding,
    onOpenCar,
}: {
    cars: FbCarListItem[];
    setCars: (update: (list: FbCarListItem[]) => FbCarListItem[]) => void;
    defaults: Defaults;
    adding: boolean;
    setAdding: (v: boolean) => void;
    onOpenCar: (id: string) => void;
}) {
    const t = useTranslations("facebook.cars");
    const tStatus = useTranslations("facebook.carStatus");
    const format = useFormatter();
    const [query, setQuery] = useState("");

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        return cars.filter((c) => !q || [c.vin, c.make, c.model, c.trim, c.year].filter(Boolean).join(" ").toLowerCase().includes(q));
    }, [cars, query]);

    function onCreated(car: FbCarDto) {
        setCars((list) => {
            const item: FbCarListItem = { ...car, postsPublished: 0, postsPending: 0, lastPostAt: null };
            return list.some((c) => c.id === car.id) ? list.map((c) => (c.id === car.id ? { ...c, ...car } : c)) : [item, ...list];
        });
    }

    return (
        <section className="fbv-panel" aria-label={t("panelLabel")}>
            <div className="fbv-toolbar">
                <div className="inv-search fbv-inv-search">
                    <Search size={15} className="inv-search-icon" aria-hidden />
                    <input className="inv-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
                </div>
                <div className="inv-spacer" />
                <button type="button" className="inv-analysis" onClick={() => setAdding(true)}>
                    <Plus size={15} /> {t("add")}
                </button>
            </div>

            {cars.length === 0 ? (
                <div className="fbv-empty">
                    <CarFront size={28} aria-hidden />
                    <strong>{t("emptyTitle")}</strong>
                    <span>{t("emptyText")}</span>
                    <button type="button" className="inv-analysis" onClick={() => setAdding(true)}><Plus size={15} /> {t("add")}</button>
                </div>
            ) : (
                <div className="fbv-table-wrap">
                    <table className="fbv-table fbv-table--cars">
                        <colgroup>
                            <col />
                            <col style={{ width: 120 }} />
                            <col style={{ width: 150 }} />
                            <col style={{ width: 120 }} />
                        </colgroup>
                        <thead>
                            <tr>
                                <th scope="col">{t("col.car")}</th>
                                <th scope="col" className="num">{t("col.price")}</th>
                                <th scope="col">{t("col.status")}</th>
                                <th scope="col" className="num">{t("col.groups")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {visible.map((c) => (
                                <tr
                                    key={c.id}
                                    className="fbv-row"
                                    tabIndex={0}
                                    aria-label={t("openCar", { car: carTitle(c, true) })}
                                    onClick={() => onOpenCar(c.id)}
                                    onKeyDown={(e) => {
                                        if (e.target !== e.currentTarget) return;
                                        if (e.key === "Enter" || e.key === " ") {
                                            e.preventDefault();
                                            onOpenCar(c.id);
                                        }
                                    }}
                                >
                                    <td>
                                        <div className="fbv-car">
                                            {c.photos[0] ? (
                                                // eslint-disable-next-line @next/next/no-img-element -- Blob URL
                                                <img src={c.photos[0].url} alt="" className="fbv-thumb" loading="lazy" />
                                            ) : (
                                                <div className="fbv-thumb" aria-hidden><CarFront size={16} /></div>
                                            )}
                                            <div className="fbv-car-text">
                                                <div className="fbv-car-title">{carTitle(c, true)}</div>
                                                <div className="fbv-vin">{c.vin}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="num fbv-td-price">
                                        {c.price !== null ? (
                                            <strong>{format.number(c.price, { style: "currency", currency: "USD", maximumFractionDigits: 0 })}</strong>
                                        ) : (
                                            <button type="button" className="fbv-linkbtn" tabIndex={-1} onClick={(e) => { e.stopPropagation(); onOpenCar(c.id); }}>{t("addPrice")}</button>
                                        )}
                                    </td>
                                    <td className="fbv-td-status">
                                        <span className="fbv-status"><span className={`fbv-dot fbv-dot--${c.status}`} aria-hidden />{tStatus(c.status)}</span>
                                    </td>
                                    <td className="num fbv-muted-cell fbv-td-posts" title={t("groupsHint")}>
                                        {c.postsPublished + c.postsPending === 0 ? "—" : c.postsPending ? `${c.postsPublished} / ${c.postsPublished + c.postsPending}` : c.postsPublished}
                                    </td>
                                </tr>
                            ))}
                            {visible.length === 0 && (
                                <tr><td colSpan={4} className="fbv-muted-cell">{t("noMatches")}</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {adding && (
                <AddCarDrawer
                    defaults={defaults}
                    onClose={() => setAdding(false)}
                    onCreated={onCreated}
                    onOpenCar={(id) => { setAdding(false); onOpenCar(id); }}
                    onRemoved={(id) => setCars((list) => list.filter((c) => c.id !== id))}
                />
            )}
        </section>
    );
}
