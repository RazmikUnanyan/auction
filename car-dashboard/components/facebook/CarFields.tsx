"use client";

import { useTranslations } from "next-intl";
import { FB_COLORS, FB_CONDITIONS, FB_TITLE_STATUSES } from "@/lib/facebook/constants";
import type { CarFormValues } from "@/components/facebook/carForm";

type Props = {
    values: CarFormValues;
    onChange: (next: CarFormValues) => void;
    disabled?: boolean;
    // Highlights fields pre-filled by the VIN decode, so the user sees what came from NHTSA.
    decodedKeys?: ReadonlySet<string>;
};

export default function CarFields({ values, onChange, disabled, decodedKeys }: Props) {
    const t = useTranslations("facebook.fields");
    const set = (key: keyof CarFormValues) => (e: { target: { value: string } }) => onChange({ ...values, [key]: e.target.value });
    const cls = (key: string) => "input" + (decodedKeys?.has(key) ? " fbx-decoded" : "");

    const text = (key: keyof CarFormValues, opts: { inputMode?: "numeric"; placeholder?: string; maxLength?: number } = {}) => (
        <label className="fbx-field">
            <span className="field-label">{t(key)}</span>
            <input className={cls(key)} value={values[key]} onChange={set(key)} disabled={disabled} inputMode={opts.inputMode} placeholder={opts.placeholder} maxLength={opts.maxLength} />
        </label>
    );

    return (
        <div className="fbx-fields">
            <fieldset className="fbx-fieldset">
                <legend className="fbx-legend">{t("vehicle")}</legend>
                <div className="fbx-field-grid">
                    {text("year", { inputMode: "numeric", maxLength: 4 })}
                    {text("make")}
                    {text("model")}
                    {text("trim")}
                    {text("body")}
                    {text("engine")}
                    {text("drivetrain")}
                    {text("fuel")}
                    {text("transmission")}
                </div>
            </fieldset>

            <fieldset className="fbx-fieldset">
                <legend className="fbx-legend">{t("listing")}</legend>
                <div className="fbx-field-grid">
                    {text("price", { inputMode: "numeric", placeholder: "$" })}
                    {text("mileage", { inputMode: "numeric", placeholder: "mi" })}
                    {text("zip", { inputMode: "numeric", maxLength: 5 })}
                    {text("city")}
                    <label className="fbx-field">
                        <span className="field-label">{t("condition")}</span>
                        <select className="input" value={values.condition} onChange={set("condition")} disabled={disabled}>
                            <option value="">—</option>
                            {FB_CONDITIONS.map((c) => <option key={c} value={c}>{t(`conditions.${c}`)}</option>)}
                        </select>
                    </label>
                    <label className="fbx-field">
                        <span className="field-label">{t("titleStatus")}</span>
                        <select className="input" value={values.titleStatus} onChange={set("titleStatus")} disabled={disabled}>
                            <option value="">—</option>
                            {FB_TITLE_STATUSES.map((s) => <option key={s} value={s}>{t(`titleStatuses.${s}`)}</option>)}
                        </select>
                    </label>
                    {(["exteriorColor", "interiorColor"] as const).map((key) => (
                        <label key={key} className="fbx-field">
                            <span className="field-label">{t(key)}</span>
                            <select className="input" value={values[key]} onChange={set(key)} disabled={disabled}>
                                <option value="">—</option>
                                {FB_COLORS.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </label>
                    ))}
                </div>
                <label className="fbx-field fbx-field--wide">
                    <span className="field-label">{t("notes")}</span>
                    <textarea className="input" rows={3} value={values.notes} onChange={set("notes")} disabled={disabled} placeholder={t("notesPlaceholder")} maxLength={2000} />
                </label>
            </fieldset>
        </div>
    );
}
