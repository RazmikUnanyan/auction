"use client";

import { Link, useRouter } from "@/i18n/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { CheckCircle2, CircleAlert, Hand, KeyRound, Loader2, LogIn, PauseCircle, PlayCircle, ShieldCheck, Unplug } from "lucide-react";
import type { AccountDto, JobDto } from "@/lib/facebook/account";
import { FB_CONDITIONS } from "@/lib/facebook/constants";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";
import { useJobPolling } from "@/components/facebook/useJobPolling";
import FbCloudConnect from "@/components/facebook/FbCloudConnect";

const FREQUENCIES = ["daily", "every_2_days", "every_3_days", "weekly"] as const;
const COMMON_TIMEZONES = [
    "America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles",
    "America/Anchorage", "Pacific/Honolulu", "Europe/Madrid", "Europe/Moscow", "UTC",
];
// A queued job not picked up within this time means the worker is probably not running.
const WORKER_HINT_AFTER_MS = 15_000;

export default function FbSettings({ initialAccount, initialJob, compact = false }: { initialAccount: AccountDto; initialJob: JobDto | null; compact?: boolean }) {
    const t = useTranslations("facebook.settings");
    const format = useFormatter();
    const toast = useFbToast();
    const router = useRouter();
    const [account, setAccount] = useState(initialAccount);
    const [startedJob, setStartedJob] = useState<JobDto | null>(initialJob);
    const [busy, setBusy] = useState<"connect" | "disconnect" | "pause" | "prefs" | null>(null);
    const [prefs, setPrefs] = useState({
        timezone: initialAccount.timezone,
        defaultZip: initialAccount.defaultZip ?? "",
        defaultCity: initialAccount.defaultCity ?? "",
        defaultCondition: initialAccount.defaultCondition ?? "",
        defaultFrequency: initialAccount.defaultFrequency,
        maxPostsPerDay: String(initialAccount.maxPostsPerDay),
    });
    const [now, setNow] = useState(() => Date.now());
    const [cloudOpen, setCloudOpen] = useState(false);

    const onFinished = useCallback(
        async (job: JobDto) => {
            if (job.status === "succeeded") toast.show(job.userMessage ?? t("connected"));
            else if (job.status !== "cancelled") toast.show(job.userMessage ?? t("connectFailed"), "error");
            try {
                const res = await fbApi<{ account: AccountDto }>("/account");
                setAccount(res.account);
            } finally {
                router.refresh(); // updates the status chip in the module nav
            }
        },
        [router, t, toast]
    );
    const job = useJobPolling(startedJob, onFinished);
    const jobActive = job?.status === "queued" || job?.status === "running";

    // Tick once a second while queued so the "is the worker running?" hint can appear.
    useEffect(() => {
        if (job?.status !== "queued") return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [job?.status]);
    const workerLooksDown = job?.status === "queued" && now - Date.parse(job.createdAt) > WORKER_HINT_AFTER_MS;

    const timezones = useMemo(() => {
        const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return [...new Set([prefs.timezone, local, ...COMMON_TIMEZONES])];
    }, [prefs.timezone]);

    // Connect Facebook in the cloud browser, shown live inside the app.
    function connect() {
        setCloudOpen(true);
    }

    async function onCloudConnected(message: string) {
        setCloudOpen(false);
        toast.show(message || t("connected"));
        try {
            const res = await fbApi<{ account: AccountDto }>("/account");
            setAccount(res.account);
        } finally {
            router.refresh(); // updates the status chip in the module nav
        }
    }

    async function cancel() {
        if (!job) return;
        try {
            const res = await fbApi<{ job: JobDto }>(`/jobs/${job.id}`, { method: "DELETE" });
            setStartedJob(res.job);
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("actionFailed"), "error");
        }
    }

    async function disconnect() {
        if (!window.confirm(t("disconnectConfirm"))) return;
        setBusy("disconnect");
        try {
            const res = await fbApi<{ account: AccountDto }>("/account/disconnect", { method: "POST" });
            setAccount(res.account);
            toast.show(t("disconnected"));
            router.refresh();
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("actionFailed"), "error");
        } finally {
            setBusy(null);
        }
    }

    async function setPaused(paused: boolean) {
        setBusy("pause");
        setAccount((a) => ({ ...a, paused })); // optimistic
        try {
            await fbApi("/account", { method: "PATCH", body: { paused } });
            toast.show(paused ? t("pausedToast") : t("resumedToast"));
            router.refresh();
        } catch (e) {
            setAccount((a) => ({ ...a, paused: !paused }));
            toast.show(e instanceof FbApiError ? e.message : t("actionFailed"), "error");
        } finally {
            setBusy(null);
        }
    }

    async function savePrefs() {
        setBusy("prefs");
        try {
            const res = await fbApi<{ account: AccountDto }>("/account", {
                method: "PATCH",
                body: { ...prefs, defaultCondition: prefs.defaultCondition || null, maxPostsPerDay: Math.min(100, Math.max(1, Math.round(Number(prefs.maxPostsPerDay) || 20))) },
            });
            setAccount(res.account);
            toast.show(t("prefsSaved"));
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("actionFailed"), "error");
        } finally {
            setBusy(null);
        }
    }

    const statusKey = account.status === "connected" ? "connected" : account.status === "checkpoint" ? "checkpoint" : account.everConnected ? "needs_login" : "not_connected";
    const connectLabel = statusKey === "checkpoint" ? t("resolve") : statusKey === "connected" ? t("reconnect") : t("connect");

    return (
        <div className="fbx-stack">
            {cloudOpen && <FbCloudConnect onClose={() => setCloudOpen(false)} onConnected={onCloudConnected} />}
            <section className="card fbx-card">
                <div className="fbx-card-head">
                    <h2 className="fbx-h2">{t("accountTitle")}</h2>
                    <span className={`fbx-chip fbx-chip--${statusKey === "connected" ? "connected" : statusKey === "not_connected" ? "not_connected" : "needs_attention"}`}>
                        {t(`status.${statusKey}`)}
                    </span>
                </div>

                {statusKey === "checkpoint" && (
                    <div className="fbx-banner fbx-banner--danger">
                        <CircleAlert size={16} />
                        <span>{t("checkpointBanner")}</span>
                        {account.checkpointShotUrl && <a href={account.checkpointShotUrl} target="_blank" rel="noreferrer" className="fbx-link">{t("screenshot")}</a>}
                    </div>
                )}
                {statusKey === "needs_login" && <p className="fbx-banner fbx-banner--warn">{t("needsLoginBanner")}</p>}

                {statusKey === "connected" && !jobActive && (
                    <div className="fbx-connected">
                        <div className="fbx-connected-head">
                            <CheckCircle2 size={22} className="fbx-ok" />
                            <div>
                                <div className="fbx-connected-title">{t("connectedTitle")}</div>
                                {account.lastVerifiedAt && (
                                    <div className="fbx-muted fbx-small">
                                        {t("lastChecked", { when: format.dateTime(new Date(account.lastVerifiedAt), { dateStyle: "medium", timeStyle: "short", timeZone: account.timezone }) })}
                                    </div>
                                )}
                            </div>
                        </div>
                        <ul className="fbx-facts">
                            <li><KeyRound size={14} /> {t("factSession")}</li>
                            <li><Hand size={14} /> {t("factWhitelist")}</li>
                            <li>{account.paused ? <PauseCircle size={14} /> : <PlayCircle size={14} />} {account.paused ? t("factPaused") : t("factActive")}</li>
                        </ul>
                        {!compact && <div className="fbx-next">
                            <div className="fbx-next-title">{t("nextTitle")}</div>
                            <ol className="fbx-next-list">
                                <li>
                                    <span>{t("nextAddCar")}</span>
                                    <Link href="/facebook/cars" className="btn btn-sm btn-primary">{t("nextAddCarAction")}</Link>
                                </li>
                                <li>
                                    <span>{t("nextGroups")}</span>
                                    <Link href="/facebook/groups" className="btn btn-sm btn-outline">{t("nextGroupsAction")}</Link>
                                </li>
                                <li>
                                    <span>{t("nextPublish")}</span>
                                    <span className="fbx-soon">{t("soon")}</span>
                                </li>
                            </ol>
                        </div>}
                    </div>
                )}

                <p className="fbx-muted fbx-small fbx-privacy"><ShieldCheck size={14} /> {t("privacy")}</p>

                {jobActive && job ? (
                    <div className="fbx-job">
                        <div className="fbx-job-row">
                            <Loader2 size={16} className="fbx-spin" />
                            <span>{job.progress?.message ?? t("waiting")}</span>
                        </div>
                        <div className="fbx-progress fbx-progress--inline" role="progressbar" aria-valuenow={job.progress?.percent ?? 0} aria-valuemin={0} aria-valuemax={100}>
                            <div className="fbx-progress-bar" style={{ width: `${job.progress?.percent ?? 5}%` }} />
                        </div>
                        {workerLooksDown && <p className="fbx-banner fbx-banner--warn">{t.rich("workerDown", { code: (chunks) => <code>{chunks}</code> })}</p>}
                        {job.status === "queued" && <button type="button" className="btn btn-sm btn-ghost" onClick={cancel}>{t("cancel")}</button>}
                    </div>
                ) : (
                    <div className="fbx-actions-row">
                        <button type="button" className={"btn " + (statusKey === "connected" ? "btn-outline" : "btn-primary")} onClick={connect} disabled={busy !== null}>
                            <LogIn size={16} /> {connectLabel}
                        </button>
                        {account.everConnected && (
                            <button type="button" className="btn btn-ghost fbx-danger" onClick={disconnect} disabled={busy !== null}>
                                <Unplug size={16} /> {t("disconnect")}
                            </button>
                        )}
                    </div>
                )}
                {!jobActive && job && job.status !== "succeeded" && job.userMessage && <p className="fbx-muted fbx-small">{t("lastAttempt")}: {job.userMessage}</p>}
            </section>

            <section className="card fbx-card">
                <div className="fbx-card-head">
                    <div>
                        <h2 className="fbx-h2">{t("pauseTitle")}</h2>
                        <p className="fbx-muted fbx-small">{t("pauseHint")}</p>
                    </div>
                    <button type="button" className={"btn " + (account.paused ? "btn-primary" : "btn-outline")} onClick={() => setPaused(!account.paused)} disabled={busy === "pause"}>
                        {account.paused ? <><PlayCircle size={16} /> {t("resumeAll")}</> : <><PauseCircle size={16} /> {t("pauseAll")}</>}
                    </button>
                </div>
            </section>

            <section className="card fbx-card">
                <h2 className="fbx-h2">{t("prefsTitle")}</h2>
                <div className="fbx-field-grid fbx-prefs">
                    <label className="fbx-field">
                        <span className="field-label">{t("timezone")}</span>
                        <select className="input" value={prefs.timezone} onChange={(e) => setPrefs({ ...prefs, timezone: e.target.value })}>
                            {timezones.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                        </select>
                    </label>
                    <label className="fbx-field">
                        <span className="field-label">{t("defaultZip")}</span>
                        <input className="input" inputMode="numeric" maxLength={5} value={prefs.defaultZip} onChange={(e) => setPrefs({ ...prefs, defaultZip: e.target.value })} />
                    </label>
                    <label className="fbx-field">
                        <span className="field-label">{t("defaultCity")}</span>
                        <input className="input" value={prefs.defaultCity} onChange={(e) => setPrefs({ ...prefs, defaultCity: e.target.value })} />
                    </label>
                    <label className="fbx-field">
                        <span className="field-label">{t("defaultCondition")}</span>
                        <select className="input" value={prefs.defaultCondition} onChange={(e) => setPrefs({ ...prefs, defaultCondition: e.target.value })}>
                            <option value="">—</option>
                            {FB_CONDITIONS.map((c) => <option key={c} value={c}>{t(`conditions.${c}`)}</option>)}
                        </select>
                    </label>
                    <label className="fbx-field">
                        <span className="field-label">{t("maxPostsPerDay")}</span>
                        <input className="input" type="number" inputMode="numeric" min={1} max={100} value={prefs.maxPostsPerDay} onChange={(e) => setPrefs({ ...prefs, maxPostsPerDay: e.target.value })} />
                        <span className="fbx-muted fbx-xs">{t("maxPostsPerDayHint")}</span>
                    </label>
                    {!compact && (
                    <label className="fbx-field">
                        <span className="field-label">{t("defaultFrequency")}</span>
                        <select className="input" value={prefs.defaultFrequency} onChange={(e) => setPrefs({ ...prefs, defaultFrequency: e.target.value })}>
                            {FREQUENCIES.map((f) => <option key={f} value={f}>{t(`frequencies.${f}`)}</option>)}
                        </select>
                    </label>
                    )}
                </div>
                <div className="fbx-save-bar">
                    <button type="button" className="btn btn-primary btn-sm" onClick={savePrefs} disabled={busy === "prefs"}>{busy === "prefs" ? t("saving") : t("save")}</button>
                </div>
            </section>
        </div>
    );
}
