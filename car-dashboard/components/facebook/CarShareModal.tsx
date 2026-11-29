"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { DayPicker } from "react-day-picker";
import { enUS, es, ru } from "react-day-picker/locale";
import "react-day-picker/style.css";
import { Check, ExternalLink, Loader2, Minus, RefreshCw, Search, Users, X } from "lucide-react";
import type { FbGroupDto } from "@/lib/facebook/groups";
import type { JobDto } from "@/lib/facebook/account";
import type { ShareDto, SharePostRow, ShareSummary } from "@/lib/facebook/share";
import { isCarGroup, type GroupFrequency } from "@/lib/facebook/constants";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";
import { useJobPolling } from "@/components/facebook/useJobPolling";
import FbSelect from "@/components/facebook/FbSelect";

// "Group posts" of one car, full screen: on the left the car groups to share
// it to (checkboxes, search, select all; the order never changes while
// picking), on the right the schedule (how often, which days, which hours,
// with a calendar preview) and the car's post history. Saved at once by Save.

const FREQUENCIES = ["daily", "every_2_days", "every_3_days", "weekly", "custom"] as const;
const EVERY: Record<Exclude<GroupFrequency, "custom">, number> = { daily: 1, every_2_days: 2, every_3_days: 3, weekly: 7 };
const DAY = 86_400_000;
const LOCALES = { en: enUS, es, ru } as const;

function startOfDay(d: Date) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export default function CarShareModal({
    carId,
    carTitle,
    listingHref,
    timezone,
    connected,
    groups: initialGroups,
    onGroupsChange,
    onClose,
    onSaved,
}: {
    carId: string;
    carTitle: string;
    listingHref: string | null;
    timezone: string;
    connected: boolean;
    groups: FbGroupDto[];
    onGroupsChange: (groups: FbGroupDto[]) => void;
    onClose: () => void;
    onSaved: (summary: ShareSummary) => void;
}) {
    const t = useTranslations("facebook.share");
    const tGroups = useTranslations("facebook.groups");
    const tPosting = useTranslations("facebook.groupPosting");
    const toast = useFbToast();
    const format = useFormatter();
    const locale = useLocale();
    const now = useNow({ updateInterval: 60_000 });

    const [groups, setGroups] = useState(initialGroups);
    const [loaded, setLoaded] = useState(false);
    const [share, setShare] = useState<Omit<ShareDto, "groupIds">>({ enabled: true, frequency: "every_3_days", daysOfWeek: [1, 3, 5], windowStart: 540, windowEnd: 1200 });
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [posts, setPosts] = useState<SharePostRow[]>([]);
    const [query, setQuery] = useState("");
    const [saving, setSaving] = useState(false);
    const [month, setMonth] = useState(() => new Date());
    const [syncJob, setSyncJob] = useState<JobDto | null>(null);
    const [classifying, setClassifying] = useState(false);

    useEffect(() => {
        let stopped = false;
        fbApi<{ share: ShareDto; posts: SharePostRow[] }>(`/share/${carId}`)
            .then((res) => {
                if (stopped) return;
                const { groupIds, ...rest } = res.share;
                setShare(rest.daysOfWeek.length ? rest : { ...rest, daysOfWeek: [1, 3, 5] });
                setSelected(new Set(groupIds));
                setPosts(res.posts);
                setLoaded(true);
            })
            .catch((e) => {
                if (stopped) return;
                toast.show(e instanceof FbApiError ? e.message : t("loadFailed"), "error");
                onClose();
            });
        return () => {
            stopped = true;
        };
    }, [carId, onClose, t, toast]);

    useEffect(() => {
        onGroupsChange(groups);
    }, [groups, onGroupsChange]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !document.querySelector(".fbs-content")) onClose();
        };
        window.addEventListener("keydown", onKey);
        document.body.style.overflow = "hidden";
        return () => {
            window.removeEventListener("keydown", onKey);
            document.body.style.overflow = "";
        };
    }, [onClose]);

    // ---- groups ------------------------------------------------------------
    const classify = useCallback(async () => {
        setClassifying(true);
        try {
            const res = await fbApi<{ result: { aiError: string | null }; groups: FbGroupDto[] }>("/groups/classify", { method: "POST" });
            setGroups(res.groups);
            if (res.result.aiError) toast.show(res.result.aiError, "error");
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : tGroups("actionFailed"), "error");
        } finally {
            setClassifying(false);
        }
    }, [tGroups, toast]);
    const onSyncFinished = useCallback(
        async (job: JobDto) => {
            if (job.status === "succeeded") {
                toast.show(job.userMessage ?? tGroups("synced"));
                const res = await fbApi<{ groups: FbGroupDto[] }>("/groups").catch(() => null);
                if (res) setGroups(res.groups);
                await classify();
            } else if (job.status !== "cancelled") {
                toast.show(job.userMessage ?? tGroups("syncFailed"), "error");
            }
        },
        [classify, tGroups, toast]
    );
    const job = useJobPolling(syncJob, onSyncFinished);
    const syncing = job?.status === "queued" || job?.status === "running";
    async function sync() {
        try {
            setSyncJob((await fbApi<{ job: JobDto }>("/groups/sync", { method: "POST" })).job);
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : tGroups("syncFailed"), "error");
        }
    }

    // Car-themed groups only, in a fixed order (relevance, then name, as the API sends them).
    const carGroups = useMemo(() => groups.filter((g) => g.status === "active" && isCarGroup(g.category)), [groups]);
    const unrated = groups.filter((g) => g.status === "active" && g.category === null).length;
    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        return q ? carGroups.filter((g) => g.name.toLowerCase().includes(q) || (g.location ?? "").toLowerCase().includes(q)) : carGroups;
    }, [carGroups, query]);
    const chosen = carGroups.filter((g) => selected.has(g.id)).length;
    const allVisibleOn = visible.length > 0 && visible.every((g) => selected.has(g.id));
    const someVisibleOn = visible.some((g) => selected.has(g.id));
    const toggle = (id: string) =>
        setSelected((s) => {
            const next = new Set(s);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    const toggleAll = () =>
        setSelected((s) => {
            const next = new Set(s);
            for (const g of visible) {
                if (allVisibleOn) next.delete(g.id);
                else next.add(g.id);
            }
            return next;
        });

    // ---- schedule ----------------------------------------------------------
    const from = Math.floor(share.windowStart / 60);
    const to = Math.ceil(share.windowEnd / 60);
    const hoursInvalid = to - from < 1;
    const daysInvalid = share.frequency === "custom" && share.daysOfWeek.length === 0;
    const today = useMemo(() => startOfDay(new Date()), []);
    const isPostingDay = (d: Date) => {
        if (d < today) return false;
        if (share.frequency === "custom") return share.daysOfWeek.includes(d.getDay());
        return Math.round((startOfDay(d).getTime() - today.getTime()) / DAY) % EVERY[share.frequency] === 0;
    };
    const toggleDay = (dow: number) =>
        setShare((s) => ({ ...s, daysOfWeek: s.daysOfWeek.includes(dow) ? s.daysOfWeek.filter((x) => x !== dow) : [...s.daysOfWeek, dow].sort() }));
    const weekdays = useMemo(
        () => [1, 2, 3, 4, 5, 6, 0].map((dow) => ({ dow, label: format.dateTime(new Date(Date.UTC(2024, 0, 7 + dow)), { weekday: "short", timeZone: "UTC" }) })),
        [format]
    );
    const hourLabel = (h: number) => format.dateTime(new Date(Date.UTC(2024, 0, 1, h % 24)), { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + (h === 24 ? " +1" : "");
    const hourOptions = (list: number[]) => list.map((h) => ({ value: String(h), label: hourLabel(h) }));

    async function save() {
        if (hoursInvalid || daysInvalid) return;
        setSaving(true);
        try {
            const groupIds = carGroups.filter((g) => selected.has(g.id)).map((g) => g.id);
            await fbApi(`/share/${carId}`, { method: "PUT", body: { ...share, windowEnd: Math.min(share.windowEnd, 1440), groupIds } });
            onSaved({ enabled: share.enabled, groups: groupIds.length, frequency: share.frequency, lastPostAt: posts[0]?.postedAt ?? null });
            toast.show(share.enabled && groupIds.length ? t("saved", { count: groupIds.length }) : t("savedOff"));
            onClose();
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("saveFailed"), "error");
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="fbsh" role="dialog" aria-modal="true" aria-labelledby="fbsh-title">
            <header className="fbsh-head">
                <div className="fbsh-title">
                    <span className="fbsch-modal-icon" aria-hidden><Users size={18} /></span>
                    <div style={{ minWidth: 0 }}>
                        <h2 id="fbsh-title">{t("title")}</h2>
                        <p>
                            {carTitle}
                            {listingHref && <> · <a href={listingHref} target="_blank" rel="noreferrer" className="fbx-link">{t("listing")} <ExternalLink size={11} /></a></>}
                        </p>
                    </div>
                </div>
                <div className="fbsh-head-side">
                    <label className="fbsh-enable">
                        <button type="button" role="switch" className="fbv-switch" aria-checked={share.enabled} onClick={() => setShare((s) => ({ ...s, enabled: !s.enabled }))} aria-label={t("enabled")} />
                        <span>{share.enabled ? t("enabledOn") : t("enabledOff")}</span>
                    </label>
                    <button type="button" className="btn btn-ghost btn-sm btn-icon-only" onClick={onClose} aria-label={t("close")}><X size={20} /></button>
                </div>
            </header>

            {!loaded ? (
                <div className="fbsh-loading"><Loader2 size={22} className="fbx-spin" /></div>
            ) : (
                <div className={"fbsh-body" + (share.enabled ? "" : " is-off")}>
                    <section className="fbsh-groups" aria-label={t("groupsTitle")}>
                        <div className="fbsh-section-head">
                            <div>
                                <h3>{t("groupsTitle")}</h3>
                                <p>{t("groupsCount", { chosen, total: carGroups.length })}</p>
                            </div>
                            <button type="button" className="inv-btn" onClick={sync} disabled={syncing || !connected} title={!connected ? tGroups("connectFirst") : undefined}>
                                {syncing ? <Loader2 size={15} className="fbx-spin" /> : <RefreshCw size={15} />} {groups.length ? tGroups("resync") : tGroups("sync")}
                            </button>
                        </div>
                        {(syncing || classifying) && (
                            <div className="fbv-progress" aria-live="polite">
                                <span>{syncing ? (job?.progress?.message ?? tGroups("waiting")) : tGroups("classifying")}</span>
                                <div className="fbv-bar"><span style={{ width: `${syncing ? (job?.progress?.percent ?? 5) : 70}%` }} /></div>
                            </div>
                        )}
                        <div className="fbsh-toolbar">
                            <button
                                type="button"
                                role="checkbox"
                                className={"fbsh-check" + (allVisibleOn ? " is-on" : someVisibleOn ? " is-mixed" : "")}
                                aria-checked={allVisibleOn ? true : someVisibleOn ? "mixed" : false}
                                onClick={toggleAll}
                                disabled={visible.length === 0}
                            >
                                {allVisibleOn ? <Check size={13} /> : someVisibleOn ? <Minus size={13} /> : null}
                            </button>
                            <span className="fbsh-toolbar-label">{allVisibleOn ? t("selectNone") : t("selectAll")}</span>
                            <div className="inv-search fbsh-search">
                                <Search size={15} className="inv-search-icon" aria-hidden />
                                <input className="inv-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tGroups("search")} aria-label={tGroups("search")} />
                            </div>
                        </div>
                        <ul className="fbsh-list">
                            {visible.map((g) => {
                                const on = selected.has(g.id);
                                return (
                                    <li key={g.id}>
                                        <label className={"fbsh-row" + (on ? " is-on" : "")}>
                                            <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(g.id)} />
                                            <span className={"fbsh-check" + (on ? " is-on" : "")} aria-hidden>{on && <Check size={13} />}</span>
                                            <span className="fbsh-row-text">
                                                <span className="fbsh-row-name">{g.name}</span>
                                                <span className="fbsh-row-meta">
                                                    {[g.category ? tGroups(`cat.${g.category}`) : null, g.location, g.memberCount !== null ? tGroups("members", { count: g.memberCount }) : null].filter(Boolean).join(" · ")}
                                                </span>
                                            </span>
                                            {g.relevance && <span className="fbv-match" title={g.reason ?? undefined}><span className={`fbv-dot fbv-dot--${g.relevance}`} aria-hidden />{tGroups(`rel.${g.relevance}`)}</span>}
                                            <a href={g.url} target="_blank" rel="noreferrer" className="fbsh-row-link" onClick={(e) => e.stopPropagation()} aria-label={tGroups("open")}><ExternalLink size={14} /></a>
                                        </label>
                                    </li>
                                );
                            })}
                            {visible.length === 0 && (
                                <li className="fbsh-empty">
                                    {carGroups.length === 0 ? (groups.length === 0 ? tGroups("emptyText") : unrated ? tGroups("ratingText", { count: unrated }) : t("noCarGroups")) : tGroups("noMatches")}
                                </li>
                            )}
                        </ul>
                        {unrated > 0 && !classifying && (
                            <button type="button" className="fbv-linkbtn" onClick={classify}>{tGroups("classifyRest", { count: unrated })}</button>
                        )}
                    </section>

                    <section className="fbsh-schedule" aria-label={t("scheduleTitle")}>
                        <div className="fbsh-section-head">
                            <div>
                                <h3>{t("scheduleTitle")}</h3>
                                <p>{t("scheduleHint", { timezone })}</p>
                            </div>
                        </div>
                        <div className="fbsh-schedule-grid">
                            <div className="fbsch-col">
                                <div className="fbsch-field">
                                    <span className="fbsch-label">{tPosting("frequency")}</span>
                                    <FbSelect value={share.frequency} onChange={(v) => setShare((s) => ({ ...s, frequency: v as GroupFrequency }))} label={tPosting("frequency")} options={FREQUENCIES.map((f) => ({ value: f, label: tPosting(`freq.${f}`) }))} />
                                </div>
                                {share.frequency === "custom" && (
                                    <div className="fbsch-field">
                                        <span className="fbsch-label">{tPosting("days")}</span>
                                        <div className="fbsch-chips" role="group" aria-label={tPosting("days")}>
                                            {weekdays.map((w) => (
                                                <button key={w.dow} type="button" className={"fbsch-chip" + (share.daysOfWeek.includes(w.dow) ? " is-on" : "")} aria-pressed={share.daysOfWeek.includes(w.dow)} onClick={() => toggleDay(w.dow)}>
                                                    {w.label}
                                                </button>
                                            ))}
                                        </div>
                                        {daysInvalid && <span className="fbx-error fbx-xs">{tPosting("pickDays")}</span>}
                                    </div>
                                )}
                                <div className="fbsch-field">
                                    <span className="fbsch-label">{tPosting("hours")}</span>
                                    <div className="fbsch-row">
                                        <FbSelect value={String(from)} onChange={(v) => setShare((s) => ({ ...s, windowStart: Number(v) * 60 }))} label={tPosting("from")} options={hourOptions(Array.from({ length: 24 }, (_, h) => h))} />
                                        <span className="fbsch-dash">—</span>
                                        <FbSelect value={String(to)} onChange={(v) => setShare((s) => ({ ...s, windowEnd: Number(v) * 60 }))} label={tPosting("to")} options={hourOptions(Array.from({ length: 24 }, (_, h) => h + 1))} />
                                    </div>
                                    {hoursInvalid && <span className="fbx-error fbx-xs">{tPosting("invalidHours")}</span>}
                                </div>
                                <p className="fbsch-hint">{t("rulesHint")}</p>
                            </div>
                            <div className="fbsch-calendar">
                                <span className="fbsch-label">{tPosting("calendarTitle")}</span>
                                <DayPicker
                                    mode="single"
                                    month={month}
                                    onMonthChange={setMonth}
                                    weekStartsOn={1}
                                    locale={LOCALES[locale as keyof typeof LOCALES] ?? enUS}
                                    showOutsideDays
                                    disabled={{ before: today }}
                                    modifiers={{ posting: isPostingDay }}
                                    modifiersClassNames={{ posting: "fbsch-day-posting" }}
                                    onDayClick={(d) => {
                                        if (share.frequency === "custom" && d >= today) toggleDay(d.getDay());
                                    }}
                                />
                                <p className="fbsch-hint">
                                    <span className="fbsch-legend" aria-hidden /> {tPosting(share.frequency === "custom" ? "calendarHintCustom" : "calendarHint")}
                                </p>
                            </div>
                        </div>

                        <div className="fbsh-history">
                            <h3>{t("historyTitle")}</h3>
                            {posts.length === 0 ? (
                                <p className="fbsh-muted">{t("historyEmpty")}</p>
                            ) : (
                                <ul>
                                    {posts.map((p) => (
                                        <li key={p.id}>
                                            <a href={p.groupUrl} target="_blank" rel="noreferrer">{p.groupName}</a>
                                            <span className={"fbsh-post-status is-" + p.status}>{t(`postStatus.${p.status}`)}</span>
                                            {p.screenshotUrl && <a className="fbx-link" href={p.screenshotUrl} target="_blank" rel="noreferrer">{t("screenshot")}</a>}
                                            <time dateTime={p.postedAt}>{format.relativeTime(new Date(p.postedAt), now)}</time>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </section>
                </div>
            )}

            <footer className="fbsh-foot">
                <span className="fbsh-summary">
                    {!share.enabled ? t("summaryOff") : chosen === 0 ? t("summaryNone") : t("summary", { count: chosen, frequency: tPosting(`freq.${share.frequency}`).toLowerCase(), from: hourLabel(from), to: hourLabel(to) })}
                </span>
                <button type="button" className="btn btn-outline" onClick={onClose}>{t("cancel")}</button>
                <button type="button" className="inv-analysis" onClick={save} disabled={!loaded || saving || hoursInvalid || daysInvalid}>
                    {saving && <Loader2 size={15} className="fbx-spin" />} {t("save")}
                </button>
            </footer>
        </div>
    );
}
