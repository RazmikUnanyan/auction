"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, Check, ChevronLeft, ChevronRight, Loader2, Plus, RotateCw, Sparkles, X } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import { buildHeaderLines } from "@/lib/description";

// Публикация машины в Facebook Marketplace — один экран (макет "Publish to
// Facebook 2c"): слева просмотр фото — большое фото и лента миниатюр под ним
// (клик по миниатюре — посмотреть, отметка в углу — добавить в объявление;
// порядок добавления = порядок в объявлении, первое — обложка; на большом
// фото можно заменить фон), справа данные машины и описание, внизу — итог и
// "Отправить в Facebook".

// Порядок — как в макете (две колонки, VIN во всю ширину последним).
const EDITABLE_FIELDS = [
    "year", "make", "model", "trim", "mileage", "price",
    "body", "exteriorColor", "interiorColor", "transmission", "vin",
] as const;
type EditableField = (typeof EDITABLE_FIELDS)[number];
type FieldState = Record<EditableField, string>;

type PhotoEditState = {
    status: "loading" | "done" | "error";
    dataUrl?: string;
    error?: string;
    // Использовать обработанное фото вместо оригинала (кнопка на плитке).
    useProcessed?: boolean;
    // Ссылка на это фото в Vercel Blob — появляется после первой отправки.
    uploadedUrl?: string;
};

// Замена фона у большего числа фото — только для админов (см. isAdmin проп,
// приходит с сервера через lib/auth/admin.ts); остальным доступны 3.
const MAX_PROCESS_SELECTION_DEFAULT = 3;
const MAX_PROCESS_SELECTION_ADMIN = 6;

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

function ErrorNote({ children }: { children: React.ReactNode }) {
    return (
        <div className="fbm-error">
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
    const maxBackgrounds = isAdmin ? MAX_PROCESS_SELECTION_ADMIN : MAX_PROCESS_SELECTION_DEFAULT;

    const [car, setCar] = useState<CarWithParsed | null>(null);
    const [loadingCar, setLoadingCar] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [fields, setFields] = useState<FieldState | null>(null);
    const [description, setDescription] = useState("");
    const [generating, setGenerating] = useState(false);
    const [genError, setGenError] = useState<string | null>(null);
    // Индексы выбранных фото в порядке клика — так они и уйдут в объявление,
    // первое станет обложкой (расширение сохраняет порядок, см. fb-fill.js).
    const [selected, setSelected] = useState<number[]>([]);
    // Фото, открытое в большом просмотре (индекс в car.images).
    const [active, setActive] = useState(0);
    const thumbsRef = useRef<HTMLDivElement>(null);
    const [photoEdits, setPhotoEdits] = useState<Record<number, PhotoEditState>>({});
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
                    // Целевая цена из ИИ-анализа точнее сырой цены с аукциона
                    // для выставления на продажу — приоритет ей, если она есть.
                    price: data.aiTargetPrice ? String(Math.round(data.aiTargetPrice)) : data.price ?? "",
                    body: data.body ?? "",
                    exteriorColor: data.exteriorColor ?? "",
                    interiorColor: data.interiorColor ?? "",
                    transmission: data.transmission ?? "",
                    vin: data.vin ?? "",
                };
                setCar(data);
                setFields(initialFields);
                setDescription(data.description ?? "");
                setActive(0);
                // Первое фото сразу идёт в объявление обложкой и отправляется на
                // замену фона — пользователь видит его уже с новым фоном.
                if (data.images.length > 0) {
                    setSelected([0]);
                    processPhoto(0, data.images[0]);
                } else {
                    setSelected([]);
                }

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

    const photoCount = car?.images.length ?? 0;

    function step(delta: number) {
        if (photoCount < 2) return;
        setActive((a) => (a + delta + photoCount) % photoCount);
    }

    // Листание стрелками ← → — кроме случаев, когда печатают в поле.
    useEffect(() => {
        if (photoCount < 2) return;
        function onKeyDown(e: KeyboardEvent) {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            const el = e.target as HTMLElement | null;
            if (el && el.closest("input, textarea, select, [contenteditable]")) return;
            e.preventDefault();
            setActive((a) => (a + (e.key === "ArrowLeft" ? -1 : 1) + photoCount) % photoCount);
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [photoCount]);

    // Активная миниатюра всегда в видимой части ленты.
    useEffect(() => {
        thumbsRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [active]);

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

    // Замена фона через ИИ (/api/cars/[id]/photo-edit); готовое фото сразу
    // подставляется вместо оригинала — вернуть оригинал можно той же кнопкой.
    // imageUrl передаётся явно при автозапуске из загрузки машины — там car в
    // замыкании ещё не обновился.
    async function processPhoto(i: number, imageUrl?: string) {
        const src = imageUrl ?? car?.images[i];
        if (!src) return;
        setPhotoEdits((prev) => ({ ...prev, [i]: { status: "loading" } }));
        try {
            const resp = await fetch(`/api/cars/${carId}/photo-edit`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ imageUrl: src, locale }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || t("photoEditErrorFallback"));
            const dataUrl = await compressDataUrl(data.dataUrl);
            setPhotoEdits((prev) => ({ ...prev, [i]: { status: "done", dataUrl, useProcessed: true } }));
        } catch (e) {
            setPhotoEdits((prev) => ({
                ...prev,
                [i]: { status: "error", error: e instanceof Error ? e.message : t("photoEditErrorFallback") },
            }));
        }
    }

    // Сколько фото "заняли" лимит замены фона: в работе или с новым фоном.
    function isMarked(i: number): boolean {
        const e = photoEdits[i];
        return !!e && (e.status === "loading" || (e.status === "done" && !!e.useProcessed));
    }
    const markedCount = selected.filter(isMarked).length;
    const processedCount = selected.filter((i) => photoEdits[i]?.status === "done" && photoEdits[i]?.useProcessed).length;

    function toggleBackground(i: number) {
        const e = photoEdits[i];
        if (e?.status === "loading") return;
        const turningOn = !(e?.status === "done" && e.useProcessed);
        if (turningOn && !isMarked(i) && markedCount >= maxBackgrounds) return;
        // Новый фон имеет смысл только для фото в объявлении — добавляем его.
        if (turningOn && !selected.includes(i)) setSelected((prev) => (prev.includes(i) ? prev : [...prev, i]));
        if (e?.status === "done") {
            if (!e.useProcessed && markedCount >= maxBackgrounds) return;
            setPhotoEdits((prev) => ({ ...prev, [i]: { ...e, useProcessed: !e.useProcessed } }));
            return;
        }
        if (markedCount >= maxBackgrounds) return;
        processPhoto(i);
    }

    function toggleImage(i: number) {
        if (!selected.includes(i)) {
            setSelected((prev) => (prev.includes(i) ? prev : [...prev, i]));
            return;
        }
        setSelected((prev) => prev.filter((x) => x !== i));
        // Сняли фото с объявления — снимаем и его новый фон (сам результат
        // остаётся в кэше: при повторном выборе не нужно звать ИИ заново).
        setPhotoEdits((edits) => {
            const e = edits[i];
            return e?.status === "done" && e.useProcessed ? { ...edits, [i]: { ...e, useProcessed: false } } : edits;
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
            // Фото с новым фоном подменяют оригинал по тому же индексу —
            // сохраняем их в карточку машины, чтобы расширение получило именно
            // их через GET /api/cars/[id]. Сами фото сначала заливаются в Blob
            // (см. /api/cars/[id]/photos), в карточку идут только ссылки —
            // base64 в теле PATCH давал 413.
            const inUse = Object.entries(photoEdits)
                .map(([k, e]) => [Number(k), e] as const)
                .filter(([i, e]) => e.status === "done" && e.useProcessed && e.dataUrl && selected.includes(i));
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

            // Порядок индексов = порядок фото в объявлении (первое — обложка).
            const apiBase = window.location.origin;
            const url =
                `https://www.facebook.com/marketplace/create/vehicle?fillFromApp=${carId}&apiBase=${encodeURIComponent(apiBase)}` +
                (selected.length ? `&images=${selected.join(",")}` : "");
            window.open(url, "_blank");
            onClose();
        } catch {
            setSendError(t("sendError"));
        } finally {
            setSending(false);
        }
    }

    const hasPhotos = !!car && car.images.length > 0;
    const noPhotosSelected = hasPhotos && selected.length === 0;
    const subtitle = car
        ? [[car.year, car.make, car.model, car.trim].filter(Boolean).join(" "), car.vin ? `#${car.vin.slice(-6)}` : null]
              .filter(Boolean)
              .join(" · ")
        : "";

    // Фото с новым фоном показываем вместо оригинала.
    function photoSrc(i: number): string {
        const edit = photoEdits[i];
        return edit?.status === "done" && edit.useProcessed && edit.dataUrl ? edit.dataUrl : car?.images[i] ?? "";
    }

    function backgroundButton(i: number) {
        const e = photoEdits[i];
        const marked = isMarked(i);
        // Лимит исчерпан — кнопка видна, но выключена (кроме уже отмеченных фото).
        const capped = !marked && markedCount >= maxBackgrounds;
        const loading = e?.status === "loading";
        const failed = e?.status === "error";
        return (
            <button
                type="button"
                className={"fbm-bg" + (marked && !loading ? " is-active" : "") + (failed ? " is-error" : "")}
                disabled={loading || capped}
                title={failed ? e?.error : capped ? t("backgroundLimit", { max: maxBackgrounds }) : undefined}
                onClick={(ev) => {
                    ev.stopPropagation();
                    toggleBackground(i);
                }}
            >
                {loading ? (
                    <>
                        <Loader2 size={12} className="spin" /> {t("replacing")}
                    </>
                ) : marked ? (
                    <>
                        <Sparkles size={12} /> {t("newBackground")}
                    </>
                ) : failed ? (
                    <>
                        <RotateCw size={12} /> {t("retryBackground")}
                    </>
                ) : (
                    t("replaceBackground")
                )}
            </button>
        );
    }

    return (
        // Без закрытия по клику на фон: случайный клик мимо окна терял бы весь
        // ввод. Закрыть — крестиком или "Отмена".
        <div className="modal-overlay fbm-overlay">
            <div className="fbm" role="dialog" aria-modal="true" aria-label={t("title")}>
                <div className="fbm-hd">
                    <div className="fbm-hd-text">
                        <b>{t("title")}</b>
                        {subtitle && <span>{subtitle}</span>}
                    </div>
                    <button type="button" className="fbm-x" onClick={onClose} aria-label={tCommon("cancel")} title={tCommon("cancel")}>
                        <X size={16} />
                    </button>
                </div>

                {loadingCar && (
                    <div className="fbm-state">
                        <Loader2 size={16} className="spin" />
                        {tCommon("loading")}
                    </div>
                )}

                {!loadingCar && loadError && (
                    <div className="fbm-state">
                        <ErrorNote>{loadError}</ErrorNote>
                    </div>
                )}

                {!loadingCar && car && fields && (
                    <>
                        <div className="fbm-body">
                            <div className="fbm-main">
                                {!hasPhotos && <span className="fbm-sub">{t("noPhotos")}</span>}

                                {hasPhotos && (() => {
                                    const i = Math.min(active, car.images.length - 1);
                                    const order = selected.indexOf(i);
                                    const on = order >= 0;
                                    return (
                                        <div className="fbm-viewer">
                                            <div className="fbm-stage">
                                                {/* eslint-disable-next-line @next/next/no-img-element -- фото с CDN аукциона / data: URL из ИИ, next/image тут не подходит */}
                                                <img src={photoSrc(i)} alt={t("photoLabel", { n: i + 1 })} />
                                                {on && <span className="fbm-num">{order + 1}</span>}
                                                {order === 0 && <span className="fbm-cover">{t("cover")}</span>}
                                                {photoEdits[i]?.status === "loading" && (
                                                    <div className="fbm-stage-loading">
                                                        <Loader2 size={22} className="spin" />
                                                        {t("replacing")}
                                                    </div>
                                                )}
                                                <span className="fbm-counter">
                                                    {i + 1} / {car.images.length}
                                                </span>
                                                {car.images.length > 1 && (
                                                    <>
                                                        <button type="button" className="fbm-nav is-prev" onClick={() => step(-1)} aria-label={t("prevPhoto")} title={t("prevPhoto")}>
                                                            <ChevronLeft size={20} />
                                                        </button>
                                                        <button type="button" className="fbm-nav is-next" onClick={() => step(1)} aria-label={t("nextPhoto")} title={t("nextPhoto")}>
                                                            <ChevronRight size={20} />
                                                        </button>
                                                    </>
                                                )}
                                                <div className="fbm-stage-actions">
                                                    <button
                                                        type="button"
                                                        className={"fbm-pick" + (on ? " is-on" : "")}
                                                        onClick={() => toggleImage(i)}
                                                        aria-pressed={on}
                                                        title={on ? t("removeFromListing") : undefined}
                                                    >
                                                        {on ? <Check size={15} /> : <Plus size={15} />}
                                                        {on ? t("inListing") : t("addToListing")}
                                                    </button>
                                                    {backgroundButton(i)}
                                                </div>
                                            </div>

                                            <div className="fbm-thumbs" ref={thumbsRef}>
                                                {car.images.map((_, j) => {
                                                    const thumbOrder = selected.indexOf(j);
                                                    const thumbOn = thumbOrder >= 0;
                                                    const processed = photoEdits[j]?.status === "done" && photoEdits[j]?.useProcessed;
                                                    return (
                                                        <div
                                                            key={j}
                                                            data-i={j}
                                                            className={"fbm-thumb" + (j === i ? " is-active" : "") + (thumbOn ? " is-on" : "")}
                                                        >
                                                            <button
                                                                type="button"
                                                                className="fbm-thumb-view"
                                                                onClick={() => setActive(j)}
                                                                aria-label={t("photoLabel", { n: j + 1 })}
                                                                aria-current={j === i}
                                                            >
                                                                {/* eslint-disable-next-line @next/next/no-img-element -- фото с CDN аукциона / data: URL из ИИ, next/image тут не подходит */}
                                                                <img src={photoSrc(j)} alt="" loading="lazy" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className={"fbm-thumb-check" + (thumbOn ? " is-on" : "")}
                                                                onClick={() => toggleImage(j)}
                                                                aria-pressed={thumbOn}
                                                                aria-label={thumbOn ? t("removeFromListing") : t("addToListing")}
                                                                title={thumbOn ? t("removeFromListing") : t("addToListing")}
                                                            >
                                                                {thumbOn ? thumbOrder + 1 : null}
                                                            </button>
                                                            {processed && (
                                                                <span className="fbm-thumb-bg" aria-hidden="true">
                                                                    <Sparkles size={10} />
                                                                </span>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })()}

                                {hasPhotos && <span className="fbm-sub fbm-note">{t("backgroundNote", { max: maxBackgrounds })}</span>}
                            </div>

                            <div className="fbm-side">
                                <div className="fbm-blk">
                                    <div className="fbm-sh-text">
                                        <span className="fbm-h">{t("detailsTitle")}</span>
                                        <span className="fbm-sub">{t("detailsHint")}</span>
                                    </div>
                                    <div className="fbm-fields">
                                        {EDITABLE_FIELDS.map((key) => (
                                            <label key={key} className={"fbm-field" + (key === "vin" ? " is-wide" : "")}>
                                                <span>{tFields(`fields.${key}`)}</span>
                                                <input value={fields[key]} onChange={(e) => setField(key, e.target.value)} />
                                            </label>
                                        ))}
                                    </div>
                                </div>

                                <div className="fbm-desc">
                                    <div className="fbm-desc-head">
                                        <span className="fbm-h">{t("descriptionTitle")}</span>
                                        <button type="button" className="fbm-gen" onClick={() => generateDescription()} disabled={generating}>
                                            {generating ? <Loader2 size={13} className="spin" /> : <RotateCw size={13} />}
                                            {generating ? t("generating") : t("regenerate")}
                                        </button>
                                    </div>
                                    {genError && <ErrorNote>{genError}</ErrorNote>}
                                    <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
                                </div>
                            </div>
                        </div>

                        <div className="fbm-ft">
                            {hasPhotos && (
                                <span className="fbm-sum">
                                    {t.rich("summary", {
                                        photos: selected.length,
                                        processed: processedCount,
                                        b: (chunks) => <b>{chunks}</b>,
                                    })}
                                </span>
                            )}
                            {sendError && <span className="fbm-warn">{sendError}</span>}
                            <div className="fbm-spacer" />
                            <button type="button" className="fbm-cancel" onClick={onClose}>
                                {tCommon("cancel")}
                            </button>
                            {noPhotosSelected && <span className="fbm-warn">{t("selectPhotoWarning")}</span>}
                            <button type="button" className="fbm-send" onClick={saveAndSend} disabled={sending || noPhotosSelected}>
                                {sending && <Loader2 size={14} className="spin" />}
                                {sending ? t("sending") : t("send")}
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
