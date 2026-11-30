"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { CircleAlert, Loader2, LogIn, Settings, X } from "lucide-react";
import type { AccountDto, JobDto } from "@/lib/facebook/account";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";
import FbSettings from "@/components/facebook/FbSettings";
import BotBrowser from "@/components/facebook/BotBrowser";
import FbSyncButton from "@/components/FbSyncButton";
import FbCloudConnect from "@/components/facebook/FbCloudConnect";

// Everything Facebook on one page: the cars of My Cars with only the Facebook
// columns on the left (the `cars` slot, <FbCarsTable>; group posting is set up
// per car from there), the bot (live view, now/next, recent activity) on the right.

function isActive(j: JobDto) {
    return j.status === "queued" || j.status === "running";
}

export default function FbWorkspace({
    initialAccount,
    initialJobs,
    carCount,
    cars,
    openSettings,
}: {
    initialAccount: AccountDto;
    initialJobs: JobDto[];
    carCount: number;
    cars: ReactNode;
    openSettings: boolean;
}) {
    const t = useTranslations("facebook.workspace");
    const tJob = useTranslations("facebook.overview.jobTypes");
    const format = useFormatter();
    // Explicit "now" for relative times (next-intl warns without one); ticks every minute.
    const now = useNow({ updateInterval: 60_000 });
    const toast = useFbToast();
    const [account, setAccount] = useState(initialAccount);
    const [jobs, setJobs] = useState(initialJobs);
    const [settingsOpen, setSettingsOpen] = useState(openSettings);
    const [cloudOpen, setCloudOpen] = useState(false);
    const [syncMessage, setSyncMessage] = useState<string | null>(null);
    const activeJobs = useMemo(() => jobs.filter(isActive), [jobs]);
    const anyActive = activeJobs.length > 0;
    const connectJob = activeJobs.find((j) => j.type === "connect_account") ?? null;
    const runningJob = activeJobs.find((j) => j.status === "running") ?? null;
    const nextJob = activeJobs.find((j) => j.status === "queued" && j.id !== runningJob?.id) ?? null;

    const refreshAccount = useCallback(async () => {
        const res = await fbApi<{ account: AccountDto }>("/account").catch(() => null);
        if (res) setAccount(res.account);
    }, []);

    // Activity feed: every 3 s while the bot works, every 20 s otherwise.
    useEffect(() => {
        let stopped = false;
        const tick = async () => {
            const res = await fbApi<{ jobs: JobDto[] }>("/jobs").catch(() => null);
            if (!res || stopped) return;
            setJobs((prev) => {
                const wasActive = new Set(prev.filter(isActive).map((j) => j.id));
                for (const j of res.jobs.filter((x) => wasActive.has(x.id) && !isActive(x))) {
                    if (j.type === "connect_account") void refreshAccount();
                    if (j.type === "connect_account" && j.status === "succeeded") toast.show(t("connectedToast"));
                    if (j.status === "failed" || j.status === "rejected") toast.show(j.userMessage ?? t("jobFailed"), "error");
                }
                return res.jobs;
            });
        };
        const timer = setInterval(tick, anyActive ? 3000 : 20000);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [anyActive, refreshAccount, t, toast]);

    const closeSettings = useCallback(() => {
        setSettingsOpen(false);
        void refreshAccount();
    }, [refreshAccount]);

    useEffect(() => {
        if (!settingsOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") closeSettings();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [settingsOpen, closeSettings]);

    // Connect Facebook in the cloud browser, shown live inside the app.
    function connect() {
        setCloudOpen(true);
    }

    async function cancelJob(job: JobDto) {
        try {
            const res = await fbApi<{ job: JobDto }>(`/jobs/${job.id}`, { method: "DELETE" });
            setJobs((list) => list.map((j) => (j.id === job.id ? res.job : j)));
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("jobFailed"), "error");
        }
    }

    async function togglePause() {
        const paused = !account.paused;
        setAccount((a) => ({ ...a, paused }));
        try {
            await fbApi("/account", { method: "PATCH", body: { paused } });
            toast.show(paused ? t("pausedToast") : t("resumedToast"));
        } catch (e) {
            setAccount((a) => ({ ...a, paused: !paused }));
            toast.show(e instanceof FbApiError ? e.message : t("jobFailed"), "error");
        }
    }

    const connected = account.status === "connected";
    const problem = account.status === "checkpoint" ? "checkpoint" : !connected && account.everConnected ? "needs_login" : null;

    // The bot needs a connected Facebook account before anything else.
    const onboarding: { key: "connect"; action: () => void } | null = !connected ? { key: "connect", action: connect } : null;

    return (
        <div className="fbv">
            <header className="inv-header fbv-inv-header">
                <div className="inv-header-main">
                    <h1 className="inv-title">
                        {t("title")} <span className="inv-count">{carCount}</span>
                    </h1>
                    <div className="inv-sync-msg">{syncMessage ?? (connected ? t("subtitleConnected") : t("subtitle"))}</div>
                </div>
                <div className="inv-header-side">
                    <FbSyncButton onMessage={setSyncMessage} />
                    <button type="button" className="inv-btn" onClick={() => setSettingsOpen(true)}>
                        <Settings size={15} /> {t("settings")}
                    </button>
                </div>
            </header>

            {problem && (
                <div className="fbv-banner fbv-banner--danger" role="alert">
                    <CircleAlert size={16} aria-hidden />
                    <span style={{ flex: 1, minWidth: 200 }}>{t(problem === "checkpoint" ? "checkpointBanner" : "needsLoginBanner")}</span>
                    <button type="button" className="btn btn-sm btn-primary" onClick={connect} disabled={cloudOpen}>
                        <LogIn size={14} /> {t(problem === "checkpoint" ? "resolve" : "reconnect")}
                    </button>
                </div>
            )}

            <div className="fbv-layout">
                <div className="fbv-work">
                    {onboarding && (
                        <div className="fbv-banner fbv-banner--info" role="status">
                            <span className="fbv-banner-text">{t(`onboarding.${onboarding.key}`)}</span>
                            <button type="button" className="btn btn-sm btn-primary" onClick={onboarding.action} disabled={cloudOpen}>
                                {t(`onboardingAction.${onboarding.key}`)}
                            </button>
                        </div>
                    )}
                    {cars}
                </div>

                <aside className="fbv-bot" aria-label={t("botColumn")}>
                    <BotBrowser
                        statusText={runningJob?.progress?.message ?? null}
                        nextText={nextJob ? tJob(nextJob.type) : null}
                        paused={connected ? account.paused : null}
                        onTogglePause={togglePause}
                    >
                        {!connected && !connectJob && (
                            <button type="button" className="btn btn-primary" onClick={connect} disabled={cloudOpen}>
                                {cloudOpen ? <Loader2 size={16} className="fbx-spin" /> : <LogIn size={16} />} {account.everConnected ? t("reconnect") : t("connect")}
                            </button>
                        )}
                        {connectJob && (
                            <div className="fbv-note fbv-inline">
                                <Loader2 size={15} className="fbx-spin" aria-hidden />
                                <span style={{ flex: 1 }}>{connectJob.status === "queued" ? t("waitingBot") : t("loginHere")}</span>
                                <button type="button" className="btn btn-sm btn-ghost" onClick={() => cancelJob(connectJob)}>{t("cancel")}</button>
                            </div>
                        )}
                    </BotBrowser>

                    <section className="fbv-card fbv-activity-card" aria-labelledby="fbv-activity-title">
                        <strong id="fbv-activity-title">{t("activity")}</strong>
                        {jobs.length === 0 ? (
                            <p className="fbv-muted-cell" style={{ margin: 0 }}>{t("activityEmpty")}</p>
                        ) : (
                            <ul className="fbv-activity">
                                {jobs.slice(0, 5).map((j) => {
                                    const when = new Date(j.finishedAt ?? j.startedAt ?? j.createdAt);
                                    const failed = j.status === "failed" || j.status === "rejected";
                                    const text = isActive(j) ? `${tJob(j.type)} · ${j.progress?.message ?? t("waitingBot")}` : j.userMessage ? `${tJob(j.type)} · ${j.userMessage}` : `${tJob(j.type)} · ${t(`jobStatus.${j.status}`)}`;
                                    return (
                                        <li key={j.id}>
                                            <span className={failed ? "is-error" : isActive(j) ? "is-running" : undefined}>
                                                {text}
                                                {j.screenshotUrl && <> · <a className="fbx-link" href={j.screenshotUrl} target="_blank" rel="noreferrer">{t("screenshot")}</a></>}
                                            </span>
                                            <time dateTime={when.toISOString()}>{format.relativeTime(when, now)}</time>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>
                </aside>
            </div>

            {settingsOpen && (
                <div className="fbv-overlay">
                    <button type="button" className="fbv-overlay-bg" aria-label={t("close")} onClick={closeSettings} />
                    <div className="fbv-drawer" role="dialog" aria-modal="true" aria-labelledby="fbv-settings-title">
                        <div className="fbv-drawer-head">
                            <h2 id="fbv-settings-title">{t("settings")}</h2>
                            <button type="button" className="btn btn-ghost btn-sm btn-icon-only" onClick={closeSettings} aria-label={t("close")}><X size={18} /></button>
                        </div>
                        <div className="fbv-drawer-body">
                            <FbSettings initialAccount={account} initialJob={connectJob} compact />
                        </div>
                        <div className="fbv-drawer-foot">
                            <button type="button" className="btn btn-outline" onClick={closeSettings}>{t("close")}</button>
                        </div>
                    </div>
                </div>
            )}

            {cloudOpen && (
                <FbCloudConnect
                    onClose={() => setCloudOpen(false)}
                    onConnected={(message) => {
                        setCloudOpen(false);
                        toast.show(message || t("connectedToast"));
                        void refreshAccount();
                    }}
                />
            )}
        </div>
    );
}
