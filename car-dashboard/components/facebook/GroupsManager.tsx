"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Car, ChevronDown, ChevronRight, ExternalLink, Loader2, RefreshCw, Search, Sparkles, Users } from "lucide-react";
import type { FbGroupDto } from "@/lib/facebook/groups";
import type { JobDto } from "@/lib/facebook/account";
import { CAR_GROUP_CATEGORIES, GROUP_FREQUENCIES, isCarGroup, type GroupFrequency } from "@/lib/facebook/constants";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";
import { useJobPolling } from "@/components/facebook/useJobPolling";
import { Link } from "@/i18n/navigation";

type Settings = Pick<FbGroupDto, "enabled" | "frequency" | "daysOfWeek" | "windowStart" | "windowEnd" | "maxPerDay">;
type Draft = Record<string, Partial<Settings>>;
type RelFilter = "all" | "high" | "medium" | "low";

const DAYS = [1, 2, 3, 4, 5, 6, 0] as const; // Mon first
const SETTING_KEYS = ["enabled", "frequency", "daysOfWeek", "windowStart", "windowEnd", "maxPerDay"] as const;

function toTime(min: number): string {
    const m = Math.min(min, 1439);
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
function fromTime(v: string): number {
    const [h, m] = v.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
}
function same(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

export default function GroupsManager({
    initialGroups,
    initialJob,
    connected,
    paused,
    onGroupsChange,
}: {
    initialGroups: FbGroupDto[];
    initialJob: JobDto | null;
    connected: boolean;
    paused: boolean;
    onGroupsChange?: (groups: FbGroupDto[]) => void;
}) {
    const t = useTranslations("facebook.groups");
    const format = useFormatter();
    const toast = useFbToast();
    const [groups, setGroups] = useState(initialGroups);
    const [draft, setDraft] = useState<Draft>({});
    const [query, setQuery] = useState("");
    const [rel, setRel] = useState<RelFilter>("all");
    const [category, setCategory] = useState<string>("all");
    const [location, setLocation] = useState<string>("all");
    const [showLeft, setShowLeft] = useState(false);
    const [expanded, setExpanded] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [classifying, setClassifying] = useState(false);
    const [startedJob, setStartedJob] = useState<JobDto | null>(initialJob);
    useEffect(() => {
        onGroupsChange?.(groups);
    }, [groups, onGroupsChange]);

    const classify = useCallback(async () => {
        setClassifying(true);
        try {
            const res = await fbApi<{ result: { prefiltered: number; ai: number; pending: number; aiError: string | null }; groups: FbGroupDto[] }>("/groups/classify", { method: "POST" });
            setGroups(res.groups);
            if (res.result.aiError) toast.show(res.result.aiError, "error");
            else if (res.result.prefiltered + res.result.ai > 0) toast.show(t("classified", { count: res.result.prefiltered + res.result.ai }));
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("actionFailed"), "error");
        } finally {
            setClassifying(false);
        }
    }, [t, toast]);

    const onFinished = useCallback(
        async (job: JobDto) => {
            if (job.status === "succeeded") {
                toast.show(job.userMessage ?? t("synced"));
                const res = await fbApi<{ groups: FbGroupDto[] }>("/groups");
                setGroups(res.groups);
                await classify();
            } else if (job.status !== "cancelled") {
                toast.show(job.userMessage ?? t("syncFailed"), "error");
            }
        },
        [classify, t, toast]
    );
    const job = useJobPolling(startedJob, onFinished);
    const syncing = job?.status === "queued" || job?.status === "running";

    async function sync() {
        try {
            const res = await fbApi<{ job: JobDto }>("/groups/sync", { method: "POST" });
            setStartedJob(res.job);
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("syncFailed"), "error");
        }
    }

    const value = useCallback((g: FbGroupDto): Settings => ({ ...pickSettings(g), ...draft[g.id] }), [draft]);

    function change(g: FbGroupDto, patch: Partial<Settings>) {
        setDraft((d) => {
            const next = { ...d[g.id], ...patch };
            // Drop keys equal to the saved value so "dirty" stays accurate.
            for (const k of SETTING_KEYS) if (k in next && same(next[k], g[k])) delete next[k];
            const out = { ...d };
            if (Object.keys(next).length) out[g.id] = next;
            else delete out[g.id];
            return out;
        });
    }

    // Only car-themed groups are shown; the rest are counted in a note.
    const carGroups = useMemo(() => groups.filter((g) => isCarGroup(g.category)), [groups]);
    const active = useMemo(() => carGroups.filter((g) => g.status === "active"), [carGroups]);
    const leftCount = carGroups.length - active.length;
    const hiddenCount = useMemo(() => groups.filter((g) => g.status === "active" && g.category !== null && !isCarGroup(g.category)).length, [groups]);
    const unrated = useMemo(() => groups.filter((g) => g.status === "active" && g.category === null).length, [groups]);
    const locations = useMemo(() => [...new Set(active.map((g) => g.location).filter((l): l is string => Boolean(l)))].sort(), [active]);
    const relCounts = useMemo(() => {
        const m: Record<RelFilter, number> = { all: active.length, high: 0, medium: 0, low: 0 };
        for (const g of active) if (g.relevance) m[g.relevance]++;
        return m;
    }, [active]);

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        return carGroups.filter(
            (g) =>
                (showLeft || g.status === "active") &&
                (rel === "all" || g.relevance === rel) &&
                (category === "all" || g.category === category) &&
                (location === "all" || g.location === location) &&
                (!q || g.name.toLowerCase().includes(q) || (g.location ?? "").toLowerCase().includes(q))
        );
    }, [carGroups, query, rel, category, location, showLeft]);

    const dirtyCount = Object.keys(draft).length;
    const enabledCount = active.filter((g) => value(g).enabled).length;

    function selectRecommended() {
        let n = 0;
        for (const g of active) {
            if (g.relevance === "high" && !value(g).enabled) {
                change(g, { enabled: true });
                n++;
            }
        }
        toast.show(n ? t("recommendedSelected", { count: n }) : t("noRecommended"));
    }

    function bulk(patch: Partial<Settings>) {
        const targets = visible.filter((g) => g.status === "active" && (patch.enabled !== undefined || value(g).enabled));
        for (const g of targets) change(g, patch);
    }

    async function save() {
        const updates = Object.entries(draft).map(([id, d]) => ({ id, ...d }));
        if (!updates.length) return;
        setSaving(true);
        try {
            const res = await fbApi<{ groups: FbGroupDto[] }>("/groups", { method: "PATCH", body: { updates } });
            setGroups(res.groups);
            setDraft({});
            toast.show(t("saved"));
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("actionFailed"), "error");
        } finally {
            setSaving(false);
        }
    }

    const syncButton = (
        <button type="button" className="btn btn-primary" onClick={sync} disabled={syncing || !connected || paused} title={!connected ? t("connectFirst") : paused ? t("pausedHint") : undefined}>
            {syncing ? <Loader2 size={16} className="fbm-spin" /> : <RefreshCw size={16} />} {groups.length ? t("resync") : t("sync")}
        </button>
    );

    return (
        <div className="fbm-stack fbm-groups">
            <section className="card fbm-card fbm-groups-hero">
                <div className="fbm-groups-hero-text">
                    <h2 className="fbm-h2">{t("title")}</h2>
                    <p className="fbm-muted fbm-small">{t("intro")}</p>
                    {!connected && (
                        <p className="fbm-banner fbm-banner--warn">
                            {t("connectFirst")} <Link href="/facebook/settings" className="fbm-link">{t("openSettings")}</Link>
                        </p>
                    )}
                </div>
                <div className="fbm-groups-hero-actions">
                    {syncButton}
                    {groups.length > 0 && unrated > 0 && (
                        <button type="button" className="btn btn-outline" onClick={classify} disabled={classifying || syncing}>
                            {classifying ? <Loader2 size={16} className="fbm-spin" /> : <Sparkles size={16} />} {t("classifyRest", { count: unrated })}
                        </button>
                    )}
                </div>
                {syncing && job && (
                    <div className="fbm-job fbm-groups-job">
                        <div className="fbm-job-row"><Loader2 size={16} className="fbm-spin" /><span>{job.progress?.message ?? t("waiting")}</span></div>
                        <div className="fbm-progress fbm-progress--inline" role="progressbar" aria-valuenow={job.progress?.percent ?? 0} aria-valuemin={0} aria-valuemax={100}>
                            <div className="fbm-progress-bar" style={{ width: `${job.progress?.percent ?? 5}%` }} />
                        </div>
                        <p className="fbm-muted fbm-small">{t("syncReadOnly")}</p>
                    </div>
                )}
                {classifying && <p className="fbm-muted fbm-small fbm-groups-job"><Sparkles size={14} /> {t("classifying")}</p>}
            </section>

            {(hiddenCount > 0 || unrated > 0) && carGroups.length > 0 && (
                <p className="fbm-muted fbm-small fbm-carnote">
                    <Car size={14} /> {t("carOnlyNote")}
                    {hiddenCount > 0 && <> · {t("hiddenNonCar", { count: hiddenCount })}</>}
                    {unrated > 0 && <> · {t("notRatedYet", { count: unrated })}</>}
                </p>
            )}

            {carGroups.length === 0 ? (
                <div className="card empty-state">
                    <Users size={32} className="empty-state-icon" />
                    <div className="empty-state-title">{groups.length === 0 ? t("emptyTitle") : unrated > 0 ? t("ratingTitle") : t("noCarTitle")}</div>
                    <div className="empty-state-subtitle">
                        {groups.length === 0 ? t("emptyText") : unrated > 0 ? t("ratingText", { count: unrated }) : t("noCarText", { count: hiddenCount })}
                    </div>
                    {groups.length > 0 && unrated > 0 ? (
                        <button type="button" className="btn btn-primary" onClick={classify} disabled={classifying || syncing}>
                            {classifying ? <Loader2 size={16} className="fbm-spin" /> : <Sparkles size={16} />} {t("classifyRest", { count: unrated })}
                        </button>
                    ) : syncButton}
                </div>
            ) : (
                <>
                    <div className="fbm-toolbar">
                        <div className="fbm-search">
                            <Search size={15} />
                            <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
                        </div>
                        <div className="fbm-segment" role="tablist" aria-label={t("relevance")}>
                            {(["all", "high", "medium", "low"] as const).map((r) => (
                                <button key={r} type="button" role="tab" aria-selected={rel === r} className={"fbm-segment-item" + (rel === r ? " is-active" : "")} onClick={() => setRel(r)}>
                                    {r !== "all" && <span className={`fbm-dot fbm-dot--${r}`} aria-hidden />}
                                    {t(`rel.${r}`)}
                                    <span className="fbm-count">{relCounts[r]}</span>
                                </button>
                            ))}
                        </div>
                        <select className="input fbm-sort" value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t("category")}>
                            <option value="all">{t("allCategories")}</option>
                            {CAR_GROUP_CATEGORIES.map((c) => <option key={c} value={c}>{t(`cat.${c}`)}</option>)}
                        </select>
                        {locations.length > 0 && (
                            <select className="input fbm-sort" value={location} onChange={(e) => setLocation(e.target.value)} aria-label={t("location")}>
                                <option value="all">{t("allLocations")}</option>
                                {locations.map((l) => <option key={l} value={l}>{l}</option>)}
                            </select>
                        )}
                        {leftCount > 0 && (
                            <label className="fbm-check fbm-small">
                                <input type="checkbox" checked={showLeft} onChange={(e) => setShowLeft(e.target.checked)} /> {t("showLeft", { count: leftCount })}
                            </label>
                        )}
                    </div>

                    <div className="fbm-bulkbar">
                        <span className="fbm-small"><strong>{enabledCount}</strong> {t("enabledOf", { total: active.length })}</span>
                        <div className="fbm-spacer" />
                        <button type="button" className="btn btn-sm btn-outline" onClick={selectRecommended}><Sparkles size={14} /> {t("selectRecommended")}</button>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => bulk({ enabled: true })}>{t("enableShown")}</button>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => bulk({ enabled: false })}>{t("disableShown")}</button>
                        <select
                            className="input fbm-sort fbm-input-sm"
                            value=""
                            onChange={(e) => e.target.value && bulk({ frequency: e.target.value as GroupFrequency })}
                            aria-label={t("setFrequency")}
                        >
                            <option value="">{t("setFrequency")}</option>
                            {GROUP_FREQUENCIES.filter((f) => f !== "custom").map((f) => <option key={f} value={f}>{t(`freq.${f}`)}</option>)}
                        </select>
                    </div>

                    <div className="card table-wrap">
                        <table className="fbm-table fbm-groups-table">
                            <thead>
                                <tr>
                                    <th className="fbm-col-check">{t("col.post")}</th>
                                    <th>{t("col.name")}</th>
                                    <th>{t("col.category")}</th>
                                    <th>{t("col.relevance")}</th>
                                    <th>{t("col.frequency")}</th>
                                    <th>{t("col.lastPost")}</th>
                                    <th>{t("col.lastResult")}</th>
                                    <th aria-label={t("col.settings")} />
                                </tr>
                            </thead>
                            <tbody>
                                {visible.map((g) => {
                                    const v = value(g);
                                    const dirty = Boolean(draft[g.id]);
                                    const isOpen = expanded === g.id;
                                    const left = g.status === "left";
                                    return (
                                        <Fragment key={g.id}>
                                            <tr className={(dirty ? "is-dirty " : "") + (left ? "is-left " : "") + (v.enabled ? "is-on" : "")} onClick={(e) => {
                                                if ((e.target as HTMLElement).closest("a,button,input,select,label")) return;
                                                setExpanded(isOpen ? null : g.id);
                                            }}>
                                                <td className="fbm-col-check">
                                                    <label className="fbm-switch" title={left ? t("leftHint") : undefined}>
                                                        <input type="checkbox" checked={v.enabled} disabled={left} onChange={(e) => change(g, { enabled: e.target.checked })} aria-label={t("enableGroup", { name: g.name })} />
                                                        <span className="fbm-switch-track" aria-hidden />
                                                    </label>
                                                </td>
                                                <td className="fbm-group-name">
                                                    <a href={g.url} target="_blank" rel="noreferrer" className="fbm-car-link">{g.name} <ExternalLink size={11} /></a>
                                                    <div className="fbm-muted fbm-small">
                                                        {[g.memberCount !== null ? t("members", { count: g.memberCount }) : null, g.location, left ? t("left") : null].filter(Boolean).join(" · ") || " "}
                                                    </div>
                                                </td>
                                                <td>{g.category ? <span className={`fbm-tag fbm-tag--${g.category}`}>{t(`cat.${g.category}`)}</span> : <span className="fbm-muted">—</span>}</td>
                                                <td>
                                                    {g.relevance ? (
                                                        <span className={`fbm-rel fbm-rel--${g.relevance}`} title={g.reason ?? undefined}>
                                                            <span className={`fbm-dot fbm-dot--${g.relevance}`} aria-hidden /> {t(`rel.${g.relevance}`)}
                                                        </span>
                                                    ) : <span className="fbm-muted fbm-small">{t("rel.unrated")}</span>}
                                                    {g.reason && <div className="fbm-muted fbm-xs fbm-reason">{g.reason}</div>}
                                                </td>
                                                <td>
                                                    <select className="input fbm-input-sm" value={v.frequency} disabled={left} onChange={(e) => {
                                                        const f = e.target.value as GroupFrequency;
                                                        change(g, f === "custom" && v.daysOfWeek.length === 0 ? { frequency: f, daysOfWeek: [1, 3, 5] } : { frequency: f });
                                                        if (f === "custom") setExpanded(g.id);
                                                    }} aria-label={t("col.frequency")}>
                                                        {GROUP_FREQUENCIES.map((f) => <option key={f} value={f}>{t(`freq.${f}`)}</option>)}
                                                    </select>
                                                </td>
                                                <td className="fbm-small">{g.lastPostedAt ? format.relativeTime(new Date(g.lastPostedAt)) : <span className="fbm-muted">—</span>}</td>
                                                <td>{g.lastResult ? <span className={`fbm-status fbm-post--${g.lastResult}`}>{t(`result.${g.lastResult}`)}</span> : <span className="fbm-muted">—</span>}</td>
                                                <td className="fbm-row-actions">
                                                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setExpanded(isOpen ? null : g.id)} aria-expanded={isOpen} aria-label={t("col.settings")}>
                                                        {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                                    </button>
                                                </td>
                                            </tr>
                                            {isOpen && (
                                                <tr className="fbm-group-settings-row">
                                                    <td colSpan={8}>
                                                        <div className="fbm-group-settings">
                                                            <label className="fbm-field">
                                                                <span className="field-label">{t("window")}</span>
                                                                <span className="fbm-inline">
                                                                    <input type="time" className="input fbm-input-sm" value={toTime(v.windowStart)} step={900} onChange={(e) => change(g, { windowStart: fromTime(e.target.value) })} />
                                                                    <span className="fbm-muted">–</span>
                                                                    <input type="time" className="input fbm-input-sm" value={toTime(v.windowEnd)} step={900} onChange={(e) => change(g, { windowEnd: Math.max(fromTime(e.target.value), 1) })} />
                                                                </span>
                                                                {v.windowEnd - v.windowStart < 30 && <span className="fbm-error fbm-xs">{t("windowTooShort")}</span>}
                                                            </label>
                                                            <label className="fbm-field">
                                                                <span className="field-label">{t("maxPerDay")}</span>
                                                                <select className="input fbm-input-sm" value={v.maxPerDay} onChange={(e) => change(g, { maxPerDay: Number(e.target.value) })}>
                                                                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                                                                </select>
                                                            </label>
                                                            {v.frequency === "custom" && (
                                                                <div className="fbm-field">
                                                                    <span className="field-label">{t("days")}</span>
                                                                    <div className="fbm-days">
                                                                        {DAYS.map((d) => {
                                                                            const on = v.daysOfWeek.includes(d);
                                                                            return (
                                                                                <button key={d} type="button" className={"fbm-day" + (on ? " is-on" : "")} aria-pressed={on}
                                                                                    onClick={() => change(g, { daysOfWeek: on ? v.daysOfWeek.filter((x) => x !== d) : [...v.daysOfWeek, d].sort() })}>
                                                                                    {format.dateTime(new Date(2024, 0, 7 + d), { weekday: "short" })}
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            )}
                                                            <p className="fbm-muted fbm-xs fbm-group-settings-hint">{t("settingsHint")}</p>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </Fragment>
                                    );
                                })}
                                {visible.length === 0 && <tr><td colSpan={8} className="fbm-muted fbm-empty-line">{t("noMatches")}</td></tr>}
                            </tbody>
                        </table>
                    </div>
                </>
            )}

            {dirtyCount > 0 && (
                <div className="fbm-savebar" role="region" aria-label={t("unsaved", { count: dirtyCount })}>
                    <span>{t("unsaved", { count: dirtyCount })}</span>
                    <div className="fbm-spacer" />
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDraft({})} disabled={saving}>{t("discard")}</button>
                    <button type="button" className="btn btn-sm btn-primary" onClick={save} disabled={saving}>
                        {saving ? <Loader2 size={14} className="fbm-spin" /> : null} {t("save")}
                    </button>
                </div>
            )}
        </div>
    );
}

function pickSettings(g: FbGroupDto): Settings {
    return { enabled: g.enabled, frequency: g.frequency, daysOfWeek: g.daysOfWeek, windowStart: g.windowStart, windowEnd: g.windowEnd, maxPerDay: g.maxPerDay };
}
