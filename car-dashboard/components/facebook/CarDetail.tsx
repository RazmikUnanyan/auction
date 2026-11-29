"use client";

import { useRouter } from "@/i18n/navigation";
import { useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { ExternalLink, Pause, Play, Send, Tag, Trash2, X } from "lucide-react";
import type { FbCarDto, FbPhotoDto } from "@/lib/facebook/cars";
import type { FbCarStatus } from "@/lib/facebook/constants";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { carTitle } from "@/components/facebook/CarStatusBadge";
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
    const tStatus = useTranslations("facebook.carStatus");
    const format = useFormatter();
    // Explicit "now" for relative times (next-intl warns without one); ticks every minute.
    const now = useNow({ updateInterval: 60_000 });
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
            const res = await fbApi<{ markSoldQueued?: boolean }>(`/cars/${car.id}`, { method: "PATCH", body: { status: next } });
            onChanged?.({ ...car, status: next, photos });
            toast.show(res.markSoldQueued ? t("soldOnFacebook") : t(`statusChanged.${next}`));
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

    const canPublish = !car.marketplaceUrl && car.status !== "sold";
    return (
        <>
            <div className="fbv-drawer-head">
                <h2 id="fbv-car-title">{t("drawerTitle")}</h2>
                <button type="button" className="btn btn-ghost btn-sm btn-icon-only" onClick={onClose} aria-label={t("close")}><X size={18} /></button>
            </div>
            <div className="fbv-drawer-body">
                <PhotoManager carId={car.id} photos={photos} onChange={setPhotos} />

                <div>
                    <div className="fbv-car-head">
                        <div className="fbv-car-text">
                            <div className="fbv-car-name">{carTitle(car, true)}</div>
                            <div className="fbv-vin">{car.vin}</div>
                        </div>
                        <span className="fbv-status"><span className={`fbv-dot fbv-dot--${car.status}`} aria-hidden />{tStatus(car.status)}</span>
                    </div>
                    <div className="fbx-detail-actions fbv-car-actions">
                        {car.status === "listed" && <button type="button" className="btn btn-sm btn-outline" onClick={() => setStatus("paused")}><Pause size={14} /> {t("pause")}</button>}
                        {car.status === "paused" && car.marketplaceUrl && <button type="button" className="btn btn-sm btn-outline" onClick={() => setStatus("listed")}><Play size={14} /> {t("resume")}</button>}
                        {car.status !== "sold" && car.status !== "publishing" && <button type="button" className="btn btn-sm btn-outline" onClick={() => setStatus("sold")}><Tag size={14} /> {t("markSold")}</button>}
                        {car.status === "sold" && <button type="button" className="btn btn-sm btn-outline" onClick={() => setStatus(car.marketplaceUrl ? "listed" : "draft")}>{t("unsell")}</button>}
                        <button type="button" className="btn btn-sm btn-ghost fbx-danger" onClick={remove} disabled={car.status === "publishing"}><Trash2 size={14} /> {t("delete")}</button>
                    </div>
                </div>

                <section>
                    <CarFields values={values} onChange={setValues} disabled={saving} />
                    {dirty && (
                        <div className="fbx-save-bar">
                            <span className="fbx-muted">{t("unsaved")}</span>
                            <button type="button" className="btn btn-ghost btn-sm" disabled={saving} onClick={() => setValues(saved)}>{t("revert")}</button>
                            <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={saveFields}>{saving ? t("saving") : t("save")}</button>
                        </div>
                    )}
                </section>

                <section>
                    <DescriptionEditor carId={car.id} initial={car.description ?? ""} hasAiText={Boolean(car.descriptionAi)} />
                    {dirty && <p className="fbx-muted fbx-small">{t("saveBeforeGenerate")}</p>}
                </section>

                <div className="fbv-note">
                    {t("marketplace")}:{" "}
                    {car.marketplaceUrl ? (
                        <>
                            <a href={car.marketplaceUrl} target="_blank" rel="noreferrer" className="fbx-link">{t("view")} <ExternalLink size={12} /></a>
                            {car.listedAt && <> · {format.dateTime(new Date(car.listedAt), { dateStyle: "medium" })}</>}
                        </>
                    ) : (
                        t("notPublished")
                    )}
                    {" · "}
                    {t("postsCount", { count: posts.length })}
                </div>

                <section>
                    <div className="fbv-section-title">{t("groups")}</div>
                    <p className="fbx-muted fbx-small fbv-gap-b">{t("groupsHint")}</p>
                    {groups.length === 0 ? (
                        <p className="fbx-muted fbx-small">{t("groupsEmpty")}</p>
                    ) : (
                        <ul className="fbx-toggle-list">
                            {groups.map((g) => (
                                <li key={g.id}>
                                    <label className="fbx-toggle">
                                        <input type="checkbox" checked={!g.excluded} onChange={() => toggleGroup(g)} />
                                        <span>{g.name}</span>
                                    </label>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <section>
                    <div className="fbv-section-title">{t("postHistory")}</div>
                    {posts.length === 0 ? (
                        <p className="fbx-muted fbx-small">{t("postHistoryEmpty")}</p>
                    ) : (
                        <ul className="fbv-activity">
                            {posts.map((p) => (
                                <li key={p.id}>
                                    <span>
                                        <a href={p.groupUrl} target="_blank" rel="noreferrer" className="fbx-link">{p.groupName}</a>
                                        {" · "}
                                        <span className={p.status === "failed" ? "fbx-danger" : undefined}>{t(`postStatus.${p.status}`)}</span>
                                        {p.postUrl && <> · <a href={p.postUrl} target="_blank" rel="noreferrer" className="fbx-link">{t("open")}</a></>}
                                        {p.screenshotUrl && <> · <a href={p.screenshotUrl} target="_blank" rel="noreferrer" className="fbx-link">{t("col.screenshot")}</a></>}
                                    </span>
                                    <time dateTime={p.postedAt}>{format.relativeTime(new Date(p.postedAt), now)}</time>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>
            <div className="fbv-drawer-foot">
                <button type="button" className="btn btn-outline" onClick={onClose}>{t("close")}</button>
                {car.marketplaceUrl ? (
                    <a className="btn btn-primary" href={car.marketplaceUrl} target="_blank" rel="noreferrer"><ExternalLink size={15} /> {t("openFacebook")}</a>
                ) : canPublish ? (
                    <button type="button" className="btn btn-primary" onClick={() => onPublish?.({ ...car, photos })} disabled={!onPublish}>
                        <Send size={15} /> {car.status === "publishing" ? t("publishing") : t("publishCta")}
                    </button>
                ) : null}
            </div>
        </>
    );
}
