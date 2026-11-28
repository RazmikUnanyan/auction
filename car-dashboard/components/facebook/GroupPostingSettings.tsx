"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import type { FbGroupDto } from "@/lib/facebook/groups";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";

// "Group posting" in Settings (redesign v2): one frequency and one time window
// for every group. Saved to each group and as the account default for groups
// found by later syncs.

const FREQUENCIES = ["daily", "every_2_days", "every_3_days", "weekly"] as const;
type Frequency = (typeof FREQUENCIES)[number];
const HOURS = Array.from({ length: 25 }, (_, h) => h);

export default function GroupPostingSettings({
    groups,
    frequency: initialFrequency,
    onSaved,
}: {
    groups: FbGroupDto[];
    frequency: string;
    onSaved: (groups: FbGroupDto[], frequency: string) => void;
}) {
    const t = useTranslations("facebook.groupPosting");
    const toast = useFbToast();
    const format = useFormatter();
    const sample = groups.find((g) => g.enabled) ?? groups[0];
    const [frequency, setFrequency] = useState<Frequency>((FREQUENCIES as readonly string[]).includes(initialFrequency) ? (initialFrequency as Frequency) : "every_3_days");
    const [from, setFrom] = useState(Math.floor((sample?.windowStart ?? 540) / 60));
    const [to, setTo] = useState(Math.ceil((sample?.windowEnd ?? 1200) / 60));
    const [saving, setSaving] = useState(false);
    const invalid = to - from < 1;

    async function save() {
        setSaving(true);
        try {
            await fbApi("/account", { method: "PATCH", body: { defaultFrequency: frequency } });
            let next = groups;
            if (groups.length) {
                const res = await fbApi<{ groups: FbGroupDto[] }>("/groups", {
                    method: "PATCH",
                    body: { updates: groups.map((g) => ({ id: g.id, frequency, windowStart: from * 60, windowEnd: Math.min(to * 60, 1440) })) },
                });
                next = res.groups;
            }
            onSaved(next, frequency);
            toast.show(t("saved"));
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("failed"), "error");
        } finally {
            setSaving(false);
        }
    }

    const hourLabel = (h: number) => format.dateTime(new Date(Date.UTC(2024, 0, 1, h % 24)), { hour: "numeric", timeZone: "UTC" }) + (h === 24 ? " +1" : "");

    return (
        <fieldset className="fbv-fieldset">
            <legend className="fbv-section-title">{t("title")}</legend>
            <label className="fbv-field">
                {t("frequency")}
                <select className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
                    {FREQUENCIES.map((f) => <option key={f} value={f}>{t(`freq.${f}`)}</option>)}
                </select>
            </label>
            <div className="fbv-field">
                <span id="fbv-hours">{t("hours")}</span>
                <div className="fbv-grid2" role="group" aria-labelledby="fbv-hours">
                    <select className="input" value={from} onChange={(e) => setFrom(Number(e.target.value))} aria-label={t("from")}>
                        {HOURS.slice(0, 24).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </select>
                    <select className="input" value={to} onChange={(e) => setTo(Number(e.target.value))} aria-label={t("to")}>
                        {HOURS.slice(1).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </select>
                </div>
                {invalid && <span className="fbm-error fbm-xs">{t("invalidHours")}</span>}
            </div>
            <p className="fbm-muted fbm-small" style={{ margin: 0 }}>{t("hint")}</p>
            <div>
                <button type="button" className="btn btn-primary" onClick={save} disabled={saving || invalid}>
                    {saving && <Loader2 size={15} className="fbm-spin" />} {t("save")}
                </button>
            </div>
        </fieldset>
    );
}
