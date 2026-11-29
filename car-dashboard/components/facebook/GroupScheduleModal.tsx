"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { DayPicker } from "react-day-picker";
import { enUS, es, ru } from "react-day-picker/locale";
import "react-day-picker/style.css";
import { CalendarClock, Loader2, Minus, Plus, X } from "lucide-react";
import type { FbGroupDto } from "@/lib/facebook/groups";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { isCarGroup } from "@/lib/facebook/constants";
import { useFbToast } from "@/components/facebook/FbToast";
import FbSelect from "@/components/facebook/FbSelect";

// "Group posting" modal ("Set schedule" in the Groups tab): one schedule for
// every group — how often a car goes to a group (or on chosen weekdays), the
// daily cap across all groups and the posting hours. The calendar previews the
// days one car can be shared to one group; with "On chosen days" a click on a
// date toggles its weekday.

const FREQUENCIES = ["daily", "every_2_days", "every_3_days", "weekly", "custom"] as const;
type Frequency = (typeof FREQUENCIES)[number];
const EVERY: Record<Exclude<Frequency, "custom">, number> = { daily: 1, every_2_days: 2, every_3_days: 3, weekly: 7 };
const DAY = 86_400_000;
const LOCALES = { en: enUS, es, ru } as const;

function startOfDay(d: Date) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export default function GroupScheduleModal({
    groups,
    accountFrequency,
    maxPostsPerDay: initialMax,
    timezone,
    onClose,
    onSaved,
}: {
    groups: FbGroupDto[];
    accountFrequency: string;
    maxPostsPerDay: number;
    timezone: string;
    onClose: () => void;
    onSaved: (groups: FbGroupDto[], account: { defaultFrequency?: string; maxPostsPerDay: number }) => void;
}) {
    const t = useTranslations("facebook.groupPosting");
    const toast = useFbToast();
    const format = useFormatter();
    const locale = useLocale();
    const sample = groups.find((g) => g.enabled) ?? groups[0];
    const initialFreq = (sample?.frequency ?? accountFrequency) as Frequency;
    const [frequency, setFrequency] = useState<Frequency>((FREQUENCIES as readonly string[]).includes(initialFreq) ? initialFreq : "every_3_days");
    const [days, setDays] = useState<number[]>(sample?.daysOfWeek?.length ? sample.daysOfWeek : [1, 3, 5]);
    const [max, setMax] = useState(initialMax);
    const [from, setFrom] = useState(Math.floor((sample?.windowStart ?? 540) / 60));
    const [to, setTo] = useState(Math.ceil((sample?.windowEnd ?? 1200) / 60));
    const [saving, setSaving] = useState(false);
    const [month, setMonth] = useState(() => new Date());

    const hoursInvalid = to - from < 1;
    const daysInvalid = frequency === "custom" && days.length === 0;
    const today = useMemo(() => startOfDay(new Date()), []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            // Radix closes an open select on Escape itself; only close the modal when none is open.
            if (e.key === "Escape" && !document.querySelector(".fbs-content")) onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    const isPostingDay = (d: Date) => {
        if (d < today) return false;
        if (frequency === "custom") return days.includes(d.getDay());
        return Math.round((startOfDay(d).getTime() - today.getTime()) / DAY) % EVERY[frequency] === 0;
    };
    const toggleDay = (dow: number) => setDays((list) => (list.includes(dow) ? list.filter((x) => x !== dow) : [...list, dow].sort()));

    // Weekday names in the UI language, Monday first.
    const weekdays = useMemo(
        () => [1, 2, 3, 4, 5, 6, 0].map((dow) => ({ dow, label: format.dateTime(new Date(Date.UTC(2024, 0, 7 + dow)), { weekday: "short", timeZone: "UTC" }) })),
        [format]
    );
    const hourLabel = (h: number) => format.dateTime(new Date(Date.UTC(2024, 0, 1, h % 24)), { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + (h === 24 ? " +1" : "");
    const hourOptions = (list: number[]) => list.map((h) => ({ value: String(h), label: hourLabel(h) }));

    async function submit(e: FormEvent) {
        e.preventDefault();
        if (hoursInvalid || daysInvalid) return;
        setSaving(true);
        try {
            // The account default (for groups found by later syncs) can't be "custom".
            const accountPatch = { maxPostsPerDay: max, ...(frequency !== "custom" ? { defaultFrequency: frequency } : {}) };
            await fbApi("/account", { method: "PATCH", body: accountPatch });
            let next = groups;
            if (groups.length) {
                const res = await fbApi<{ groups: FbGroupDto[] }>("/groups", {
                    method: "PATCH",
                    body: {
                        updates: groups.map((g) => ({
                            id: g.id,
                            frequency,
                            ...(frequency === "custom" ? { daysOfWeek: days } : {}),
                            windowStart: from * 60,
                            windowEnd: Math.min(to * 60, 1440),
                        })),
                    },
                });
                next = res.groups;
            }
            onSaved(next, accountPatch);
            toast.show(t("saved"));
            onClose();
        } catch (err) {
            toast.show(err instanceof FbApiError ? err.message : t("failed"), "error");
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="fbsch-modal-overlay">
            <button type="button" className="fbv-overlay-bg" aria-label={t("cancel")} onClick={onClose} />
            <form className="fbsch-modal" role="dialog" aria-modal="true" aria-labelledby="fbsch-schedule-title" onSubmit={submit} noValidate>
                <header className="fbsch-modal-head">
                    <span className="fbsch-modal-icon" aria-hidden><CalendarClock size={18} /></span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                        <h2 id="fbsch-schedule-title">{t("title")}</h2>
                        <p>{t("subtitle", { count: groups.filter((g) => g.status === "active" && isCarGroup(g.category)).length, timezone })}</p>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm btn-icon-only" onClick={onClose} aria-label={t("cancel")}><X size={18} /></button>
                </header>

                <div className="fbsch-modal-body">
                    <div className="fbsch-col">
                        <div className="fbsch-field">
                            <span className="fbsch-label" id="fbsch-freq-label">{t("frequency")}</span>
                            <FbSelect value={frequency} onChange={(v) => setFrequency(v as Frequency)} label={t("frequency")} options={FREQUENCIES.map((f) => ({ value: f, label: t(`freq.${f}`) }))} />
                        </div>

                        {frequency === "custom" && (
                            <div className="fbsch-field">
                                <span className="fbsch-label">{t("days")}</span>
                                <div className="fbsch-chips" role="group" aria-label={t("days")}>
                                    {weekdays.map((w) => (
                                        <button key={w.dow} type="button" className={"fbsch-chip" + (days.includes(w.dow) ? " is-on" : "")} aria-pressed={days.includes(w.dow)} onClick={() => toggleDay(w.dow)}>
                                            {w.label}
                                        </button>
                                    ))}
                                </div>
                                {daysInvalid && <span className="fbx-error fbx-xs">{t("pickDays")}</span>}
                            </div>
                        )}

                        <div className="fbsch-field">
                            <span className="fbsch-label">{t("hours")}</span>
                            <div className="fbsch-row">
                                <FbSelect value={String(from)} onChange={(v) => setFrom(Number(v))} label={t("from")} options={hourOptions(Array.from({ length: 24 }, (_, h) => h))} />
                                <span className="fbsch-dash">—</span>
                                <FbSelect value={String(to)} onChange={(v) => setTo(Number(v))} label={t("to")} options={hourOptions(Array.from({ length: 24 }, (_, h) => h + 1))} />
                            </div>
                            {hoursInvalid && <span className="fbx-error fbx-xs">{t("invalidHours")}</span>}
                        </div>

                        <div className="fbsch-field">
                            <span className="fbsch-label" id="fbsch-max-label">{t("maxPerDay")}</span>
                            <div className="fbsch-stepper" role="group" aria-labelledby="fbsch-max-label">
                                <button type="button" onClick={() => setMax((m) => Math.max(1, m - 1))} disabled={max <= 1} aria-label="−"><Minus size={15} /></button>
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    max={100}
                                    value={max}
                                    aria-labelledby="fbsch-max-label"
                                    onChange={(e) => setMax(Math.min(100, Math.max(1, Math.round(Number(e.target.value) || 1))))}
                                />
                                <button type="button" onClick={() => setMax((m) => Math.min(100, m + 1))} disabled={max >= 100} aria-label="+"><Plus size={15} /></button>
                            </div>
                        </div>

                        <p className="fbsch-hint">{t("hint")}</p>
                    </div>

                    <div className="fbsch-col fbsch-calendar">
                        <span className="fbsch-label">{t("calendarTitle")}</span>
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
                                if (frequency === "custom" && d >= today) toggleDay(d.getDay());
                            }}
                        />
                        <p className="fbsch-hint">
                            <span className="fbsch-legend" aria-hidden /> {t(frequency === "custom" ? "calendarHintCustom" : "calendarHint")}
                        </p>
                    </div>
                </div>

                <footer className="fbsch-modal-foot">
                    <button type="button" className="btn btn-outline" onClick={onClose}>{t("cancel")}</button>
                    <button type="submit" className="inv-analysis" disabled={saving || hoursInvalid || daysInvalid}>
                        {saving && <Loader2 size={15} className="fbx-spin" />} {t("save")}
                    </button>
                </footer>
            </form>
        </div>
    );
}
