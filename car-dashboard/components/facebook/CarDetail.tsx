"use client";

import { Link, useRouter } from "@/i18n/navigation";
import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ArrowLeft, ExternalLink, Pause, Play, Send, Tag, Trash2 } from "lucide-react";
import type { FbCarDto, FbPhotoDto } from "@/lib/facebook/cars";
import type { FbCarStatus } from "@/lib/facebook/constants";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import CarStatusBadge, { carTitle } from "@/components/facebook/CarStatusBadge";
import CarFields from "@/components/facebook/CarFields";
import PhotoManager from "@/components/facebook/PhotoManager";
import DescriptionEditor from "@/components/facebook/DescriptionEditor";
import { formFromCar, isDirty, toPayload, type CarFormValues } from "@/components/facebook/carForm";
import { useFbToast } from "@/components/facebook/FbToast";

export type CarPostRow = {
    id: string;
    groupName: string;
    groupUrl: string;
    status: "published" | "pending_moderation" | "failed";
    postUrl: string | null;
    screenshotUrl: string | null;
    postedAt: string;
};
export type CarGroupRow = { id: string; name: string; excluded: boolean };

type DrawerProps = { onClose?: () => void; onChanged?: (car: FbCarDto) => void; onDeleted?: (id: string) => void; onPublish?: (car: FbCarDto) => void };

export default function CarDetail({
    initialCar,
    posts,
    groups: initialGroups,
    onClose,
    onChanged,
    onDeleted,
    onPublish,
}: { initialCar: FbCarDto; posts: CarPostRow[]; groups: CarGroupRow[] } & DrawerProps) {
    const t = useTranslations("facebook.detail");
    const format = useFormatter();
    const toast = useFbToast();
    const router = useRouter();
    const [car, setCar] = useState(initialCar);
    const [photos, setPhotos] = useState<FbPhotoDto[]>(initialCar.photos);
    const [saved, setSaved] = useState<CarFormValues>(() => formFromCar(initialCar));
    const [values, setValues] = useState<CarFormValues>(saved);
    const [saving, setSaving] = useState(false);
    const [groups, setGroups] = useState(initialGroups);
    const dirty = isDirty(values, saved);

    async function saveFields() {
        setSaving(true);
        const snapshot = values;
        setSaved(snapshot); // optimistic
        try {
            const res = await fbApi<{ car: FbCarDto }>(`/cars/${car.id}`, { method: "PATCH", body: toPayload(snapshot) });
            setCar((c) => ({ ...res.car, photos: c.photos }));
            onChanged?.({ ...res.car, photos });
            toast.show(t("saved"));
        } catch (e) {
            setSaved(formFromCar(car));
            toast.show(e instanceof FbApiError ? e.message : t("saveFailed"), "error");
        } finally {
            setSaving(false);
        }
    }

    async function setStatus(next: FbCarStatus) {
        const prev = car.status;
        setCar((c) => ({ ...c, status: next }));
        try {
            await fbApi(`/cars/${car.id}`, { method: "PATCH", body: { status: next } });
            onChanged?.({ ...car, status: next, photos });
            toast.show(t(`statusChanged.${next}`));
        } catch (e) {
            setCar((c) => ({ ...c, status: prev }));
            toast.show(e instanceof FbApiError ? e.message : t("saveFailed"), "error");
        }
    }

    async function remove() {
        if (!window.confirm(t("deleteConfirm"))) return;
        try {
            await fbApi(`/cars/${car.id}`, { method: "DELETE" });
            if (onDeleted) onDeleted(car.id);
            else router.push("/facebook");
            router.refresh();
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("saveFailed"), "error");
        }
    }

    async function toggleGroup(g: CarGroupRow) {
        const excluded = !g.excluded;
        setGroups((list) => list.map((x) => (x.id === g.id ? { ...x, excluded } : x)));
        try {
            await fbApi(`/cars/${car.id}/exclusions`, { method: "PUT", body: { groupId: g.id, excluded } });
        } catch (e) {
            setGroups((list) => list.map((x) => (x.id === g.id ? { ...x, excluded: !excluded } : x)));
            toast.show(e instanceof FbApiError ? e.message : t("saveFailed"), "error");
        }
    }

    return (
        <div className="fbm-stack">
            <div className="fbm-detail-head">
                {onClose ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}><ArrowLeft size={14} /> {t("back")}</button>
                ) : (
                    <Link href="/facebook" className="btn btn-ghost btn-sm"><ArrowLeft size={14} /> {t("back")}</Link>
                )}
                <div className="fbm-detail-title">
                    <h2 className="fbm-h1">{carTitle(car, true)}</h2>
                    <CarStatusBadge status={car.status} />
                    <span className="fbm-mono fbm-muted">{car.vin}</span>
                </div>
                <div className="fbm-detail-actions">
                    {car.marketplaceUrl && (
                        <a className="btn btn-sm btn-outline" href={car.marketplaceUrl} target="_blank" rel="noreferrer"><ExternalLink size={14} /> {t("openFacebook")}</a>
                    )}
                    {!car.marketplaceUrl && car.status !== "sold" && (
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => onPublish?.({ ...car, photos })} disabled={!onPublish}><Send size={14} /> {car.status === "publishing" ? t("publishing") : t("publish")}</button>
                    )}
                    {car.status === "listed" && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStatus("paused")}><Pause size={14} /> {t("pause")}</button>}
                    {car.status === "paused" && car.marketplaceUrl && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStatus("listed")}><Play size={14} /> {t("resume")}</button>}
                    {car.status !== "sold" && car.status !== "publishing" && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStatus("sold")}><Tag size={14} /> {t("markSold")}</button>}
                    {car.status === "sold" && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStatus(car.marketplaceUrl ? "listed" : "draft")}>{t("unsell")}</button>}
                    <button type="button" className="btn btn-sm btn-ghost fbm-danger" onClick={remove} disabled={car.status === "publishing"}><Trash2 size={14} /> {t("delete")}</button>
                </div>
            </div>

            <section className="card fbm-card">
                <PhotoManager carId={car.id} photos={photos} onChange={setPhotos} />
            </section>

            <div className="fbm-detail-grid">
                <section className="card fbm-card">
                    <CarFields values={values} onChange={setValues} disabled={saving} />
                    <div className="fbm-save-bar">
                        {dirty && <span className="fbm-muted">{t("unsaved")}</span>}
                        <button type="button" className="btn btn-ghost btn-sm" disabled={!dirty || saving} onClick={() => setValues(saved)}>{t("revert")}</button>
                        <button type="button" className="btn btn-primary btn-sm" disabled={!dirty || saving} onClick={saveFields}>{saving ? t("saving") : t("save")}</button>
                    </div>
                </section>

                <div className="fbm-stack">
                    <section className="card fbm-card">
                        <DescriptionEditor carId={car.id} initial={car.description ?? ""} hasAiText={Boolean(car.descriptionAi)} />
                        {dirty && <p className="fbm-muted fbm-small">{t("saveBeforeGenerate")}</p>}
                    </section>

                    <section className="card fbm-card">
                        <h3 className="fbm-h3">{t("marketplace")}</h3>
                        {car.marketplaceUrl ? (
                            <p>
                                <CarStatusBadge status={car.status} />{" "}
                                <a href={car.marketplaceUrl} target="_blank" rel="noreferrer" className="fbm-link">{car.marketplaceUrl}</a>
                                {car.listedAt && <span className="fbm-muted"> · {format.dateTime(new Date(car.listedAt), { dateStyle: "medium" })}</span>}
                            </p>
                        ) : (
                            <p className="fbm-muted">{t("notPublished")}</p>
                        )}
                    </section>
                </div>
            </div>

            <section className="card fbm-card">
                <h3 className="fbm-h3">{t("postHistory")}</h3>
                {posts.length === 0 ? (
                    <p className="fbm-muted fbm-empty-line">{t("postHistoryEmpty")}</p>
                ) : (
                    <div className="table-wrap">
                        <table className="fbm-table">
                            <thead><tr><th>{t("col.group")}</th><th>{t("col.status")}</th><th>{t("col.time")}</th><th>{t("col.link")}</th><th>{t("col.screenshot")}</th></tr></thead>
                            <tbody>
                                {posts.map((p) => (
                                    <tr key={p.id}>
                                        <td><a href={p.groupUrl} target="_blank" rel="noreferrer" className="fbm-link">{p.groupName}</a></td>
                                        <td><span className={`fbm-status fbm-post--${p.status}`}>{t(`postStatus.${p.status}`)}</span></td>
                                        <td className="fbm-small">{format.dateTime(new Date(p.postedAt), { dateStyle: "medium", timeStyle: "short" })}</td>
                                        <td>{p.postUrl ? <a href={p.postUrl} target="_blank" rel="noreferrer" className="fbm-link">{t("open")} <ExternalLink size={12} /></a> : "—"}</td>
                                        <td>{p.screenshotUrl ? <a href={p.screenshotUrl} target="_blank" rel="noreferrer" className="fbm-link">{t("view")}</a> : "—"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            <section className="card fbm-card">
                <h3 className="fbm-h3">{t("groups")}</h3>
                <p className="fbm-muted fbm-small">{t("groupsHint")}</p>
                {groups.length === 0 ? (
                    <p className="fbm-muted fbm-empty-line">{t("groupsEmpty")}</p>
                ) : (
                    <ul className="fbm-toggle-list">
                        {groups.map((g) => (
                            <li key={g.id}>
                                <label className="fbm-toggle">
                                    <input type="checkbox" checked={!g.excluded} onChange={() => toggleGroup(g)} />
                                    <span>{g.name}</span>
                                </label>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}
