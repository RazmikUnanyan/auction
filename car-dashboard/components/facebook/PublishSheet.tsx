"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Check, CircleAlert, ExternalLink, Loader2, Pencil, Send, X } from "lucide-react";
import type { FbCarDto } from "@/lib/facebook/cars";
import type { JobDto } from "@/lib/facebook/account";
import { missingRequired, toMarketplaceFields } from "@/lib/facebook/marketplaceMapping";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";
import { useJobPolling } from "@/components/facebook/useJobPolling";
import { carTitle } from "@/components/facebook/CarStatusBadge";

// Pre-flight sheet: shows exactly what the bot will fill (fields, photo order,
// description). Missing required fields block the button. After "Confirm
// publish" it turns into the live progress stepper; the user may close it, the
// bot keeps going and the activity feed reports the result.

const STEPS = ["queued", "open", "photos", "fields", "publish", "link", "done"] as const;
type Step = (typeof STEPS)[number];
const STEP_ALIAS: Record<string, Step> = { check: "open", running: "open" };

function stepOf(job: JobDto): Step {
    if (job.status === "succeeded") return "done";
    const raw = job.progress?.step ?? "queued";
    const s = STEP_ALIAS[raw] ?? raw;
    return (STEPS as readonly string[]).includes(s) ? (s as Step) : "queued";
}

export default function PublishSheet({
    car,
    connected,
    paused,
    groupsOn,
    onClose,
    onEdit,
    onEditGroups,
    onPublished,
}: {
    car: FbCarDto;
    connected: boolean;
    paused: boolean;
    groupsOn: number;
    onClose: () => void;
    onEdit: () => void;
    onEditGroups: () => void;
    onPublished: (carId: string) => void;
}) {
    const t = useTranslations("facebook.publish");
    const format = useFormatter();
    const toast = useFbToast();
    const [startedJob, setStartedJob] = useState<JobDto | null>(null);
    const [starting, setStarting] = useState(false);

    const fields = useMemo(() => toMarketplaceFields({ ...car, photoCount: car.photos.length }), [car]);
    const missing = missingRequired(fields);

    // Reattach to a publish already in progress for this car.
    useEffect(() => {
        let stopped = false;
        fbApi<{ job: JobDto | null }>(`/cars/${car.id}/publish`)
            .then((r) => !stopped && r.job && setStartedJob(r.job))
            .catch(() => undefined);
        return () => {
            stopped = true;
        };
    }, [car.id]);

    const onFinished = useCallback(
        (job: JobDto) => {
            if (job.status === "succeeded") toast.show(job.userMessage ?? t("done"));
            else if (job.status !== "cancelled") toast.show(job.userMessage ?? t("failed"), "error");
            onPublished(car.id);
        },
        [car.id, onPublished, t, toast]
    );
    const job = useJobPolling(startedJob, onFinished);
    const active = job?.status === "queued" || job?.status === "running";

    async function confirm() {
        setStarting(true);
        try {
            const res = await fbApi<{ job: JobDto }>(`/cars/${car.id}/publish`, { method: "POST" });
            setStartedJob(res.job);
            onPublished(car.id); // status → publishing in the list
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("failed"), "error");
        } finally {
            setStarting(false);
        }
    }

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    const current = job ? stepOf(job) : null;
    const currentIdx = current ? STEPS.indexOf(current) : -1;
    const blocked = missing.length > 0 || !connected || paused;
    const listingUrl = car.marketplaceUrl;

    return (
        <div className="fbv-overlay">
            <button type="button" className="fbv-overlay-bg" aria-label={t("close")} onClick={onClose} />
            <div className="fbv-drawer" role="dialog" aria-modal="true" aria-labelledby="fbp-title">
                <div className="fbv-drawer-head">
                    <h2 id="fbp-title">{t("title")}</h2>
                    <button type="button" className="btn btn-ghost btn-sm btn-icon-only" onClick={onClose} aria-label={t("close")}><X size={18} /></button>
                </div>

                <div className="fbv-drawer-body">
                    <div className="fbv-mini">
                        {car.photos[0] ? (
                            // eslint-disable-next-line @next/next/no-img-element -- Blob URL
                            <img src={car.photos[0].url} alt="" className="fbv-thumb" />
                        ) : (
                            <div className="fbv-thumb" aria-hidden />
                        )}
                        <div className="fbv-car-text">
                            <div className="fbv-plan-title">{carTitle(car, true)}</div>
                            <div className="fbv-muted-cell">
                                {car.price !== null ? format.number(car.price, { style: "currency", currency: "USD", maximumFractionDigits: 0 }) : t("noPrice")}
                            </div>
                        </div>
                    </div>

                    {job ? (
                        <section className="fbp-progress" aria-live="polite">
                            <ol className="fbp-steps">
                                {STEPS.map((s, i) => {
                                    const failedJob = job.status === "failed" || job.status === "rejected";
                                    const state = failedJob ? (i < currentIdx ? "done" : i === currentIdx ? "error" : "todo") : i < currentIdx || current === "done" ? "done" : i === currentIdx ? "now" : "todo";
                                    return (
                                        <li key={s} className={`fbp-step is-${state}`}>
                                            <span className="fbp-step-icon">{state === "done" ? <Check size={13} /> : state === "now" ? <Loader2 size={13} className="fbm-spin" /> : state === "error" ? <X size={13} /> : i + 1}</span>
                                            <span>{s === "photos" && state === "now" && job.progress?.message ? job.progress.message.replace(/…$/, "") : t(`steps.${s}`)}</span>
                                        </li>
                                    );
                                })}
                            </ol>
                            {active && (
                                <>
                                    <div className="fbv-bar"><span style={{ width: `${job.progress?.percent ?? 5}%` }} /></div>
                                    <p className="fbv-muted-cell" style={{ margin: 0 }}>{job.progress?.message ?? t("waiting")}</p>
                                    <p className="fbv-note" style={{ margin: 0 }}>{t("canClose")}</p>
                                </>
                            )}
                            {job.status === "succeeded" && (
                                <div className="fbp-result is-ok">
                                    <Check size={18} aria-hidden />
                                    <div>
                                        <strong>{t("done")}</strong>
                                        {job.userMessage && <div className="fbm-small">{job.userMessage}</div>}
                                    </div>
                                </div>
                            )}
                            {(job.status === "failed" || job.status === "rejected") && (
                                <div className="fbp-result is-error">
                                    <CircleAlert size={18} aria-hidden />
                                    <div className="fbm-small">{job.userMessage ?? t("failed")}</div>
                                    {job.screenshotUrl && <a className="fbm-link fbm-small" href={job.screenshotUrl} target="_blank" rel="noreferrer">{t("screenshot")}</a>}
                                </div>
                            )}
                        </section>
                    ) : (
                        <>
                            <div>
                                <div className="fbv-section-title">{t("planTitle")}</div>
                                <ol className="fbv-plan">
                                    <li className={missing.length ? "is-blocked" : undefined}>
                                        <span className="fbv-plan-n">1</span>
                                        <div className="fbv-plan-body">
                                            <div className="fbv-plan-title">{t("planListing")}</div>
                                            <div className="fbv-plan-sub">
                                                {missing.length ? t("missing", { fields: missing.map((f) => t(`field.${f.key}`)).join(", ") }) : t("planListingSub")}
                                            </div>
                                            {missing.length > 0 && (
                                                <button type="button" className="fbv-linkbtn fbm-small" onClick={onEdit}><Pencil size={12} /> {t("edit")}</button>
                                            )}
                                            <details className="fbv-details">
                                                <summary>{t("showFields", { count: fields.length - 1 })}</summary>
                                                {car.photos.length ? (
                                                    <ol className="fbp-photos">
                                                        {car.photos.map((p, i) => (
                                                            <li key={p.id}>
                                                                {/* eslint-disable-next-line @next/next/no-img-element -- Blob URL */}
                                                                <img src={p.url} alt="" loading="lazy" />
                                                                <span className="fbp-photo-n">{i === 0 ? t("cover") : i + 1}</span>
                                                            </li>
                                                        ))}
                                                    </ol>
                                                ) : (
                                                    <p className="fbm-error fbm-small">{t("noPhotos")}</p>
                                                )}
                                                <dl className="fbp-fields" style={{ marginTop: 10 }}>
                                                    {fields.filter((f) => f.key !== "photos" && f.key !== "description").map((f) => (
                                                        <div key={f.key} className={"fbp-field" + (f.required && !f.value ? " is-missing" : "") + (!f.value ? " is-empty" : "")}>
                                                            <dt>{t(`field.${f.key}`)}{f.required && <span className="fbp-req" aria-label={t("required")}>*</span>}</dt>
                                                            <dd>{f.value || (f.required ? t("fillIn") : t("skipped"))}</dd>
                                                        </div>
                                                    ))}
                                                </dl>
                                                {car.description ? <p className="fbp-desc" style={{ marginTop: 10 }}>{car.description}</p> : <p className="fbm-error fbm-small">{t("noDescription")}</p>}
                                            </details>
                                        </div>
                                    </li>
                                    <li>
                                        <span className="fbv-plan-n">2</span>
                                        <div className="fbv-plan-body">
                                            <div className="fbv-plan-title">{groupsOn ? t("planGroups", { count: groupsOn }) : t("planNoGroups")}</div>
                                            <div className="fbv-plan-sub">
                                                {groupsOn ? t("planGroupsSub") : t("planNoGroupsSub")}{" "}
                                                <button type="button" className="fbv-linkbtn" onClick={onEditGroups}>{t("editGroups")}</button>
                                            </div>
                                        </div>
                                    </li>
                                </ol>
                            </div>
                            {!connected && <p className="fbv-banner fbv-banner--warn" style={{ margin: 0 }}>{t("connectFirst")}</p>}
                            {connected && paused && <p className="fbv-banner fbv-banner--warn" style={{ margin: 0 }}>{t("pausedFirst")}</p>}
                            <div className="fbv-note">{t("watchNote")}</div>
                        </>
                    )}
                </div>

                <div className="fbv-drawer-foot">
                    {job ? (
                        <>
                            {(job.status === "failed" || job.status === "rejected") && (
                                <button type="button" className="btn btn-outline" onClick={() => setStartedJob(null)}>{t("review")}</button>
                            )}
                            {job.status === "succeeded" && listingUrl && (
                                <a className="btn btn-outline" href={listingUrl} target="_blank" rel="noreferrer"><ExternalLink size={15} /> {t("open")}</a>
                            )}
                            <button type="button" className="btn btn-primary" onClick={onClose}>{t("close")}</button>
                        </>
                    ) : (
                        <>
                            <button type="button" className="btn btn-outline" onClick={onClose}>{t("cancel")}</button>
                            <button type="button" className="btn btn-primary" onClick={confirm} disabled={blocked || starting}>
                                {starting ? <Loader2 size={16} className="fbm-spin" /> : <Send size={16} />} {t("confirm")}
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
