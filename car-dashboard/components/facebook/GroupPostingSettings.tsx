"use client";

import { useState, type FormEvent } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { FbGroupDto } from "@/lib/facebook/groups";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";

// "Group posting" in the Settings drawer: one frequency, one daily cap and one
// time window for every group. The drawer's footer Save submits this form
// (form={formId}). Frequency is also stored as the account default for groups
// found by later syncs.

const FREQUENCIES = ["daily", "every_2_days", "every_3_days", "weekly"] as const;
type Frequency = (typeof FREQUENCIES)[number];
const HOURS = Array.from({ length: 25 }, (_, h) => h);

export default function GroupPostingSettings({
    formId,
    groups,
    frequency: initialFrequency,
    maxPostsPerDay: initialMax,
    onBusyChange,
    onSaved,
}: {
    formId: string;
    groups: FbGroupDto[];
    frequency: string;
    maxPostsPerDay: number;
    onBusyChange: (busy: boolean) => void;
    onSaved: (groups: FbGroupDto[], account: { defaultFrequency: string; maxPostsPerDay: number }) => void;
}) {
    const t = useTranslations("facebook.groupPosting");
    const toast = useFbToast();
    const format = useFormatter();
    const sample = groups.find((g) => g.enabled) ?? groups[0];
    const [frequency, setFrequency] = useState<Frequency>((FREQUENCIES as readonly string[]).includes(initialFrequency) ? (initialFrequency as Frequency) : "every_3_days");
    const [maxPerDay, setMaxPerDay] = useState(String(initialMax));
    const [from, setFrom] = useState(Math.floor((sample?.windowStart ?? 540) / 60));
    const [to, setTo] = useState(Math.ceil((sample?.windowEnd ?? 1200) / 60));
    const max = Number(maxPerDay);
    const maxInvalid = !Number.isInteger(max) || max < 1 || max > 100;
    const hoursInvalid = to - from < 1;

    async function submit(e: FormEvent) {
        e.preventDefault();
        if (maxInvalid || hoursInvalid) return;
        onBusyChange(true);
        try {
            await fbApi("/account", { method: "PATCH", body: { defaultFrequency: frequency, maxPostsPerDay: max } });
            let next = groups;
            if (groups.length) {
                const res = await fbApi<{ groups: FbGroupDto[] }>("/groups", {
                    method: "PATCH",
                    body: { updates: groups.map((g) => ({ id: g.id, frequency, windowStart: from * 60, windowEnd: Math.min(to * 60, 1440) })) },
                });
                next = res.groups;
            }
            onSaved(next, { defaultFrequency: frequency, maxPostsPerDay: max });
            toast.show(t("saved"));
        } catch (err) {
            toast.show(err instanceof FbApiError ? err.message : t("failed"), "error");
        } finally {
            onBusyChange(false);
        }
    }

    const hourLabel = (h: number) => format.dateTime(new Date(Date.UTC(2024, 0, 1, h % 24)), { hour: "numeric", timeZone: "UTC" }) + (h === 24 ? " +1" : "");

    return (
        <form id={formId} className="fbv-fieldset" onSubmit={submit} noValidate>
            <div className="fbv-section-title">{t("title")}</div>
            <label className="fbv-field">
                {t("frequency")}
                <select className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
                    {FREQUENCIES.map((f) => <option key={f} value={f}>{t(`freq.${f}`)}</option>)}
                </select>
            </label>
            <label className="fbv-field">
                {t("maxPerDay")}
                <input className="input" type="number" inputMode="numeric" min={1} max={100} value={maxPerDay} onChange={(e) => setMaxPerDay(e.target.value)} aria-invalid={maxInvalid} />
                {maxInvalid && <span className="fbm-error fbm-xs">{t("maxInvalid")}</span>}
            </label>
            <div className="fbv-field">
                <span id={`${formId}-hours`}>{t("hours")}</span>
                <div className="fbv-grid2" role="group" aria-labelledby={`${formId}-hours`}>
                    <select className="input" value={from} onChange={(e) => setFrom(Number(e.target.value))} aria-label={t("from")}>
                        {HOURS.slice(0, 24).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </select>
                    <select className="input" value={to} onChange={(e) => setTo(Number(e.target.value))} aria-label={t("to")}>
                        {HOURS.slice(1).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </select>
                </div>
                {hoursInvalid && <span className="fbm-error fbm-xs">{t("invalidHours")}</span>}
            </div>
            <p className="fbm-muted fbm-small fbv-m0">{t("hint")}</p>
        </form>
    );
}
