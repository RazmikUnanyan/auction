"use client";

import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { CarFront, ExternalLink, Loader2, Pause, Play, Plus, Search, Send, Tag } from "lucide-react";
import type { FbCarDto, FbCarListItem } from "@/lib/facebook/cars";
import { FB_CAR_STATUSES, type FbCarStatus } from "@/lib/facebook/constants";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import CarStatusBadge, { carTitle } from "@/components/facebook/CarStatusBadge";
import AddCarDrawer from "@/components/facebook/AddCarDrawer";
import { useFbToast } from "@/components/facebook/FbToast";

type SortKey = "updated" | "price" | "year" | "mileage";
type Defaults = { zip: string; city: string; condition: string };

export default function CarsTable({
    cars,
    setCars,
    defaults,
    adding,
    setAdding,
    onOpenCar,
    onPublish,
}: {
    cars: FbCarListItem[];
    setCars: (update: (list: FbCarListItem[]) => FbCarListItem[]) => void;
    defaults: Defaults;
    adding: boolean;
    setAdding: (v: boolean) => void;
    onOpenCar: (id: string) => void;
    onPublish: (car: FbCarListItem) => void;
}) {
    const t = useTranslations("facebook.cars");
    const format = useFormatter();
    const toast = useFbToast();
    const [query, setQuery] = useState("");
    const [status, setStatus] = useState<FbCarStatus | "all">("all");
    const [sort, setSort] = useState<SortKey>("updated");
    const [busyId, setBusyId] = useState<string | null>(null);

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = cars.filter(
            (c) =>
                (status === "all" || c.status === status) &&
                (!q || [c.vin, c.make, c.model, c.trim, c.year].filter(Boolean).join(" ").toLowerCase().includes(q))
        );
        const num = (v: number | null) => v ?? -1;
        return [...list].sort((a, b) =>
            sort === "updated" ? b.updatedAt.localeCompare(a.updatedAt) : num(b[sort]) - num(a[sort])
        );
    }, [cars, query, status, sort]);

    const counts = useMemo(() => {
        const m = new Map<string, number>();
        for (const c of cars) m.set(c.status, (m.get(c.status) ?? 0) + 1);
        return m;
    }, [cars]);

    async function setCarStatus(car: FbCarListItem, next: FbCarStatus) {
        const prev = car.status;
        setBusyId(car.id);
        setCars((list) => list.map((c) => (c.id === car.id ? { ...c, status: next } : c)));
        try {
            await fbApi(`/cars/${car.id}`, { method: "PATCH", body: { status: next } });
            toast.show(t(`statusChanged.${next}`));
        } catch (e) {
            setCars((list) => list.map((c) => (c.id === car.id ? { ...c, status: prev } : c)));
            toast.show(e instanceof FbApiError ? e.message : t("actionFailed"), "error");
        } finally {
            setBusyId(null);
        }
    }

    function onCreated(car: FbCarDto) {
        setCars((list) => {
            const item: FbCarListItem = { ...car, postsPublished: 0, postsPending: 0, lastPostAt: null };
            return list.some((c) => c.id === car.id) ? list.map((c) => (c.id === car.id ? { ...c, ...car } : c)) : [item, ...list];
        });
    }

    return (
        <div className="fbm-stack">
            <div className="fbm-toolbar">
                <div className="fbm-search">
                    <Search size={15} />
                    <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
                </div>
                <div className="fbm-segment" role="tablist" aria-label={t("statusFilter")}>
                    {(["all", ...FB_CAR_STATUSES] as const).map((s) => (
                        <button key={s} type="button" role="tab" aria-selected={status === s} className={"fbm-segment-item" + (status === s ? " is-active" : "")} onClick={() => setStatus(s)}>
                            {s === "all" ? t("all") : t(`status.${s}`)}
                            <span className="fbm-count">{s === "all" ? cars.length : counts.get(s) ?? 0}</span>
                        </button>
                    ))}
                </div>
                <select className="input fbm-sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label={t("sort")}>
                    {(["updated", "price", "year", "mileage"] as const).map((k) => <option key={k} value={k}>{t(`sortBy.${k}`)}</option>)}
                </select>
                <div className="fbm-spacer" />
                <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
                    <Plus size={16} /> {t("add")}
                </button>
            </div>

            {cars.length === 0 ? (
                <div className="card empty-state">
                    <CarFront size={32} className="empty-state-icon" />
                    <div className="empty-state-title">{t("emptyTitle")}</div>
                    <div className="empty-state-subtitle">{t("emptyText")}</div>
                    <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> {t("add")}</button>
                </div>
            ) : (
                <div className="card table-wrap">
                    <table className="fbm-table">
                        <thead>
                            <tr>
                                <th aria-label={t("col.photo")} />
                                <th>{t("col.car")}</th>
                                <th>VIN</th>
                                <th className="num">{t("col.price")}</th>
                                <th className="num">{t("col.mileage")}</th>
                                <th>{t("col.status")}</th>
                                <th>{t("col.marketplace")}</th>
                                <th className="num">{t("col.groups")}</th>
                                <th>{t("col.lastPost")}</th>
                                <th aria-label={t("col.actions")} />
                            </tr>
                        </thead>
                        <tbody>
                            {visible.map((c) => (
                                <tr key={c.id} className={busyId === c.id ? "is-busy" : undefined} onClick={(e) => {
                                    if ((e.target as HTMLElement).closest("a,button")) return;
                                    onOpenCar(c.id);
                                }}>
                                    <td className="fbm-thumb-cell">
                                        {c.photos[0] ? (
                                            // eslint-disable-next-line @next/next/no-img-element -- Blob URL
                                            <img src={c.photos[0].url} alt="" className="fbm-thumb" loading="lazy" />
                                        ) : (
                                            <div className="fbm-thumb fbm-thumb--empty"><CarFront size={16} /></div>
                                        )}
                                    </td>
                                    <td>
                                        <button type="button" className="fbm-car-link fbm-linkbtn" onClick={() => onOpenCar(c.id)}>{carTitle(c)}</button>
                                        {c.trim && <div className="fbm-muted fbm-small">{c.trim}</div>}
                                    </td>
                                    <td className="fbm-mono fbm-small">{c.vin}</td>
                                    <td className="num">{c.price !== null ? format.number(c.price, { style: "currency", currency: "USD", maximumFractionDigits: 0 }) : "—"}</td>
                                    <td className="num">{c.mileage !== null ? format.number(c.mileage) : "—"}</td>
                                    <td><CarStatusBadge status={c.status} /></td>
                                    <td>
                                        {c.marketplaceUrl ? (
                                            <a href={c.marketplaceUrl} target="_blank" rel="noreferrer" className="fbm-link">{t("view")} <ExternalLink size={12} /></a>
                                        ) : <span className="fbm-muted">—</span>}
                                    </td>
                                    <td className="num" title={t("groupsHint")}>
                                        {c.postsPublished}
                                        {c.postsPending > 0 && <span className="fbm-muted"> +{c.postsPending}</span>}
                                    </td>
                                    <td className="fbm-small">{c.lastPostAt ? format.relativeTime(new Date(c.lastPostAt)) : <span className="fbm-muted">—</span>}</td>
                                    <td className="fbm-row-actions">
                                        {(c.status === "draft" || c.status === "paused" || c.status === "publishing") && !c.marketplaceUrl && (
                                            <button type="button" className={"btn btn-sm " + (c.status === "publishing" ? "btn-ghost" : "btn-primary")} onClick={() => onPublish(c)}>
                                                {c.status === "publishing" ? <Loader2 size={13} className="fbm-spin" /> : <Send size={13} />} {c.status === "publishing" ? t("publishing") : t("publish")}
                                            </button>
                                        )}
                                        {c.status === "listed" && (
                                            <button type="button" className="btn btn-sm btn-ghost" disabled={busyId === c.id} onClick={() => setCarStatus(c, "paused")} title={t("pauseHint")}>
                                                <Pause size={13} /> {t("pause")}
                                            </button>
                                        )}
                                        {c.status === "paused" && c.marketplaceUrl && (
                                            <button type="button" className="btn btn-sm btn-ghost" disabled={busyId === c.id} onClick={() => setCarStatus(c, "listed")}>
                                                <Play size={13} /> {t("resume")}
                                            </button>
                                        )}
                                        {c.status !== "sold" && c.status !== "publishing" && (
                                            <button type="button" className="btn btn-sm btn-ghost" disabled={busyId === c.id} onClick={() => setCarStatus(c, "sold")}>
                                                <Tag size={13} /> {t("markSold")}
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                            {visible.length === 0 && (
                                <tr><td colSpan={10} className="fbm-muted fbm-empty-line">{t("noMatches")}</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {adding && <AddCarDrawer defaults={defaults} onClose={() => setAdding(false)} onCreated={onCreated} onOpenCar={(id) => { setAdding(false); onOpenCar(id); }} onRemoved={(id) => setCars((list) => list.filter((c) => c.id !== id))} />}
        </div>
    );
}
