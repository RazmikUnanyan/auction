"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { CheckCircle2, CircleAlert, Loader2, LogIn, Settings, X } from "lucide-react";
import type { AccountDto, JobDto } from "@/lib/facebook/account";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";
import FbSettings from "@/components/facebook/FbSettings";
import BotBrowser from "@/components/facebook/BotBrowser";
import FbSyncButton from "@/components/FbSyncButton";
import { useCloudConnect } from "@/components/facebook/useCloudConnect";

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
    const tc = useTranslations("facebook.cloudConnect");
    const tJob = useTranslations("facebook.overview.jobTypes");
    const format = useFormatter();
    // Explicit "now" for relative times (next-intl warns without one); ticks every minute.
    const now = useNow({ updateInterval: 60_000 });
    const toast = useFbToast();
    const [account, setAccount] = useState(initialAccount);
    const [jobs, setJobs] = useState(initialJobs);
    const [settingsOpen, setSettingsOpen] = useState(openSettings);
    const [syncMessage, setSyncMessage] = useState<string | null>(null);
    const activeJobs = useMemo(() => jobs.filter(isActive), [jobs]);
    const anyActive = activeJobs.length > 0;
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
                    if (j.status === "failed" || j.status === "rejected") {
                        toast.show(j.userMessage ?? t("jobFailed"), "error");
                        void refreshAccount(); // a job may have found Facebook logged out or asking for a check
                    }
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

    // The bot's cloud browser while a job runs (view only; "Take control" in the panel).
    // Swapped only when the tab changes: the live URL is new on every poll.
    const [botLive, setBotLive] = useState<{ url: string; pageId: string | null } | null>(null);
    const botRunning = runningJob !== null;
    useEffect(() => {
        if (!botRunning) return;
        let stopped = false;
        const tick = async () => {
            const r = await fbApi<{ liveViewUrl: string | null; pageId: string | null }>("/live").catch(() => null);
            if (stopped || !r) return;
            const url = r.liveViewUrl;
            setBotLive((prev) => (!url ? null : prev && prev.pageId === r.pageId ? prev : { url, pageId: r.pageId }));
        };
        void tick();
        const timer = setInterval(tick, 3000);
        return () => {
            stopped = true;
            clearInterval(timer);
            setBotLive(null);
        };
    }, [botRunning]);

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

    // Connect Facebook: the cloud browser opens facebook.com/login in the bot panel.
    const onConnected = useCallback(
        (message: string) => {
            toast.show(message || t("connectedToast"));
            void refreshAccount();
        },
        [refreshAccount, t, toast]
    );
    const cloud = useCloudConnect(onConnected, { startFailed: tc("startFailed"), checkFailed: tc("checkFailed"), sessionEnded: tc("sessionEnded") });
    function connect() {
        setSettingsOpen(false);
        cloud.start();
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
                    <button type="button" className="btn btn-sm btn-primary" onClick={connect} disabled={cloud.active}>
                        <LogIn size={14} /> {t(problem === "checkpoint" ? "resolve" : "reconnect")}
                    </button>
                </div>
            )}

            <div className="fbv-layout">
                <div className="fbv-work">
                    {onboarding && (
                        <div className="fbv-banner fbv-banner--info" role="status">
                            <span className="fbv-banner-text">{t(`onboarding.${onboarding.key}`)}</span>
                            <button type="button" className="btn btn-sm btn-primary" onClick={onboarding.action} disabled={cloud.active}>
                                {t(`onboardingAction.${onboarding.key}`)}
                            </button>
                        </div>
                    )}
                    {cars}
                </div>

                <aside className="fbv-bot" aria-label={t("botColumn")}>
                    <BotBrowser
                        liveViewUrl={cloud.liveViewUrl ?? botLive?.url ?? null}
                        controlByDefault={cloud.active}
                        statusText={cloud.active ? tc(cloud.liveViewUrl ? "yourTurn" : "opening") : runningJob?.progress?.message ?? null}
                        nextText={nextJob ? tJob(nextJob.type) : null}
                        paused={connected ? account.paused : null}
                        onTogglePause={togglePause}
                    >
                        {cloud.active ? (
                            <>
                                {cloud.liveViewUrl && <p className="fbv-note fbv-m0">{tc("hint")}</p>}
                                <div className="fbv-inline">
                                    {cloud.liveViewUrl ? (
                                        <button type="button" className="btn btn-sm btn-primary" onClick={cloud.finish} disabled={cloud.checking}>
                                            {cloud.checking ? <Loader2 size={14} className="fbx-spin" /> : <CheckCircle2 size={14} />} {tc("done")}
                                        </button>
                                    ) : (
                                        <span className="fbv-inline"><Loader2 size={15} className="fbx-spin" aria-hidden /> {tc("opening")}</span>
                                    )}
                                    <button type="button" className="btn btn-sm btn-ghost" onClick={cloud.cancel}>{tc("cancel")}</button>
                                </div>
                                {cloud.note && <p className="fbv-banner fbv-banner--warn fbv-m0">{cloud.note}</p>}
                            </>
                        ) : (
                            !connected && (
                                <button type="button" className="btn btn-primary" onClick={connect}>
                                    <LogIn size={16} /> {account.everConnected ? t("reconnect") : t("connect")}
                                </button>
                            )
                        )}
                        {cloud.error && <p className="fbv-banner fbv-banner--danger fbv-m0">{cloud.error}</p>}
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
                            <FbSettings initialAccount={account} compact onConnect={connect} />
                        </div>
                        <div className="fbv-drawer-foot">
                            <button type="button" className="btn btn-outline" onClick={closeSettings}>{t("close")}</button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}
