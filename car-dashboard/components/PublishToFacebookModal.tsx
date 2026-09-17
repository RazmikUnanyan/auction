"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { X } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";

const EDITABLE_FIELDS = [
    "year", "make", "model", "trim", "mileage", "price", "vin",
    "body", "exteriorColor", "interiorColor", "transmission",
] as const;
type EditableField = (typeof EDITABLE_FIELDS)[number];
type FieldState = Record<EditableField, string>;

function shortTitleStatus(status: string | null | undefined): string | null {
    if (!status) return null;
    if (/clean/i.test(status)) return "Clean Title";
    if (/salvage/i.test(status)) return "Salvage Title";
    if (/rebuilt/i.test(status)) return "Rebuilt Title";
    if (/flood/i.test(status)) return "Flood Title";
    return null;
}

function formatNumber(value: string): string {
    const n = Number(value);
    return value && Number.isFinite(n) ? n.toLocaleString() : value;
}

// Формат шапки фиксирован под пример:
// "2017 Nissan Pathfinder S - Clean Title" / "Price: $6,750" / "VIN: ..." / "93,869 miles"
function buildHeaderLines(f: FieldState, titleStatus: string | null | undefined): string[] {
    const carLine = [f.year, f.make, f.model, f.trim].filter(Boolean).join(" ");
    const status = shortTitleStatus(titleStatus);
    const titleLine = status ? [carLine, status].filter(Boolean).join(" - ") : carLine;
    const priceLine = f.price ? `Price: $${formatNumber(f.price)}` : null;
    const vinLine = f.vin ? `VIN: ${f.vin}` : null;
    const mileageLine = f.mileage ? `${formatNumber(f.mileage)} miles` : null;
    return [titleLine, priceLine, vinLine, mileageLine].filter((l): l is string => Boolean(l));
}

export default function PublishToFacebookModal({
                                                     carId,
                                                     onClose,
                                                 }: {
    carId: string;
    onClose: () => void;
}) {
    const t = useTranslations("analysis.fbModal");
    const tFields = useTranslations("carForm");
    const tCommon = useTranslations("common");
    const locale = useLocale();

    const [car, setCar] = useState<CarWithParsed | null>(null);
    const [loadingCar, setLoadingCar] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [fields, setFields] = useState<FieldState | null>(null);
    const [description, setDescription] = useState("");
    const [generating, setGenerating] = useState(false);
    const [genError, setGenError] = useState<string | null>(null);
    const [selectedImages, setSelectedImages] = useState<Set<number>>(new Set());
    const [sending, setSending] = useState(false);
    const [sendError, setSendError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoadingCar(true);
            setLoadError(null);
            try {
                const resp = await fetch(`/api/cars/${carId}`);
                if (!resp.ok) throw new Error("HTTP " + resp.status);
                const data: CarWithParsed = await resp.json();
                if (cancelled) return;
                const initialFields: FieldState = {
                    year: data.year ?? "",
                    make: data.make ?? "",
                    model: data.model ?? "",
                    trim: data.trim ?? "",
                    mileage: data.mileage ?? "",
                    price: data.price ?? "",
                    vin: data.vin ?? "",
                    body: data.body ?? "",
                    exteriorColor: data.exteriorColor ?? "",
                    interiorColor: data.interiorColor ?? "",
                    transmission: data.transmission ?? "",
                };
                setCar(data);
                setFields(initialFields);
                setDescription(data.description ?? "");
                setSelectedImages(new Set(data.images.map((_, i) => i)));

                // Автогенерация один раз при открытии, только если у машины ещё нет
                // сохранённого описания — не перезаписываем то, что уже есть/отредактировано.
                if (!data.description) {
                    generateDescription(initialFields, data.aiTitleStatus);
                }
            } catch {
                if (!cancelled) setLoadError(t("loadError"));
            } finally {
                if (!cancelled) setLoadingCar(false);
            }
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [carId]);

    async function generateDescription(overrideFields?: FieldState, overrideTitleStatus?: string | null) {
        const f = overrideFields ?? fields;
        if (!f) return;
        setGenerating(true);
        setGenError(null);
        try {
            const resp = await fetch(`/api/cars/${carId}/fb-description`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ locale }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || t("descriptionErrorFallback"));
            const titleStatus = overrideTitleStatus !== undefined ? overrideTitleStatus : car?.aiTitleStatus;
            const header = buildHeaderLines(f, titleStatus).join("\n");
            setDescription([header, data.paragraph].filter(Boolean).join("\n\n"));
        } catch (e) {
            setGenError(e instanceof Error ? e.message : t("descriptionErrorFallback"));
        } finally {
            setGenerating(false);
        }
    }

    function toggleImage(i: number) {
        setSelectedImages((prev) => {
            const next = new Set(prev);
            if (next.has(i)) next.delete(i);
            else next.add(i);
            return next;
        });
    }

    function setField(key: EditableField, value: string) {
        setFields((prev) => (prev ? { ...prev, [key]: value } : prev));
    }

    async function saveAndSend() {
        if (!fields) return;
        setSending(true);
        setSendError(null);
        try {
            const resp = await fetch(`/api/cars/${carId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...fields, description }),
            });
            if (!resp.ok) throw new Error("HTTP " + resp.status);

            const apiBase = window.location.origin;
            const imgParam = Array.from(selectedImages)
                .sort((a, b) => a - b)
                .join(",");
            const url =
                `https://www.facebook.com/marketplace/create/vehicle?fillFromApp=${carId}&apiBase=${encodeURIComponent(apiBase)}` +
                (imgParam ? `&images=${imgParam}` : "");
            window.open(url, "_blank");
            onClose();
        } catch {
            setSendError(t("sendError"));
        } finally {
            setSending(false);
        }
    }

    const noPhotosSelected = !!car && car.images.length > 0 && selectedImages.size === 0;

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{t("title")}</div>
                    <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label={tCommon("cancel")}>
                        <X size={16} />
                    </button>
                </div>

                {loadingCar && (
                    <div style={{ padding: 32, textAlign: "center", color: "var(--text-muted)" }}>{tCommon("loading")}</div>
                )}

                {!loadingCar && loadError && (
                    <div style={{ padding: 24, color: "var(--danger-text)", fontSize: 13.5 }}>{loadError}</div>
                )}

                {!loadingCar && car && fields && (
                    <>
                        <div className="modal-body">
                            <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginBottom: 14 }}>{t("intro")}</div>

                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
                                {EDITABLE_FIELDS.map((key) => (
                                    <div key={key}>
                                        <label className="field-label">{tFields(`fields.${key}`)}</label>
                                        <input
                                            className="input"
                                            value={fields[key]}
                                            onChange={(e) => setField(key, e.target.value)}
                                        />
                                    </div>
                                ))}
                            </div>

                            <div style={{ marginTop: 18 }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, gap: 10, flexWrap: "wrap" }}>
                                    <label className="field-label" style={{ marginBottom: 0 }}>
                                        {tFields("descriptionLabel")}
                                    </label>
                                    <button className="btn btn-outline btn-sm" onClick={() => generateDescription()} disabled={generating}>
                                        {generating ? t("generating") : t("regenerate")}
                                    </button>
                                </div>
                                {genError && (
                                    <div style={{ color: "var(--danger-text)", fontSize: 12.5, marginBottom: 6 }}>{genError}</div>
                                )}
                                <textarea
                                    className="input"
                                    style={{ minHeight: 220, fontFamily: "inherit", resize: "vertical", whiteSpace: "pre-wrap" }}
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                />
                            </div>

                            {car.images.length > 0 && (
                                <div style={{ marginTop: 18 }}>
                                    <label className="field-label">
                                        {t("photosLabel", { selected: selectedImages.size, total: car.images.length })}
                                    </label>
                                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: 8 }}>
                                        {car.images.map((src, i) => {
                                            const checked = selectedImages.has(i);
                                            return (
                                                <label
                                                    key={i}
                                                    style={{
                                                        position: "relative",
                                                        display: "block",
                                                        cursor: "pointer",
                                                        borderRadius: 8,
                                                        overflow: "hidden",
                                                        border: checked ? "2px solid var(--primary)" : "2px solid transparent",
                                                    }}
                                                >
                                                    {/* eslint-disable-next-line @next/next/no-img-element -- превью произвольных источников (CDN аукциона / data: URL), next/image тут не подходит */}
                                                    <img
                                                        src={src}
                                                        alt=""
                                                        style={{ width: "100%", height: 80, objectFit: "cover", display: "block", opacity: checked ? 1 : 0.35 }}
                                                    />
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => toggleImage(i)}
                                                        style={{ position: "absolute", top: 4, left: 4 }}
                                                    />
                                                </label>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {sendError && <div style={{ color: "var(--danger-text)", fontSize: 13, marginTop: 14 }}>{sendError}</div>}
                        </div>

                        <div className="modal-footer">
                            <button className="btn btn-ghost" onClick={onClose}>
                                {tCommon("cancel")}
                            </button>
                            <button className="btn btn-accent" onClick={saveAndSend} disabled={sending || noPhotosSelected}>
                                {sending ? t("sending") : t("send")}
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
