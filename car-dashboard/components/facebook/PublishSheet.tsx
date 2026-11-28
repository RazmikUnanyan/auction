"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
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
    onClose,
    onEdit,
    onPublished,
}: {
    car: FbCarDto;
    connected: boolean;
    paused: boolean;
    onClose: () => void;
    onEdit: () => void;
    onPublished: (carId: string) => void;
}) {
    const t = useTranslations("facebook.publish");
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
        <div className="fbm-drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <aside className="fbm-drawer fbp" role="dialog" aria-modal="true" aria-labelledby="fbp-title">
                <header className="fbm-drawer-head">
                    <div>
                        <h2 id="fbp-title" className="fbm-h2">{t("title")}</h2>
                        <div className="fbm-muted fbm-small">{carTitle(car, true)} · <span className="fbm-mono">{car.vin}</span></div>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label={t("close")}><X size={16} /></button>
                </header>

                <div className="fbm-drawer-body">
                    {job ? (
                        <section className="fbp-progress" aria-live="polite">
                            <ol className="fbp-steps">
                                {STEPS.map((s, i) => {
                                    const state = job.status === "failed" || job.status === "rejected" ? (i < currentIdx ? "done" : i === currentIdx ? "error" : "todo") : i < currentIdx || current === "done" ? "done" : i === currentIdx ? "now" : "todo";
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
                                    <div className="fbm-progress fbm-progress--inline" role="progressbar" aria-valuenow={job.progress?.percent ?? 0} aria-valuemin={0} aria-valuemax={100}>
                                        <div className="fbm-progress-bar" style={{ width: `${job.progress?.percent ?? 5}%` }} />
                                    </div>
                                    <p className="fbm-muted fbm-small">{job.progress?.message ?? t("waiting")}</p>
                                    <p className="fbm-muted fbm-xs">{t("canClose")}</p>
                                </>
                            )}
                            {job.status === "succeeded" && (
                                <div className="fbp-result is-ok">
                                    <Check size={18} />
                                    <div>
                                        <strong>{t("done")}</strong>
                                        {job.userMessage && <div className="fbm-small">{job.userMessage}</div>}
                                    </div>
                                    {listingUrl && <a className="btn btn-sm btn-primary" href={listingUrl} target="_blank" rel="noreferrer"><ExternalLink size={14} /> {t("open")}</a>}
                                </div>
                            )}
                            {(job.status === "failed" || job.status === "rejected") && (
                                <div className="fbp-result is-error">
                                    <CircleAlert size={18} />
                                    <div className="fbm-small">{job.userMessage ?? t("failed")}</div>
                                    {job.screenshotUrl && <a className="fbm-link fbm-small" href={job.screenshotUrl} target="_blank" rel="noreferrer">{t("screenshot")}</a>}
                                    <button type="button" className="btn btn-sm btn-primary" onClick={() => setStartedJob(null)}>{t("review")}</button>
                                </div>
                            )}
                        </section>
                    ) : (
                        <>
                            {missing.length > 0 && (
                                <div className="fbm-banner fbm-banner--danger">
                                    <CircleAlert size={16} />
                                    <span>{t("missing", { fields: missing.map((f) => t(`field.${f.key}`)).join(", ") })}</span>
                                    <div className="fbm-spacer" />
                                    <button type="button" className="btn btn-sm btn-outline" onClick={onEdit}><Pencil size={13} /> {t("edit")}</button>
                                </div>
                            )}
                            {!connected && <p className="fbm-banner fbm-banner--warn">{t("connectFirst")}</p>}
                            {connected && paused && <p className="fbm-banner fbm-banner--warn">{t("pausedFirst")}</p>}

                            <section>
                                <h3 className="fbm-h3 fbp-h">{t("photos", { count: car.photos.length })}</h3>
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
                                ) : <p className="fbm-error fbm-small">{t("noPhotos")}</p>}
                            </section>

                            <section>
                                <h3 className="fbm-h3 fbp-h">{t("fieldsTitle")}</h3>
                                <dl className="fbp-fields">
                                    {fields.filter((f) => f.key !== "photos" && f.key !== "description").map((f) => (
                                        <div key={f.key} className={"fbp-field" + (f.required && !f.value ? " is-missing" : "") + (!f.value ? " is-empty" : "")}>
                                            <dt>{t(`field.${f.key}`)}{f.required && <span className="fbp-req" aria-label={t("required")}>*</span>}</dt>
                                            <dd>{f.value || (f.required ? t("fillIn") : t("skipped"))}</dd>
                                        </div>
                                    ))}
                                </dl>
                            </section>

                            <section>
                                <h3 className="fbm-h3 fbp-h">{t("field.description")}</h3>
                                {car.description ? <p className="fbp-desc">{car.description}</p> : <p className="fbm-error fbm-small">{t("noDescription")}</p>}
                            </section>
                            <p className="fbm-muted fbm-xs">{t("hint")}</p>
                        </>
                    )}
                </div>

                {!job && (
                    <footer className="fbm-drawer-foot">
                        <button type="button" className="btn btn-ghost" onClick={onEdit}><Pencil size={15} /> {t("edit")}</button>
                        <div className="fbm-spacer" />
                        <button type="button" className="btn btn-primary" onClick={confirm} disabled={blocked || starting}>
                            {starting ? <Loader2 size={16} className="fbm-spin" /> : <Send size={16} />} {t("confirm")}
                        </button>
                    </footer>
                )}
            </aside>
        </div>
    );
}
