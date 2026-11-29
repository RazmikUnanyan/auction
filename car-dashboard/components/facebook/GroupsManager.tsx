"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { CalendarClock, ExternalLink, Loader2, RefreshCw, Search, Users } from "lucide-react";
import type { FbGroupDto } from "@/lib/facebook/groups";
import type { JobDto } from "@/lib/facebook/account";
import { isCarGroup } from "@/lib/facebook/constants";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";
import { useJobPolling } from "@/components/facebook/useJobPolling";

// Groups panel (redesign v2). Only car-themed groups the user already belongs
// to. A switch saves at once; the switch in the header turns every listed
// group (or every search match) on, or off when all of them are on.
// "Set schedule" goes to the posting settings (frequency, daily cap, hours).

const COLLAPSED = 8;

export default function GroupsManager({
    initialGroups,
    initialJob,
    connected,
    paused,
    frequency,
    onGroupsChange,
    onOpenSettings,
}: {
    initialGroups: FbGroupDto[];
    initialJob: JobDto | null;
    connected: boolean;
    paused: boolean;
    frequency: string;
    onGroupsChange?: (groups: FbGroupDto[]) => void;
    onOpenSettings: () => void;
}) {
    const t = useTranslations("facebook.groups");
    const format = useFormatter();
    // Explicit "now" for relative times (next-intl warns without one); ticks every minute.
    const now = useNow({ updateInterval: 60_000 });
    const toast = useFbToast();
    const [groups, setGroups] = useState(initialGroups);
    const [startedJob, setStartedJob] = useState<JobDto | null>(initialJob);
    const [classifying, setClassifying] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [query, setQuery] = useState("");
    const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

    useEffect(() => {
        onGroupsChange?.(groups);
    }, [groups, onGroupsChange]);

    const classify = useCallback(async () => {
        setClassifying(true);
        try {
            const res = await fbApi<{ result: { prefiltered: number; ai: number; aiError: string | null }; groups: FbGroupDto[] }>("/groups/classify", { method: "POST" });
            setGroups(res.groups);
            if (res.result.aiError) toast.show(res.result.aiError, "error");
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
                const res = await fbApi<{ groups: FbGroupDto[] }>("/groups").catch(() => null);
                if (res) setGroups(res.groups);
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

    // Switches save immediately (optimistic, rolled back on error).
    async function save(updates: { id: string; enabled: boolean }[], okMessage?: string) {
        const next = new Map(updates.map((u) => [u.id, u.enabled]));
        const prev = groups;
        setGroups((list) => list.map((g) => (next.has(g.id) ? { ...g, enabled: next.get(g.id) ?? g.enabled } : g)));
        setBusy((b) => new Set([...b, ...next.keys()]));
        try {
            const res = await fbApi<{ groups: FbGroupDto[] }>("/groups", { method: "PATCH", body: { updates } });
            setGroups(res.groups);
            if (okMessage) toast.show(okMessage);
        } catch (e) {
            setGroups(prev);
            toast.show(e instanceof FbApiError ? e.message : t("actionFailed"), "error");
        } finally {
            setBusy((b) => new Set([...b].filter((id) => !next.has(id))));
        }
    }

    const carGroups = useMemo(() => groups.filter((g) => g.status === "active" && isCarGroup(g.category)), [groups]);
    const hidden = groups.filter((g) => g.status === "active" && g.category !== null && !isCarGroup(g.category)).length;
    const unrated = groups.filter((g) => g.status === "active" && g.category === null).length;

    const ordered = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = carGroups.filter((g) => !q || g.name.toLowerCase().includes(q) || (g.location ?? "").toLowerCase().includes(q));
        // Turned-on groups first, then by relevance (the list arrives sorted by relevance).
        return [...list].sort((a, b) => Number(b.enabled) - Number(a.enabled));
    }, [carGroups, query]);
    const shown = expanded || query ? ordered : ordered.slice(0, COLLAPSED);
    // Header switch: all on -> turn all off; otherwise turn all on (search matches only while searching).
    const allOn = ordered.length > 0 && ordered.every((g) => g.enabled);
    const someOn = ordered.some((g) => g.enabled);
    const toggleAll = () => {
        const target = !allOn;
        const changes = ordered.filter((g) => g.enabled !== target).map((g) => ({ id: g.id, enabled: target }));
        if (changes.length) void save(changes, t(target ? "allOnDone" : "allOffDone", { count: changes.length }));
    };

    return (
        <section className="fbv-panel" aria-label={t("panelLabel")}>
            <div className="fbv-toolbar">
                <div className="fbv-intro">
                    {t("introShort")}
                    {(hidden > 0 || unrated > 0) && (
                        <div className="fbv-faint">
                            {hidden > 0 && t("hiddenNonCar", { count: hidden })}
                            {hidden > 0 && unrated > 0 && " · "}
                            {unrated > 0 && (
                                <button type="button" className="fbv-linkbtn" onClick={classify} disabled={classifying}>{t("classifyRest", { count: unrated })}</button>
                            )}
                        </div>
                    )}
                </div>
                {carGroups.length > 0 && (
                    <button type="button" className="inv-analysis" onClick={onOpenSettings}>
                        <CalendarClock size={16} /> {t("schedule")}
                    </button>
                )}
                <button type="button" className="inv-btn" onClick={sync} disabled={syncing || !connected || paused} title={!connected ? t("connectFirst") : paused ? t("pausedHint") : undefined}>
                    {syncing ? <Loader2 size={16} className="fbx-spin" /> : <RefreshCw size={16} />} {groups.length ? t("resync") : t("sync")}
                </button>
            </div>

            {(syncing || classifying) && (
                <div className="fbv-progress" aria-live="polite">
                    <span>{syncing ? (job?.progress?.message ?? t("waiting")) : t("classifying")}</span>
                    <div className="fbv-bar"><span style={{ width: `${syncing ? (job?.progress?.percent ?? 5) : 70}%` }} /></div>
                    {syncing && <span className="fbv-faint">{t("syncReadOnly")}</span>}
                </div>
            )}

            {carGroups.length === 0 ? (
                <div className="fbv-empty">
                    <Users size={28} aria-hidden />
                    <strong>{groups.length === 0 ? t("emptyTitle") : unrated > 0 ? t("ratingTitle") : t("noCarTitle")}</strong>
                    <span>
                        {!connected && groups.length === 0
                            ? t("connectFirst")
                            : groups.length === 0
                              ? t("emptyText")
                              : unrated > 0
                                ? t("ratingText", { count: unrated })
                                : t("noCarText", { count: hidden })}
                    </span>
                </div>
            ) : (
                <>
                    {(expanded || query) && carGroups.length > COLLAPSED && (
                        <div className="fbv-toolbar fbv-toolbar--tight">
                            <div className="inv-search fbv-inv-search">
                                <Search size={15} className="inv-search-icon" aria-hidden />
                                <input className="inv-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
                            </div>
                        </div>
                    )}
                    <div className="fbv-table-wrap">
                        <table className="fbv-table fbv-table--groups">
                            <colgroup>
                                <col style={{ width: 76 }} />
                                <col />
                                <col style={{ width: 110 }} />
                                <col style={{ width: 140 }} />
                            </colgroup>
                            <thead>
                                <tr>
                                    <th scope="col">
                                        <span className="fbv-th-switch">
                                            <button
                                                type="button"
                                                role="switch"
                                                className={"fbv-switch" + (someOn && !allOn ? " is-mixed" : "")}
                                                aria-checked={allOn ? true : someOn ? "mixed" : false}
                                                aria-label={t(allOn ? "allOff" : "allOn")}
                                                title={t(allOn ? "allOff" : "allOn")}
                                                disabled={ordered.length === 0 || busy.size > 0}
                                                onClick={toggleAll}
                                            />
                                        </span>
                                    </th>
                                    <th scope="col">{t("col.name")}</th>
                                    <th scope="col">{t("col.match")}</th>
                                    <th scope="col">{t("col.lastPost")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map((g) => (
                                    <tr key={g.id}>
                                        <td>
                                            <button
                                                type="button"
                                                role="switch"
                                                className="fbv-switch"
                                                aria-checked={g.enabled}
                                                aria-label={t("enableGroup", { name: g.name })}
                                                disabled={busy.has(g.id)}
                                                onClick={() => save([{ id: g.id, enabled: !g.enabled }])}
                                            />
                                        </td>
                                        <td className="fbv-cell-min">
                                            <a href={g.url} target="_blank" rel="noreferrer" className="fbv-group-link">
                                                <span>{g.name}</span>
                                                <ExternalLink size={11} aria-hidden />
                                            </a>
                                            <div className="fbv-faint">
                                                {[g.category ? t(`cat.${g.category}`) : null, g.location, g.memberCount !== null ? t("members", { count: g.memberCount }) : null].filter(Boolean).join(" · ")}
                                            </div>
                                        </td>
                                        <td className="fbv-td-match">
                                            {g.relevance ? (
                                                <span className="fbv-match" title={g.reason ?? undefined}><span className={`fbv-dot fbv-dot--${g.relevance}`} aria-hidden />{t(`rel.${g.relevance}`)}</span>
                                            ) : (
                                                <span className="fbv-muted-cell">—</span>
                                            )}
                                        </td>
                                        <td className="fbv-muted-cell fbv-td-last">
                                            {g.lastPostedAt ? format.relativeTime(new Date(g.lastPostedAt), now) : t("never")}
                                            {g.lastResult === "pending_moderation" && <div className="fbv-faint">{t("result.pending_moderation")}</div>}
                                            {g.lastResult === "failed" && <div className="fbv-faint fbx-danger">{t("result.failed")}</div>}
                                        </td>
                                    </tr>
                                ))}
                                {shown.length === 0 && (
                                    <tr><td colSpan={4} className="fbv-muted-cell">{t("noMatches")}</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </>
            )}

            <div className="fbv-foot">
                <span>
                    {t("frequencyNote", { frequency: t(`freqNote.${frequency}`) })}{" "}
                    <button type="button" className="fbv-linkbtn" onClick={onOpenSettings}>{t("change")}</button>
                </span>
                {carGroups.length > COLLAPSED && !query && (
                    <button type="button" className="fbv-linkbtn" onClick={() => setExpanded((v) => !v)}>
                        {expanded ? t("showFewer") : t("showAll", { count: carGroups.length })}
                    </button>
                )}
            </div>
        </section>
    );
}
