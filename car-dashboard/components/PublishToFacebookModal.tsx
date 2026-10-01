"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, ArrowRight, Check, Loader2, X } from "lucide-react";
import Lightbox from "yet-another-react-lightbox";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import "yet-another-react-lightbox/styles.css";
import type { CarWithParsed } from "@/lib/car";
import { buildHeaderLines } from "@/lib/description";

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
    // Ссылка на это фото в Vercel Blob — появляется после первой отправки.
    uploadedUrl?: string;
};

// Модалка — визард по шагам, а не одна длинная форма: на каждом шаге видно
// только одно решение, чтобы не перегружать не самого технически подкованного
// пользователя. "photos"/"processing" пропускаются целиком, если у машины
// нет фото. "processing" — последний шаг, но необязательный: можно отправить
// объявление и без обработанных фото.
type StepKey = "fields" | "description" | "photos" | "processing";

// Обработка фона у большего числа фото — только для админов (см. isAdmin
// проп, приходит с сервера через lib/auth/admin.ts); остальным доступны
// первые 3, как и раньше.
const MAX_PROCESS_SELECTION_DEFAULT = 3;
const MAX_PROCESS_SELECTION_ADMIN = 6;

// Статичные фото-примеры "было/стало" (сама модель ничего не генерирует для
// них) — положи файлы по этим путям в car-dashboard/public/examples/.
const EXAMPLE_BEFORE_SRC = "/examples/photo-before.jpg";
const EXAMPLE_AFTER_SRC = "/examples/photo-after.jpg";

// Gemini отдаёт обработанное фото полноразмерным PNG в base64 (1.5–3 МБ).
// Пережимаем в JPEG с ограничением по длинной стороне, прежде чем заливать
// в Blob (см. saveAndSend) — меньше трафика и места в хранилище, а
// Marketplace всё равно ужимает фото сам.
const PROCESSED_MAX_SIDE = 1600;
const PROCESSED_JPEG_QUALITY = 0.8;

function compressDataUrl(dataUrl: string): Promise<string> {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            const scale = Math.min(1, PROCESSED_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(img.naturalWidth * scale);
            canvas.height = Math.round(img.naturalHeight * scale);
            const ctx = canvas.getContext("2d");
            if (!ctx) return resolve(dataUrl);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL("image/jpeg", PROCESSED_JPEG_QUALITY));
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
    });
}

// Единый стиль превью-плиток с фото во всех трёх фото-гридах модалки —
// рамка плавно подсвечивается при выборе, чекбокс крупнее нативного дефолта
// и в цвет бренда (accentColor), чтобы не выглядеть как случайный элемент
// браузерного UI поверх фотографии.
function thumbLabelStyle(active: boolean, disabled = false): React.CSSProperties {
    return {
        position: "relative",
        display: "block",
        cursor: disabled ? "not-allowed" : "pointer",
        borderRadius: 8,
        overflow: "hidden",
        border: active ? "2px solid var(--primary)" : "2px solid transparent",
        transition: "border-color 0.15s ease, opacity 0.15s ease",
    };
}

const thumbCheckboxStyle: React.CSSProperties = {
    position: "absolute",
    top: 6,
    left: 6,
    width: 18,
    height: 18,
    accentColor: "var(--primary)",
    cursor: "pointer",
};

// Визуальный индикатор шагов визарда — живёт вне .modal-body (см. разметку
// ниже), поэтому виден постоянно, даже если содержимое текущего шага длинное
// и скроллится.
function Stepper({ labels, currentIndex }: { labels: string[]; currentIndex: number }) {
    return (
        <div className="modal-stepper">
            {labels.map((label, i) => (
                <div key={label} style={{ display: "flex", alignItems: "center", flex: i < labels.length - 1 ? 1 : undefined }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 7, flexShrink: 0 }}>
                        <div
                            style={{
                                width: 22,
                                height: 22,
                                borderRadius: "50%",
                                flexShrink: 0,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: 11,
                                fontWeight: 700,
                                background: i <= currentIndex ? "var(--primary)" : "var(--neutral-bg)",
                                color: i <= currentIndex ? "#fff" : "var(--text-muted)",
                                transition: "background 0.2s ease, color 0.2s ease",
                            }}
                        >
                            {i < currentIndex ? <Check size={12} /> : i + 1}
                        </div>
                        <span
                            style={{
                                fontSize: 12.5,
                                fontWeight: i === currentIndex ? 600 : 400,
                                color: i === currentIndex ? "var(--text)" : "var(--text-muted)",
                                whiteSpace: "nowrap",
                            }}
                        >
                            {label}
                        </span>
                    </div>
                    {i < labels.length - 1 && (
                        <div
                            style={{
                                flex: 1,
                                height: 2,
                                minWidth: 24,
                                margin: "0 10px",
                                borderRadius: 1,
                                background: i < currentIndex ? "var(--primary)" : "var(--border)",
                                transition: "background 0.2s ease",
                            }}
                        />
                    )}
                </div>
            ))}
        </div>
    );
}

// Единый стиль для сообщений об ошибках — вместо голого цветного текста.
function ErrorNote({ children }: { children: React.ReactNode }) {
    return (
        <div
            style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                background: "var(--danger-bg)",
                color: "var(--danger-text)",
                borderRadius: 8,
                padding: "9px 11px",
                fontSize: 12.5,
                margin: "8px 0",
            }}
        >
            <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{children}</span>
        </div>
    );
}

export default function PublishToFacebookModal({
                                                     carId,
                                                     onClose,
                                                     isAdmin = false,
                                                 }: {
    carId: string;
    onClose: () => void;
    isAdmin?: boolean;
}) {
    const t = useTranslations("analysis.fbModal");
    const tFields = useTranslations("carForm");
    const tCommon = useTranslations("common");
    const locale = useLocale();
    const maxProcessSelection = isAdmin ? MAX_PROCESS_SELECTION_ADMIN : MAX_PROCESS_SELECTION_DEFAULT;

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
    const [stepIndex, setStepIndex] = useState(0);
    // Индекс в processedSlides (см. ниже) для полноэкранного просмотра
    // фото "до/после" обработки ИИ — -1 значит лайтбокс закрыт.
    const [lightboxIndex, setLightboxIndex] = useState(-1);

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
                    // Целевая цена из ИИ-анализа (модалка анализа на дашборде) точнее сырой цены с
                    // аукциона для выставления на продажу — приоритет ей, если она есть.
                    price: data.aiTargetPrice ? String(Math.round(data.aiTargetPrice)) : data.price ?? "",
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
                setStepIndex(0);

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
            const dataUrl = await compressDataUrl(data.dataUrl);
            setPhotoEdits((prev) => ({ ...prev, [i]: { status: "done", dataUrl, useProcessed: false } }));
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
                if (next.size >= maxProcessSelection) return prev;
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
            // получило именно их через GET /api/cars/[id]. Сами фото сначала
            // заливаются в Blob (см. /api/cars/[id]/photos), в карточку идут
            // только ссылки — base64 в теле PATCH давал 413.
            const inUse = Object.entries(photoEdits)
                .map(([k, e]) => [Number(k), e] as const)
                .filter(([i, e]) => e.status === "done" && e.useProcessed && e.dataUrl && selectedImages.has(i));
            const uploaded: Record<number, string> = {};
            await Promise.all(
                inUse.map(async ([i, e]) => {
                    if (e.uploadedUrl) {
                        uploaded[i] = e.uploadedUrl;
                        return;
                    }
                    const resp = await fetch(`/api/cars/${carId}/photos`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ dataUrl: e.dataUrl }),
                    });
                    if (!resp.ok) throw new Error("HTTP " + resp.status);
                    const { url } = (await resp.json()) as { url: string };
                    uploaded[i] = url;
                    // Запоминаем ссылку, чтобы при повторной попытке отправки
                    // (если упал PATCH) не заливать то же фото ещё раз.
                    setPhotoEdits((prev) => ({ ...prev, [i]: { ...prev[i], uploadedUrl: url } }));
                })
            );

            const body: Record<string, unknown> = { ...fields, description };
            if (inUse.length > 0) {
                body.images = car.images.map((src, i) => uploaded[i] ?? src);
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

    const hasPhotos = !!car && car.images.length > 0;
    // Плоский список слайдов "до"/"после" для лайтбокса (см. lightboxIndex) —
    // по каждому отмеченному на обработку фото: оригинал, и следом
    // результат ИИ, если он уже готов.
    const processedSlides = car
        ? Array.from(processSelection)
              .sort((a, b) => a - b)
              .flatMap((i) => {
                  const edit = photoEdits[i];
                  const slides = [{ src: car.images[i] }];
                  if (edit?.status === "done" && edit.dataUrl) slides.push({ src: edit.dataUrl });
                  return slides;
              })
        : [];
    const steps: StepKey[] = hasPhotos ? ["fields", "description", "photos", "processing"] : ["fields", "description"];
    const currentStep = steps[Math.min(stepIndex, steps.length - 1)];
    const isFirstStep = stepIndex === 0;
    const isLastStep = stepIndex === steps.length - 1;
    const noPhotosSelected = hasPhotos && selectedImages.size === 0;
    const canGoNext = currentStep !== "photos" || !noPhotosSelected;

    function goNext() {
        setStepIndex((i) => Math.min(i + 1, steps.length - 1));
    }

    function goBack() {
        setStepIndex((i) => Math.max(i - 1, 0));
    }

    return (
        // На всё окно и без закрытия по клику на фон: визард длинный, и
        // случайный клик мимо панели терял весь ввод. Закрыть — только крестиком.
        <div className="modal-overlay modal-overlay--full">
            <div className="modal-panel modal-panel--full" onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{t("title")}</div>
                    <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label={tCommon("cancel")}>
                        <X size={16} />
                    </button>
                </div>

                {!loadingCar && car && fields && (
                    <Stepper labels={steps.map((s) => t(`${s}StepLabel`))} currentIndex={stepIndex} />
                )}

                {loadingCar && (
                    <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                        <Loader2 size={16} className="spin" />
                        {tCommon("loading")}
                    </div>
                )}

                {!loadingCar && loadError && (
                    <div style={{ padding: 24 }}>
                        <ErrorNote>{loadError}</ErrorNote>
                    </div>
                )}

                {!loadingCar && car && fields && (
                    <>
                        <div className="modal-body" style={{ flex: 1 }}>
                            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>{t(`${currentStep}StepTitle`)}</div>
                            <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 16 }}>
                                {t(`${currentStep}StepInstruction`)}
                            </div>

                            {currentStep === "fields" && (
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
                            )}

                            {currentStep === "description" && (
                                <div>
                                    <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 6 }}>
                                        <button className="btn btn-outline btn-sm" onClick={() => generateDescription()} disabled={generating}>
                                            {generating && <Loader2 size={13} className="spin" />}
                                            {generating ? t("generating") : t("regenerate")}
                                        </button>
                                    </div>
                                    {genError && <ErrorNote>{genError}</ErrorNote>}
                                    <textarea
                                        className="input"
                                        style={{ minHeight: 220, fontFamily: "inherit", resize: "vertical", whiteSpace: "pre-wrap" }}
                                        value={description}
                                        onChange={(e) => setDescription(e.target.value)}
                                    />
                                </div>
                            )}

                            {currentStep === "photos" && car.images.length > 0 && (
                                <div>
                                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))", gap: 8 }}>
                                        {car.images.map((src, i) => {
                                            const included = selectedImages.has(i);
                                            return (
                                                <label key={i} style={thumbLabelStyle(included)}>
                                                    {/* eslint-disable-next-line @next/next/no-img-element -- превью произвольных источников (CDN аукциона), next/image тут не подходит */}
                                                    <img
                                                        src={src}
                                                        alt=""
                                                        style={{ width: "100%", height: 80, objectFit: "cover", display: "block", opacity: included ? 1 : 0.4 }}
                                                    />
                                                    <input
                                                        type="checkbox"
                                                        checked={included}
                                                        onChange={() => toggleImage(i)}
                                                        title={t("includeInListing")}
                                                        style={thumbCheckboxStyle}
                                                    />
                                                </label>
                                            );
                                        })}
                                    </div>
                                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>
                                        {t("photosLabel", { selected: selectedImages.size, total: car.images.length })}
                                    </div>
                                </div>
                            )}

                            {currentStep === "processing" && (
                                <div>
                                    <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14, padding: 10, background: "var(--neutral-bg)", borderRadius: 8, flexWrap: "wrap" }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                                            {/* eslint-disable-next-line @next/next/no-img-element -- статичный пример, лежит в public/examples */}
                                            <img src={EXAMPLE_BEFORE_SRC} alt="" style={{ width: 200, height: 150, objectFit: "cover", borderRadius: 8, display: "block" }} />
                                            <ArrowRight size={22} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                                            {/* eslint-disable-next-line @next/next/no-img-element -- статичный пример, лежит в public/examples */}
                                            <img src={EXAMPLE_AFTER_SRC} alt="" style={{ width: 200, height: 150, objectFit: "cover", borderRadius: 8, display: "block" }} />
                                        </div>
                                        <div style={{ fontSize: 12.5, color: "var(--text-muted)", flex: 1, minWidth: 160 }}>
                                            {t("photoEditMaxHint", { max: maxProcessSelection })}
                                        </div>
                                    </div>

                                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))", gap: 8 }}>
                                        {Array.from(selectedImages)
                                            .sort((a, b) => a - b)
                                            .map((i) => {
                                                const marked = processSelection.has(i);
                                                const capped = !marked && processSelection.size >= maxProcessSelection;
                                                return (
                                                    <label key={i} style={thumbLabelStyle(marked, capped)}>
                                                        {/* eslint-disable-next-line @next/next/no-img-element -- превью произвольных источников (CDN аукциона), next/image тут не подходит */}
                                                        <img
                                                            src={car.images[i]}
                                                            alt=""
                                                            style={{ width: "100%", height: 72, objectFit: "cover", display: "block", opacity: marked ? 1 : capped ? 0.25 : 0.6 }}
                                                        />
                                                        <input
                                                            type="checkbox"
                                                            checked={marked}
                                                            disabled={capped}
                                                            onChange={() => toggleProcessSelection(i)}
                                                            title={t("markForProcessing")}
                                                            style={thumbCheckboxStyle}
                                                        />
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
                                                                onClick={() => setLightboxIndex(processedSlides.findIndex((s) => s.src === car.images[i]))}
                                                                style={{ width: 150, height: 112, objectFit: "cover", borderRadius: 8, display: "block", flexShrink: 0, cursor: "zoom-in" }}
                                                            />
                                                            <ArrowRight size={18} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                                                            {edit?.status === "done" && edit.dataUrl ? (
                                                                // eslint-disable-next-line @next/next/no-img-element -- data: URL из Gemini, next/image тут не подходит
                                                                <img
                                                                    src={edit.dataUrl}
                                                                    alt=""
                                                                    onClick={() => setLightboxIndex(processedSlides.findIndex((s) => s.src === edit.dataUrl))}
                                                                    style={{ width: 150, height: 112, objectFit: "cover", borderRadius: 8, display: "block", flexShrink: 0, cursor: "zoom-in" }}
                                                                />
                                                            ) : (
                                                                <div
                                                                    style={{
                                                                        width: 150,
                                                                        height: 112,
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
                                                                    {edit?.status === "loading" && <Loader2 size={20} className="spin" />}
                                                                    {edit?.status === "error" && <AlertCircle size={20} style={{ color: "var(--danger-text)" }} />}
                                                                </div>
                                                            )}
                                                            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", flex: 1, minWidth: 140 }}>
                                                                <button
                                                                    className="btn btn-outline btn-sm"
                                                                    onClick={() => processPhoto(i)}
                                                                    disabled={edit?.status === "loading"}
                                                                >
                                                                    {edit?.status === "loading" && <Loader2 size={13} className="spin" />}
                                                                    {edit?.status === "loading" ? t("processing") : t("processPhoto")}
                                                                </button>
                                                                {edit?.status === "done" && (
                                                                    <label style={{ fontSize: 12.5, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={!!edit.useProcessed}
                                                                            onChange={() => toggleUseProcessed(i)}
                                                                            style={{ width: 16, height: 16, accentColor: "var(--primary)" }}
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

                                    {sendError && <ErrorNote>{sendError}</ErrorNote>}
                                </div>
                            )}
                        </div>

                        <div className="modal-footer" style={{ justifyContent: "space-between" }}>
                            <div>
                                {!isFirstStep && (
                                    <button className="btn btn-ghost" onClick={goBack}>
                                        {t("back")}
                                    </button>
                                )}
                            </div>
                            <div style={{ display: "flex", gap: 10 }}>
                                {isLastStep ? (
                                    <button className="btn btn-accent" onClick={saveAndSend} disabled={sending}>
                                        {sending && <Loader2 size={14} className="spin" />}
                                        {sending ? t("sending") : t("send")}
                                    </button>
                                ) : (
                                    <button className="btn btn-accent" onClick={goNext} disabled={!canGoNext}>
                                        {t("next")}
                                    </button>
                                )}
                            </div>
                        </div>
                    </>
                )}
                {/* Внутри modal-panel (не рядом с ним): у него уже есть
                    onClick={stopPropagation}, иначе клик по лайтбоксу
                    (React-портал, но синтетическое событие всплывает по
                    дереву React, а не по физическому DOM) долетал бы до
                    modal-overlay и закрывал саму модалку отправки. */}
                <Lightbox
                    open={lightboxIndex >= 0}
                    close={() => setLightboxIndex(-1)}
                    index={lightboxIndex}
                    slides={processedSlides}
                    plugins={[Zoom]}
                />
            </div>
        </div>
    );
}
