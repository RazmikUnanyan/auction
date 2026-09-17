"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, ArrowRight, Check, ChevronDown, ChevronUp, Loader2, Wand2, X } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";

const EDITABLE_FIELDS = [
    "year", "make", "model", "trim", "mileage", "price", "vin",
    "body", "exteriorColor", "interiorColor", "transmission",
] as const;
type EditableField = (typeof EDITABLE_FIELDS)[number];
type FieldState = Record<EditableField, string>;

type PhotoEditState = {
    status: "idle" | "loading" | "done" | "error";
    dataUrl?: string;
    error?: string;
    useProcessed?: boolean;
};

const MAX_PROCESS_SELECTION = 4;

// Статичные фото-примеры "было/стало" (сама модель ничего не генерирует для
// них) — положи файлы по этим путям в car-dashboard/public/examples/.
const EXAMPLE_BEFORE_SRC = "/examples/photo-before.jpg";
const EXAMPLE_AFTER_SRC = "/examples/photo-after.jpg";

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

// Свёрнутая по умолчанию секция модалки — крупные примеры/фото не занимают
// места, пока пользователь сам не откроет нужный раздел.
function Section({
    title,
    icon,
    defaultOpen = true,
    children,
}: {
    title: string;
    icon?: React.ReactNode;
    defaultOpen?: boolean;
    children: React.ReactNode;
}) {
    const [open, setOpen] = useState(defaultOpen);
    return (
        <div style={{ marginTop: 14 }}>
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                className="fb-section-title"
                style={{ width: "100%", background: "none", border: "none", padding: 0, cursor: "pointer", justifyContent: "space-between" }}
            >
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {icon}
                    {title}
                </span>
                {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {open && <div style={{ marginTop: 8 }}>{children}</div>}
        </div>
    );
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
    const [photoEdits, setPhotoEdits] = useState<Record<number, PhotoEditState>>({});
    const [processSelection, setProcessSelection] = useState<Set<number>>(new Set());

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
                setSelectedImages(new Set());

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

    async function processPhoto(i: number) {
        if (!car) return;
        setPhotoEdits((prev) => ({ ...prev, [i]: { status: "loading" } }));
        try {
            const resp = await fetch(`/api/cars/${carId}/photo-edit`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ imageUrl: car.images[i], locale }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || t("photoEditErrorFallback"));
            setPhotoEdits((prev) => ({ ...prev, [i]: { status: "done", dataUrl: data.dataUrl, useProcessed: false } }));
        } catch (e) {
            setPhotoEdits((prev) => ({
                ...prev,
                [i]: { status: "error", error: e instanceof Error ? e.message : t("photoEditErrorFallback") },
            }));
        }
    }

    async function processSelectedPhotos() {
        await Promise.all(Array.from(processSelection).map((i) => processPhoto(i)));
    }

    function toggleUseProcessed(i: number) {
        setPhotoEdits((prev) => {
            const entry = prev[i];
            if (!entry || entry.status !== "done") return prev;
            return { ...prev, [i]: { ...entry, useProcessed: !entry.useProcessed } };
        });
    }

    function toggleProcessSelection(i: number) {
        setProcessSelection((prev) => {
            const next = new Set(prev);
            if (next.has(i)) {
                next.delete(i);
            } else {
                if (next.size >= MAX_PROCESS_SELECTION) return prev;
                next.add(i);
            }
            return next;
        });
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
        if (!fields || !car) return;
        setSending(true);
        setSendError(null);
        try {
            // Обработанные фото, для которых пользователь оставил галочку
            // "использовать в объявлении", подменяют оригинал по тому же
            // индексу — сохраняем их в карточку машины, чтобы расширение
            // получило именно их через GET /api/cars/[id].
            const hasProcessedInUse = Object.values(photoEdits).some((e) => e.status === "done" && e.useProcessed);
            const body: Record<string, unknown> = { ...fields, description };
            if (hasProcessedInUse) {
                body.images = car.images.map((src, i) => {
                    const edit = photoEdits[i];
                    return edit && edit.status === "done" && edit.useProcessed && edit.dataUrl ? edit.dataUrl : src;
                });
            }

            const resp = await fetch(`/api/cars/${carId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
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
                            <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 12 }}>{t("intro")}</div>

                            <Section title={t("fieldsSectionTitle")}>
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(128px, 1fr))", gap: 8 }}>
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
                            </Section>

                            <Section title={tFields("descriptionLabel")}>
                                <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 6 }}>
                                    <button className="btn btn-outline btn-sm" onClick={() => generateDescription()} disabled={generating}>
                                        {generating ? t("generating") : t("regenerate")}
                                    </button>
                                </div>
                                {genError && (
                                    <div style={{ color: "var(--danger-text)", fontSize: 12.5, marginBottom: 6 }}>{genError}</div>
                                )}
                                <textarea
                                    className="input"
                                    style={{ minHeight: 170, fontFamily: "inherit", resize: "vertical", whiteSpace: "pre-wrap" }}
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                />
                            </Section>

                            {car.images.length > 0 && (
                                <Section title={t("photoEditSectionTitle")} icon={<Wand2 size={13} />}>
                                    <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 12, padding: 10, background: "var(--neutral-bg)", borderRadius: 8, flexWrap: "wrap" }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                                            {/* eslint-disable-next-line @next/next/no-img-element -- статичный пример, лежит в public/examples */}
                                            <img src={EXAMPLE_BEFORE_SRC} alt="" style={{ width: 170, height: 128, objectFit: "cover", borderRadius: 8, display: "block" }} />
                                            <ArrowRight size={20} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                                            {/* eslint-disable-next-line @next/next/no-img-element -- статичный пример, лежит в public/examples */}
                                            <img src={EXAMPLE_AFTER_SRC} alt="" style={{ width: 170, height: 128, objectFit: "cover", borderRadius: 8, display: "block" }} />
                                        </div>
                                        <div style={{ fontSize: 12.5, color: "var(--text-muted)", flex: 1, minWidth: 160 }}>
                                            {t("photoEditIntro")} {t("photoEditMaxHint", { max: MAX_PROCESS_SELECTION })}
                                        </div>
                                    </div>

                                    <label className="field-label">
                                        {t("photosLabel", { selected: selectedImages.size, total: car.images.length })}
                                    </label>
                                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))", gap: 8 }}>
                                        {car.images.map((src, i) => {
                                            const included = selectedImages.has(i);
                                            const marked = processSelection.has(i);
                                            const edit = photoEdits[i];
                                            const capped = !marked && processSelection.size >= MAX_PROCESS_SELECTION;
                                            const usingProcessed = edit?.status === "done" && edit.useProcessed && !!edit.dataUrl;
                                            const displaySrc = usingProcessed ? (edit?.dataUrl as string) : src;
                                            return (
                                                <label
                                                    key={i}
                                                    style={{
                                                        position: "relative",
                                                        display: "block",
                                                        cursor: "pointer",
                                                        borderRadius: 8,
                                                        overflow: "hidden",
                                                        border: included ? "2px solid var(--primary)" : "2px solid transparent",
                                                    }}
                                                >
                                                    {/* eslint-disable-next-line @next/next/no-img-element -- превью произвольных источников (CDN аукциона / data: URL), next/image тут не подходит */}
                                                    <img
                                                        src={displaySrc}
                                                        alt=""
                                                        style={{ width: "100%", height: 72, objectFit: "cover", display: "block", opacity: included ? 1 : 0.35 }}
                                                    />
                                                    <input
                                                        type="checkbox"
                                                        checked={included}
                                                        onChange={() => toggleImage(i)}
                                                        title={t("includeInListing")}
                                                        style={{ position: "absolute", top: 4, left: 4 }}
                                                    />
                                                    <button
                                                        type="button"
                                                        title={t("markForProcessing")}
                                                        disabled={capped}
                                                        onClick={(e) => {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            toggleProcessSelection(i);
                                                        }}
                                                        style={{
                                                            position: "absolute",
                                                            top: 4,
                                                            right: 4,
                                                            width: 20,
                                                            height: 20,
                                                            display: "inline-flex",
                                                            alignItems: "center",
                                                            justifyContent: "center",
                                                            borderRadius: 5,
                                                            border: "none",
                                                            background: marked ? "var(--primary)" : "rgba(15, 23, 42, 0.55)",
                                                            color: "#fff",
                                                            cursor: capped ? "not-allowed" : "pointer",
                                                            opacity: capped ? 0.4 : 1,
                                                        }}
                                                    >
                                                        <Wand2 size={11} />
                                                    </button>
                                                    {usingProcessed && (
                                                        <span
                                                            title={t("useProcessed")}
                                                            style={{
                                                                position: "absolute",
                                                                bottom: 4,
                                                                right: 4,
                                                                width: 16,
                                                                height: 16,
                                                                display: "inline-flex",
                                                                alignItems: "center",
                                                                justifyContent: "center",
                                                                borderRadius: "50%",
                                                                background: "var(--primary)",
                                                                color: "#fff",
                                                            }}
                                                        >
                                                            <Check size={10} />
                                                        </span>
                                                    )}
                                                </label>
                                            );
                                        })}
                                    </div>

                                    {processSelection.size > 0 && (
                                        <div style={{ marginTop: 12 }}>
                                            <button className="btn btn-outline btn-sm" onClick={processSelectedPhotos} style={{ marginBottom: 10 }}>
                                                {t("processSelectedPhotos", { count: processSelection.size })}
                                            </button>

                                            {Array.from(processSelection)
                                                .sort((a, b) => a - b)
                                                .map((i) => {
                                                    const edit = photoEdits[i];
                                                    return (
                                                        <div key={i} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: 10, background: "var(--neutral-bg)", borderRadius: 8, marginBottom: 8 }}>
                                                            {/* eslint-disable-next-line @next/next/no-img-element -- превью произвольных источников, next/image тут не подходит */}
                                                            <img
                                                                src={car.images[i]}
                                                                alt=""
                                                                style={{ width: 130, height: 98, objectFit: "cover", borderRadius: 8, display: "block", flexShrink: 0 }}
                                                            />
                                                            <ArrowRight size={18} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                                                            {edit?.status === "done" && edit.dataUrl ? (
                                                                // eslint-disable-next-line @next/next/no-img-element -- data: URL из Gemini, next/image тут не подходит
                                                                <img
                                                                    src={edit.dataUrl}
                                                                    alt=""
                                                                    style={{ width: 130, height: 98, objectFit: "cover", borderRadius: 8, display: "block", flexShrink: 0 }}
                                                                />
                                                            ) : (
                                                                <div
                                                                    style={{
                                                                        width: 130,
                                                                        height: 98,
                                                                        borderRadius: 8,
                                                                        border: "1px dashed var(--border)",
                                                                        display: "flex",
                                                                        alignItems: "center",
                                                                        justifyContent: "center",
                                                                        flexShrink: 0,
                                                                        color: "var(--text-muted)",
                                                                    }}
                                                                    title={edit?.status === "error" ? edit.error : undefined}
                                                                >
                                                                    {edit?.status === "loading" && <Loader2 size={20} />}
                                                                    {edit?.status === "error" && <AlertCircle size={20} style={{ color: "var(--danger-text)" }} />}
                                                                </div>
                                                            )}
                                                            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", flex: 1, minWidth: 140 }}>
                                                                <button
                                                                    className="btn btn-outline btn-sm"
                                                                    onClick={() => processPhoto(i)}
                                                                    disabled={edit?.status === "loading"}
                                                                >
                                                                    {edit?.status === "loading" ? t("processing") : t("processPhoto")}
                                                                </button>
                                                                {edit?.status === "done" && (
                                                                    <label style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={!!edit.useProcessed}
                                                                            onChange={() => toggleUseProcessed(i)}
                                                                        />
                                                                        {t("useProcessed")}
                                                                    </label>
                                                                )}
                                                                {edit?.status === "error" && (
                                                                    <span style={{ fontSize: 11.5, color: "var(--danger-text)" }}>{edit.error}</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                        </div>
                                    )}
                                </Section>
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
