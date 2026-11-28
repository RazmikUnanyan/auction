"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { CheckCircle2, Circle, CircleAlert, Loader2, LogIn, PauseCircle, PlayCircle, Settings, X } from "lucide-react";
import type { AccountDto, JobDto } from "@/lib/facebook/account";
import type { FbCarListItem } from "@/lib/facebook/cars";
import type { FbGroupDto } from "@/lib/facebook/groups";
import type { CarDetailData } from "@/lib/facebook/carDetail";
import { isCarGroup } from "@/lib/facebook/constants";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";
import CarsTable from "@/components/facebook/CarsTable";
import CarDetail from "@/components/facebook/CarDetail";
import GroupsManager from "@/components/facebook/GroupsManager";
import FbSettings from "@/components/facebook/FbSettings";
import BotBrowser from "@/components/facebook/BotBrowser";
import PublishSheet from "@/components/facebook/PublishSheet";
import type { FbCarDto } from "@/lib/facebook/cars";

type Defaults = { zip: string; city: string; condition: string };
type StepKey = "connect" | "sync" | "pick" | "addCar" | "publish";

function isActive(j: JobDto) {
    return j.status === "queued" || j.status === "running";
}

export default function FbWorkspace({
    initialAccount,
    initialCars,
    initialGroups,
    initialJobs,
    defaults,
    openCarId,
    openSettings,
}: {
    initialAccount: AccountDto;
    initialCars: FbCarListItem[];
    initialGroups: FbGroupDto[];
    initialJobs: JobDto[];
    defaults: Defaults;
    openCarId: string | null;
    openSettings: boolean;
}) {
    const t = useTranslations("facebook.workspace");
    const tJob = useTranslations("facebook.overview.jobTypes");
    const format = useFormatter();
    const toast = useFbToast();
    const [account, setAccount] = useState(initialAccount);
    const [cars, setCars] = useState(initialCars);
    const [groupsSnapshot, setGroupsSnapshot] = useState(initialGroups);
    const [jobs, setJobs] = useState(initialJobs);
    const [adding, setAdding] = useState(false);
    const [carId, setCarId] = useState<string | null>(openCarId);
    const [carData, setCarData] = useState<CarDetailData | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(openSettings);
    const [busy, setBusy] = useState(false);
    const [publishCar, setPublishCar] = useState<FbCarDto | null>(null);

    // Reloads one car (after publish progress) into the list, the drawer and the sheet.
    const reloadCar = useCallback(async (id: string) => {
        const d = await fbApi<CarDetailData>(`/cars/${id}/detail`).catch(() => null);
        if (!d) return;
        setCars((list) => list.map((c) => (c.id === id ? { ...c, ...d.car } : c)));
        setCarData((cur) => (cur && cur.car.id === id ? d : cur));
        setPublishCar((cur) => (cur && cur.id === id ? d.car : cur));
    }, []);

    const activeJobs = useMemo(() => jobs.filter(isActive), [jobs]);
    const anyActive = activeJobs.length > 0;
    const connectJob = activeJobs.find((j) => j.type === "connect_account") ?? null;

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
                const finished = res.jobs.filter((j) => wasActive.has(j.id) && !isActive(j));
                for (const j of finished) {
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

    // Car drawer: load its data whenever a car is opened.
    useEffect(() => {
        if (!carId) return;
        let stopped = false;
        fbApi<CarDetailData>(`/cars/${carId}/detail`)
            .then((d) => !stopped && setCarData(d))
            .catch(() => {
                if (stopped) return;
                toast.show(t("carNotFound"), "error");
                setCarId(null);
            });
        return () => {
            stopped = true;
        };
    }, [carId, t, toast]);

    const closeCar = useCallback(() => {
        setCarId(null);
        setCarData(null);
    }, []);
    useEffect(() => {
        if (!carId && !settingsOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            if (settingsOpen) setSettingsOpen(false);
            else closeCar();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [carId, settingsOpen, closeCar]);

    async function connect() {
        setBusy(true);
        try {
            const res = await fbApi<{ job: JobDto }>("/account/connect", { method: "POST" });
            setJobs((list) => [res.job, ...list.filter((j) => j.id !== res.job.id)]);
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("jobFailed"), "error");
        } finally {
            setBusy(false);
        }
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
    const statusKey = connected ? (account.paused ? "paused" : "connected") : account.status === "checkpoint" ? "checkpoint" : account.everConnected ? "needs_login" : "not_connected";

    const steps: { key: StepKey; done: boolean; action?: () => void }[] = [
        { key: "connect", done: connected, action: connect },
        { key: "sync", done: groupsSnapshot.length > 0, action: () => document.getElementById("fbw-groups")?.scrollIntoView({ behavior: "smooth" }) },
        { key: "pick", done: groupsSnapshot.some((g) => g.enabled && isCarGroup(g.category)), action: () => document.getElementById("fbw-groups")?.scrollIntoView({ behavior: "smooth" }) },
        { key: "addCar", done: cars.length > 0, action: () => setAdding(true) },
        {
            key: "publish",
            done: cars.some((c) => c.marketplaceUrl),
            action: cars.some((c) => !c.marketplaceUrl && c.status !== "sold") ? () => setPublishCar(cars.find((c) => !c.marketplaceUrl && c.status !== "sold") ?? null) : undefined,
        },
    ];
    const doneCount = steps.filter((s) => s.done).length;
    const nextStep = steps.find((s) => !s.done);
    const runningJob = activeJobs.find((j) => j.status === "running") ?? activeJobs[0] ?? null;

    return (
        <div className="fbw">
            <header className="fbw-head">
                <div>
                    <h1 className="page-title">{t("title")}</h1>
                    <p className="page-subtitle">{t("subtitle")}</p>
                </div>
                <div className="fbw-head-actions">
                    <span className={`fbm-chip fbm-chip--${statusKey === "connected" ? "connected" : statusKey === "paused" ? "paused" : statusKey === "not_connected" ? "not_connected" : "needs_attention"}`}>
                        {t(`status.${statusKey}`)}
                    </span>
                    {connected && (
                        <button type="button" className={"btn btn-sm " + (account.paused ? "btn-primary" : "btn-outline")} onClick={togglePause} title={t("pauseHint")}>
                            {account.paused ? <><PlayCircle size={15} /> {t("resume")}</> : <><PauseCircle size={15} /> {t("pause")}</>}
                        </button>
                    )}
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSettingsOpen(true)}>
                        <Settings size={15} /> {t("settings")}
                    </button>
                </div>
            </header>

            {(statusKey === "checkpoint" || statusKey === "needs_login") && (
                <div className="fbm-banner fbm-banner--danger" role="alert">
                    <CircleAlert size={16} />
                    <span>{t(statusKey === "checkpoint" ? "checkpointBanner" : "needsLoginBanner")}</span>
                    <div className="fbm-spacer" />
                    <button type="button" className="btn btn-sm btn-primary" onClick={connect} disabled={busy || Boolean(connectJob)}>
                        <LogIn size={14} /> {t(statusKey === "checkpoint" ? "resolve" : "reconnect")}
                    </button>
                </div>
            )}

            {doneCount < steps.length && (
                <ol className="fbw-steps" aria-label={t("stepsLabel", { done: doneCount, total: steps.length })}>
                    {steps.map((s, i) => {
                        const isNext = s === nextStep;
                        return (
                            <li key={s.key} className={"fbw-step" + (s.done ? " is-done" : "") + (isNext ? " is-next" : "")}>
                                {s.done ? <CheckCircle2 size={18} className="fbw-step-icon" /> : <Circle size={18} className="fbw-step-icon" />}
                                <div className="fbw-step-body">
                                    <span className="fbw-step-title">{i + 1}. {t(`steps.${s.key}`)}</span>
                                    {isNext && s.action && (
                                        <button type="button" className="btn btn-sm btn-primary fbw-step-btn" onClick={s.action} disabled={busy || (s.key === "connect" && Boolean(connectJob))}>
                                            {t(`stepAction.${s.key}`)}
                                        </button>
                                    )}
                                    {isNext && !s.action && <span className="fbm-muted fbm-xs">{t("soon")}</span>}
                                </div>
                            </li>
                        );
                    })}
                </ol>
            )}

            <div className="fbw-grid">
                <div className="fbw-main">
                    <section className="fbw-section" aria-labelledby="fbw-cars-title">
                        <div className="fbw-section-head">
                            <h2 id="fbw-cars-title" className="fbm-h2">{t("carsTitle")} <span className="fbm-count">{cars.length}</span></h2>
                        </div>
                        <CarsTable cars={cars} setCars={setCars} defaults={defaults} adding={adding} setAdding={setAdding} onOpenCar={(id) => setCarId(id)} onPublish={(car) => setPublishCar(car)} />
                    </section>

                    <section className="fbw-section" id="fbw-groups">
                        <GroupsManager
                            initialGroups={initialGroups}
                            initialJob={initialJobs.find((j) => j.type === "sync_groups" && isActive(j)) ?? null}
                            connected={connected}
                            paused={account.paused}
                            onGroupsChange={setGroupsSnapshot}
                        />
                    </section>
                </div>

                <aside className="fbw-rail">
                    <BotBrowser statusText={runningJob?.progress?.message ?? null} />
                    {!connected && !connectJob && (
                        <button type="button" className="btn btn-primary fbw-connect" onClick={connect} disabled={busy}>
                            {busy ? <Loader2 size={16} className="fbm-spin" /> : <LogIn size={16} />} {account.everConnected ? t("reconnect") : t("connect")}
                        </button>
                    )}
                    {connectJob && (
                        <div className="fbw-connecting">
                            <Loader2 size={15} className="fbm-spin" />
                            <span className="fbm-small">{connectJob.status === "queued" ? t("waitingBot") : t("loginHere")}</span>
                            <div className="fbm-spacer" />
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => cancelJob(connectJob)}>{t("cancel")}</button>
                        </div>
                    )}

                    <section className="card fbw-activity" aria-labelledby="fbw-activity-title">
                        <h2 id="fbw-activity-title" className="fbm-h3">{t("activity")}</h2>
                        {jobs.length === 0 ? (
                            <p className="fbm-muted fbm-small">{t("activityEmpty")}</p>
                        ) : (
                            <ul className="fbw-feed">
                                {jobs.slice(0, 10).map((j) => (
                                    <li key={j.id} className={`fbw-feed-item is-${j.status}`}>
                                        <span className={`fbw-feed-dot fbw-feed-dot--${j.status}`} aria-hidden />
                                        <div className="fbw-feed-body">
                                            <div className="fbw-feed-row">
                                                <strong>{tJob(j.type)}</strong>
                                                <span className="fbm-muted fbm-xs">{format.relativeTime(new Date(j.finishedAt ?? j.startedAt ?? j.createdAt))}</span>
                                            </div>
                                            <div className="fbm-muted fbm-xs fbw-feed-msg">
                                                {isActive(j) ? (j.progress?.message ?? t("waitingBot")) : (j.userMessage ?? t(`jobStatus.${j.status}`))}
                                            </div>
                                            {j.screenshotUrl && <a className="fbm-link fbm-xs" href={j.screenshotUrl} target="_blank" rel="noreferrer">{t("screenshot")}</a>}
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                </aside>
            </div>

            {carId && (
                <div className="fbm-drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && closeCar()}>
                    <aside className="fbm-drawer fbw-car-drawer" role="dialog" aria-modal="true" aria-label={t("carDrawer")}>
                        <div className="fbm-drawer-body">
                            {carData && carData.car.id === carId ? (
                                <CarDetail
                                    key={carId}
                                    initialCar={carData.car}
                                    posts={carData.posts}
                                    groups={carData.groups}
                                    onClose={closeCar}
                                    onChanged={(car) => setCars((list) => list.map((c) => (c.id === car.id ? { ...c, ...car } : c)))}
                                    onPublish={(car) => setPublishCar(car)}
                                    onDeleted={(id) => {
                                        setCars((list) => list.filter((c) => c.id !== id));
                                        closeCar();
                                    }}
                                />
                            ) : (
                                <div className="fbw-loading"><Loader2 size={20} className="fbm-spin" /></div>
                            )}
                        </div>
                    </aside>
                </div>
            )}

            {publishCar && (
                <PublishSheet
                    car={publishCar}
                    connected={connected}
                    paused={account.paused}
                    onClose={() => setPublishCar(null)}
                    onEdit={() => {
                        const id = publishCar.id;
                        setPublishCar(null);
                        setCarId(id);
                    }}
                    onPublished={(id) => void reloadCar(id)}
                />
            )}

            {settingsOpen && (
                <div className="fbm-drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && setSettingsOpen(false)}>
                    <aside className="fbm-drawer fbw-settings-drawer" role="dialog" aria-modal="true" aria-labelledby="fbw-settings-title">
                        <header className="fbm-drawer-head">
                            <h2 id="fbw-settings-title" className="fbm-h2">{t("settings")}</h2>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setSettingsOpen(false); void refreshAccount(); }} aria-label={t("close")}><X size={16} /></button>
                        </header>
                        <div className="fbm-drawer-body">
                            <FbSettings initialAccount={account} initialJob={connectJob} compact />
                        </div>
                    </aside>
                </div>
            )}
        </div>
    );
}
