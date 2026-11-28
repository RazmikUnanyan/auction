"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { CircleAlert, Loader2, LogIn, Settings, X } from "lucide-react";
import type { AccountDto, JobDto } from "@/lib/facebook/account";
import type { FbCarDto, FbCarListItem } from "@/lib/facebook/cars";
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
import GroupPostingSettings from "@/components/facebook/GroupPostingSettings";

// The whole Facebook module on one page (redesign v2): Cars | Groups tabs on
// the left, the bot (live view, now/next, recent activity) on the right, and
// every detail in a 440 px drawer.

type Defaults = { zip: string; city: string; condition: string };
type Tab = "cars" | "groups";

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
    initialTab,
}: {
    initialAccount: AccountDto;
    initialCars: FbCarListItem[];
    initialGroups: FbGroupDto[];
    initialJobs: JobDto[];
    defaults: Defaults;
    openCarId: string | null;
    openSettings: boolean;
    initialTab: Tab;
}) {
    const t = useTranslations("facebook.workspace");
    const tJob = useTranslations("facebook.overview.jobTypes");
    const format = useFormatter();
    // Explicit "now" for relative times (next-intl warns without one); ticks every minute.
    const now = useNow({ updateInterval: 60_000 });
    const toast = useFbToast();
    const [account, setAccount] = useState(initialAccount);
    const [cars, setCars] = useState(initialCars);
    const [groupsSnapshot, setGroupsSnapshot] = useState(initialGroups);
    const [jobs, setJobs] = useState(initialJobs);
    const [tab, setTab] = useState<Tab>(initialTab);
    const [postingSaving, setPostingSaving] = useState(false);

    // The tab lives in ?tab= so a reload or a shared link keeps it. History API
    // only: no server round trip.
    const selectTab = useCallback((next: Tab) => {
        setTab(next);
        const url = new URL(window.location.href);
        if (next === "cars") url.searchParams.delete("tab");
        else url.searchParams.set("tab", next);
        window.history.replaceState(window.history.state, "", url);
    }, []);
    const [adding, setAdding] = useState(false);
    const [carId, setCarId] = useState<string | null>(openCarId);
    const [carData, setCarData] = useState<CarDetailData | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(openSettings);
    const [busy, setBusy] = useState(false);
    const [publishCar, setPublishCar] = useState<FbCarDto | null>(null);

    const activeJobs = useMemo(() => jobs.filter(isActive), [jobs]);
    const anyActive = activeJobs.length > 0;
    const connectJob = activeJobs.find((j) => j.type === "connect_account") ?? null;
    const runningJob = activeJobs.find((j) => j.status === "running") ?? null;
    const nextJob = activeJobs.find((j) => j.status === "queued" && j.id !== runningJob?.id) ?? null;

    const refreshAccount = useCallback(async () => {
        const res = await fbApi<{ account: AccountDto }>("/account").catch(() => null);
        if (res) setAccount(res.account);
    }, []);

    // Reloads one car (after publish progress) into the list, the drawer and the sheet.
    const reloadCar = useCallback(async (id: string) => {
        const d = await fbApi<CarDetailData>(`/cars/${id}/detail`).catch(() => null);
        if (!d) return;
        setCars((list) => list.map((c) => (c.id === id ? { ...c, ...d.car } : c)));
        setCarData((cur) => (cur && cur.car.id === id ? d : cur));
        setPublishCar((cur) => (cur && cur.id === id ? d.car : cur));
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
    const closeSettings = useCallback(() => {
        setSettingsOpen(false);
        void refreshAccount();
    }, [refreshAccount]);

    // Escape closes the top-most drawer (the publish sheet handles its own).
    useEffect(() => {
        if ((!carId && !settingsOpen) || publishCar) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            if (settingsOpen) closeSettings();
            else closeCar();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [carId, settingsOpen, publishCar, closeCar, closeSettings]);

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
    const problem = account.status === "checkpoint" ? "checkpoint" : !connected && account.everConnected ? "needs_login" : null;

    const carGroups = groupsSnapshot.filter((g) => g.status === "active" && isCarGroup(g.category));
    const groupsOn = carGroups.filter((g) => g.enabled).length;
    // One next step instead of a stepper, only while setup is incomplete.
    const onboarding: { key: "connect" | "sync" | "pick"; action: () => void } | null = !connected
        ? { key: "connect", action: connect }
        : groupsSnapshot.length === 0
          ? { key: "sync", action: () => selectTab("groups") }
          : groupsOn === 0
            ? { key: "pick", action: () => selectTab("groups") }
            : null;

    return (
        <div className="fbv">
            <header className="inv-header fbv-inv-header">
                <div className="inv-header-main">
                    <h1 className="inv-title">
                        {t("title")} <span className="inv-count">{cars.length}</span>
                    </h1>
                    <div className="inv-sync-msg">{connected ? t("subtitleConnected") : t("subtitle")}</div>
                </div>
                <div className="inv-header-side">
                    <button type="button" className="inv-btn" onClick={() => setSettingsOpen(true)}>
                        <Settings size={15} /> {t("settings")}
                    </button>
                </div>
            </header>

            {problem && (
                <div className="fbv-banner fbv-banner--danger" role="alert">
                    <CircleAlert size={16} aria-hidden />
                    <span style={{ flex: 1, minWidth: 200 }}>{t(problem === "checkpoint" ? "checkpointBanner" : "needsLoginBanner")}</span>
                    <button type="button" className="btn btn-sm btn-primary" onClick={connect} disabled={busy || Boolean(connectJob)}>
                        <LogIn size={14} /> {t(problem === "checkpoint" ? "resolve" : "reconnect")}
                    </button>
                </div>
            )}

            <div className="fbv-layout">
                <div className="fbv-work">
                    {onboarding && (
                        <div className="fbv-banner fbv-banner--info" role="status">
                            <span className="fbv-banner-text">{t(`onboarding.${onboarding.key}`)}</span>
                            <button type="button" className="btn btn-sm btn-primary" onClick={onboarding.action} disabled={busy || (onboarding.key === "connect" && Boolean(connectJob))}>
                                {t(`onboardingAction.${onboarding.key}`)}
                            </button>
                        </div>
                    )}

                    <div className="seg fbv-seg" role="tablist" aria-label={t("sections")}>
                        <button type="button" role="tab" id="fbv-tab-cars" aria-controls="fbv-panel-cars" aria-selected={tab === "cars"} className={"seg-btn" + (tab === "cars" ? " is-active" : "")} onClick={() => selectTab("cars")}>
                            {t("tabCars")} <span className="seg-count">{cars.length}</span>
                        </button>
                        <button type="button" role="tab" id="fbv-tab-groups" aria-controls="fbv-panel-groups" aria-selected={tab === "groups"} className={"seg-btn" + (tab === "groups" ? " is-active" : "")} onClick={() => selectTab("groups")}>
                            {t("tabGroups")} <span className="seg-count">{t("groupsOn", { on: groupsOn, total: carGroups.length })}</span>
                        </button>
                    </div>

                    <div role="tabpanel" id="fbv-panel-cars" aria-labelledby="fbv-tab-cars" hidden={tab !== "cars"}>
                        <CarsTable cars={cars} setCars={setCars} defaults={defaults} adding={adding} setAdding={setAdding} onOpenCar={(id) => setCarId(id)} />
                    </div>
                    <div role="tabpanel" id="fbv-panel-groups" aria-labelledby="fbv-tab-groups" hidden={tab !== "groups"}>
                        <GroupsManager
                            initialGroups={initialGroups}
                            initialJob={initialJobs.find((j) => j.type === "sync_groups" && isActive(j)) ?? null}
                            connected={connected}
                            paused={account.paused}
                            frequency={account.defaultFrequency}
                            onGroupsChange={setGroupsSnapshot}
                            onOpenSettings={() => document.getElementById("fbv-posting")?.scrollIntoView({ behavior: "smooth", block: "center" })}
                        />
                        <section className="fbv-card fbv-posting" id="fbv-posting">
                            <GroupPostingSettings
                                key={`${account.defaultFrequency}-${account.maxPostsPerDay}`}
                                formId="fbv-posting-form"
                                groups={groupsSnapshot}
                                frequency={account.defaultFrequency}
                                maxPostsPerDay={account.maxPostsPerDay}
                                onBusyChange={setPostingSaving}
                                onSaved={(groups, patch) => {
                                    setGroupsSnapshot(groups);
                                    setAccount((a) => ({ ...a, ...patch }));
                                }}
                            />
                            <div>
                                <button type="submit" form="fbv-posting-form" className="inv-analysis" disabled={postingSaving}>
                                    {postingSaving && <Loader2 size={15} className="fbx-spin" />} {t("save")}
                                </button>
                            </div>
                        </section>
                    </div>
                </div>

                <aside className="fbv-bot" aria-label={t("botColumn")}>
                    <BotBrowser
                        statusText={runningJob?.progress?.message ?? null}
                        nextText={nextJob ? tJob(nextJob.type) : null}
                        paused={connected ? account.paused : null}
                        onTogglePause={togglePause}
                    >
                        {!connected && !connectJob && (
                            <button type="button" className="btn btn-primary" onClick={connect} disabled={busy}>
                                {busy ? <Loader2 size={16} className="fbx-spin" /> : <LogIn size={16} />} {account.everConnected ? t("reconnect") : t("connect")}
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

            {carId && (
                <div className="fbv-overlay">
                    <button type="button" className="fbv-overlay-bg" aria-label={t("close")} onClick={closeCar} />
                    <div className="fbv-drawer fbv-drawer--wide" role="dialog" aria-modal="true" aria-labelledby="fbv-car-title">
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
                            <div className="fbw-loading"><Loader2 size={20} className="fbx-spin" /></div>
                        )}
                    </div>
                </div>
            )}

            {publishCar && (
                <PublishSheet
                    car={publishCar}
                    connected={connected}
                    paused={account.paused}
                    groupsOn={groupsOn}
                    onClose={() => setPublishCar(null)}
                    onEdit={() => {
                        const id = publishCar.id;
                        setPublishCar(null);
                        setCarId(id);
                    }}
                    onEditGroups={() => {
                        setPublishCar(null);
                        closeCar();
                        selectTab("groups");
                    }}
                    onPublished={(id) => void reloadCar(id)}
                />
            )}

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
        </div>
    );
}
