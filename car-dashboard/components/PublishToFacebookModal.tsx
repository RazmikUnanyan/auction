"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, Check, ChevronLeft, ChevronRight, ImagePlus, Loader2, Plus, RotateCw, Sparkles, Trash2, X } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import { buildFbDescription } from "@/lib/description";
import { isProcessedPhotoUrl } from "@/lib/photos";

// Публикация машины в Facebook Marketplace — один экран (макет "Publish to
// Facebook 2c"): слева просмотр фото — большое фото и лента миниатюр под ним
// (клик по миниатюре — посмотреть, отметка в углу — добавить в объявление;
// порядок добавления = порядок в объявлении, первое — обложка; на большом
// фото можно заменить фон), справа данные машины и описание, внизу — итог и
// "Отправить в Facebook".
//
// Замена фона сохраняется сразу: обработанное фото заливается в Blob и
// заменяет оригинал в карточке машины. В следующий раз оно показывается уже
// обработанным, и замена для него не запускается (ни автоматически для
// обложки, ни кнопкой). Вернуть оригинал можно в пределах этого окна.

// Порядок — как в макете (две колонки, VIN во всю ширину последним).
const EDITABLE_FIELDS = [
    "year", "make", "model", "trim", "mileage", "price",
    "body", "exteriorColor", "interiorColor", "transmission", "vin",
] as const;
type EditableField = (typeof EDITABLE_FIELDS)[number];
type FieldState = Record<EditableField, string>;

// Замена фона, сделанная в этом окне. Сейчас в карточке стоит processedUrl или
// (если вернули оригинал) originalUrl; dataUrl — то же фото локально, чтобы
// показать его сразу, не дожидаясь загрузки из Blob. При ошибке сохранения
// dataUrl остаётся — "Повторить" только сохраняет его, без нового вызова ИИ.
type PhotoEditState = {
    status: "loading" | "done" | "error";
    error?: string;
    originalUrl?: string;
    processedUrl?: string;
    dataUrl?: string;
};

// Замена фона у большего числа фото — только для админов (см. isAdmin проп,
// приходит с сервера через lib/auth/admin.ts); остальным доступны 3.
const MAX_PROCESS_SELECTION_DEFAULT = 3;
const MAX_PROCESS_SELECTION_ADMIN = 6;

// Gemini отдаёт обработанное фото полноразмерным PNG в base64 (1.5–3 МБ).
// Пережимаем в JPEG с ограничением по длинной стороне, прежде чем заливать
// в Blob (см. processPhoto) — меньше трафика и места в хранилище, а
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

function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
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
    // Индексы выбранных фото в порядке клика — так они и уйдут в объявление,
    // первое станет обложкой (расширение сохраняет порядок, см. fb-fill.js).
    const [selected, setSelected] = useState<number[]>([]);
    // Фото, открытое в большом просмотре (индекс в car.images).
    const [active, setActive] = useState(0);
    const thumbsRef = useRef<HTMLDivElement>(null);
    const [photoEdits, setPhotoEdits] = useState<Record<number, PhotoEditState>>({});
    const [sending, setSending] = useState(false);
    const [sendError, setSendError] = useState<string | null>(null);
    const [photoSaveError, setPhotoSaveError] = useState<string | null>(null);
    // Актуальный список фото машины и очередь его сохранения: замены фона
    // могут закончиться одновременно — сохраняем по одной, всегда свежий список.
    const imagesRef = useRef<string[]>([]);
    const saveChain = useRef<Promise<void>>(Promise.resolve());
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(false);
    const [uploadError, setUploadError] = useState<string | null>(null);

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
                imagesRef.current = data.images;
                setFields(initialFields);
                setDescription(data.description ?? "");
                setActive(0);
                // Первое фото сразу идёт в объявление обложкой и отправляется на
                // замену фона — пользователь видит его уже с новым фоном. Если фон
                // у него уже заменён (прошлое открытие окна) — повторно не запускаем.
                if (data.images.length > 0) {
                    setSelected([0]);
                    if (!isProcessedPhotoUrl(data.images[0])) processPhoto(0, data.images[0]);
                } else {
                    setSelected([]);
                }

                // Автогенерация один раз при открытии, только если у машины ещё нет
                // сохранённого описания — не перезаписываем то, что уже есть/отредактировано.
                if (!data.description) {
                    setDescription(buildFbDescription(initialFields, data.aiTitleStatus, data.features));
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

    // Пересобрать описание по шаблону (lib/description.ts) из текущих полей формы.
    function generateDescription() {
        if (!fields || !car) return;
        setDescription(buildFbDescription(fields, car.aiTitleStatus, car.features));
    }

    // Новый список фото машины: сразу в интерфейсе и в очередь сохранения
    // (PATCH всего списка — того, что актуален в момент отправки).
    function saveImages(next: string[]) {
        imagesRef.current = next;
        setCar((c) => (c ? { ...c, images: next } : c));
        setPhotoSaveError(null);
        saveChain.current = saveChain.current
            .then(async () => {
                const resp = await fetch(`/api/cars/${carId}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ images: imagesRef.current }),
                });
                if (!resp.ok) throw new Error("HTTP " + resp.status);
            })
            .catch(() => setPhotoSaveError(t("photoSaveError")));
    }

    // Заменить фото по индексу в карточке машины.
    function persistImage(i: number, url: string) {
        const next = [...imagesRef.current];
        next[i] = url;
        saveImages(next);
    }

    // Фото с компьютера: пережимаем как обработанные, заливаем в Blob и
    // добавляем в конец списка машины и в объявление. По одному — так порядок
    // в объявлении совпадает с порядком выбора файлов.
    async function uploadPhotos(files: File[]) {
        if (!files.length) return;
        setUploading(true);
        setUploadError(null);
        for (const file of files) {
            try {
                if (!file.type.startsWith("image/")) throw new Error("not an image");
                const raw = await readFileAsDataUrl(file);
                const dataUrl = await compressDataUrl(raw);
                const resp = await fetch(`/api/cars/${carId}/photos`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ dataUrl, kind: "upload" }),
                });
                if (!resp.ok) throw new Error("HTTP " + resp.status);
                const { url } = (await resp.json()) as { url: string };
                const i = imagesRef.current.length;
                saveImages([...imagesRef.current, url]);
                setSelected((prev) => [...prev, i]);
                setActive(i);
            } catch {
                setUploadError(t("uploadError"));
            }
        }
        setUploading(false);
    }

    // Удалить фото из карточки машины. Индексы выбранных фото и замен фона
    // за ним сдвигаются; пока идёт замена фона, удаление недоступно — её
    // результат сохраняется по индексу.
    function deletePhotos(indices: number[]) {
        if (anyProcessing || !indices.length) return;
        const message =
            indices.length === 1 ? t("deletePhotoConfirm") : t("deleteSelectedConfirm", { count: indices.length });
        if (!window.confirm(message)) return;
        const removed = new Set(indices);
        // Новый индекс фото: минус число удалённых перед ним.
        const shift = (x: number) => x - indices.filter((d) => d < x).length;
        saveImages(imagesRef.current.filter((_, j) => !removed.has(j)));
        setSelected((prev) => prev.filter((x) => !removed.has(x)).map(shift));
        setPhotoEdits((prev) => {
            const next: Record<number, PhotoEditState> = {};
            for (const [k, v] of Object.entries(prev)) {
                const j = Number(k);
                if (!removed.has(j)) next[shift(j)] = v;
            }
            return next;
        });
        setActive((a) => Math.max(0, Math.min(shift(a), imagesRef.current.length - 1)));
    }

    // Замена фона через ИИ (/api/cars/[id]/photo-edit). Готовое фото пережимаем,
    // заливаем в Blob (/api/cars/[id]/photos) и сразу ставим вместо оригинала в
    // карточке машины. imageUrl передаётся явно при автозапуске из загрузки
    // машины — там car в замыкании ещё не обновился. readyDataUrl — результат ИИ
    // из прошлой попытки, когда упало только сохранение: тогда ИИ не зовём.
    async function processPhoto(i: number, imageUrl?: string, readyDataUrl?: string) {
        const src = imageUrl ?? imagesRef.current[i];
        if (!src) return;
        setPhotoEdits((prev) => ({ ...prev, [i]: { status: "loading" } }));
        let dataUrl = readyDataUrl;
        try {
            if (!dataUrl) {
                const resp = await fetch(`/api/cars/${carId}/photo-edit`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ imageUrl: src, locale }),
                });
                const data = await resp.json();
                if (!resp.ok) throw new Error(data.error || t("photoEditErrorFallback"));
                dataUrl = await compressDataUrl(data.dataUrl);
            }
            const upload = await fetch(`/api/cars/${carId}/photos`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ dataUrl }),
            });
            if (!upload.ok) {
                const detail = await upload.json().catch(() => null);
                // warn, а не error: в dev Next.js показывает console.error красным
                // оверлеем поверх страницы, а ошибку пользователь и так видит на фото.
                console.warn("[publish] не удалось сохранить фото с новым фоном:", detail?.error ?? upload.status);
                throw new Error(t("photoSaveError"));
            }
            const { url } = (await upload.json()) as { url: string };
            persistImage(i, url);
            setPhotoEdits((prev) => ({ ...prev, [i]: { status: "done", originalUrl: src, processedUrl: url, dataUrl } }));
        } catch (e) {
            setPhotoEdits((prev) => ({
                ...prev,
                [i]: {
                    status: "error",
                    error: e instanceof Error ? e.message : t("photoEditErrorFallback"),
                    originalUrl: src,
                    dataUrl,
                },
            }));
        }
    }

    // Сейчас в карточке стоит фото с новым фоном (сделанным здесь или раньше).
    function hasNewBackground(i: number): boolean {
        return isProcessedPhotoUrl(car?.images[i]);
    }

    // Лимит замен за одно открытие окна: фото в работе и замены, сделанные здесь
    // и не отменённые. Обработанные в прошлые разы фото лимит не занимают.
    function isMarked(i: number): boolean {
        const e = photoEdits[i];
        return !!e && (e.status === "loading" || (e.status === "done" && car?.images[i] === e.processedUrl));
    }
    const markedCount = photoCount ? Array.from({ length: photoCount }, (_, i) => i).filter(isMarked).length : 0;
    const processedCount = selected.filter(hasNewBackground).length;
    const anyProcessing = Object.values(photoEdits).some((e) => e.status === "loading");

    function toggleBackground(i: number) {
        const e = photoEdits[i];
        if (e?.status === "loading") return;
        if (e?.status === "done" && e.originalUrl && e.processedUrl) {
            // Замена сделана в этом окне: можно вернуть оригинал и снова поставить новый фон.
            if (car?.images[i] === e.processedUrl) {
                persistImage(i, e.originalUrl);
                return;
            }
            if (markedCount >= maxBackgrounds) return;
            persistImage(i, e.processedUrl);
        } else if (e?.status === "error" && e.dataUrl) {
            // ИИ отработал, упало только сохранение — повторяем сохранение.
            processPhoto(i, e.originalUrl, e.dataUrl);
        } else {
            // Фон уже заменён в прошлый раз — повторно не обрабатываем.
            if (hasNewBackground(i)) return;
            if (markedCount >= maxBackgrounds) return;
            processPhoto(i);
        }
        // Новый фон имеет смысл только для фото в объявлении — добавляем его.
        if (!selected.includes(i)) setSelected((prev) => (prev.includes(i) ? prev : [...prev, i]));
    }

    function toggleImage(i: number) {
        setSelected((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]));
    }

    // Уже выбранные остаются на своих местах (обложка не меняется), остальные
    // добавляются за ними по порядку.
    function selectAll() {
        setSelected((prev) => [...prev, ...Array.from({ length: photoCount }, (_, i) => i).filter((i) => !prev.includes(i))]);
    }

    function setField(key: EditableField, value: string) {
        setFields((prev) => (prev ? { ...prev, [key]: value } : prev));
    }

    async function saveAndSend() {
        if (!fields || !car) return;
        setSending(true);
        setSendError(null);
        try {
            // Фото с новым фоном уже сохранены в карточке (см. persistImage) —
            // дожидаемся очереди сохранения, затем сохраняем поля и описание.
            // Расширение заберёт всё это через GET /api/cars/[id].
            await saveChain.current;
            const resp = await fetch(`/api/cars/${carId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...fields, description }),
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
    const allSelected = hasPhotos && selected.length === photoCount;
    const subtitle = car
        ? [[car.year, car.make, car.model, car.trim].filter(Boolean).join(" "), car.vin ? `#${car.vin.slice(-6)}` : null]
              .filter(Boolean)
              .join(" · ")
        : "";

    // Текущее фото из карточки; только что обработанное — сразу из памяти.
    function photoSrc(i: number): string {
        const url = car?.images[i] ?? "";
        const edit = photoEdits[i];
        return edit?.status === "done" && edit.dataUrl && url === edit.processedUrl ? edit.dataUrl : url;
    }

    function backgroundButton(i: number) {
        const e = photoEdits[i];
        const loading = e?.status === "loading";
        const failed = e?.status === "error";
        const madeHere = e?.status === "done" && !!e.processedUrl;
        const newBg = hasNewBackground(i);
        // Фон заменён в прошлый раз — кнопка показывает это, но не запускает ИИ снова.
        const alreadyDone = newBg && !madeHere;
        // Лимит исчерпан — кнопка видна, но выключена.
        const capped = !newBg && !loading && markedCount >= maxBackgrounds;
        const title = failed
            ? e?.error
            : alreadyDone
              ? t("alreadyReplaced")
              : newBg
                ? t("restoreOriginal")
                : capped
                  ? t("backgroundLimit", { max: maxBackgrounds })
                  : undefined;
        return (
            <button
                type="button"
                className={"fbm-bg" + (newBg && !loading ? " is-active" : "") + (failed ? " is-error" : "")}
                disabled={loading || capped || alreadyDone}
                title={title}
                onClick={(ev) => {
                    ev.stopPropagation();
                    toggleBackground(i);
                }}
            >
                {loading ? (
                    <>
                        <Loader2 size={12} className="spin" /> {t("replacing")}
                    </>
                ) : newBg ? (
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
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/*"
                                    multiple
                                    hidden
                                    onChange={(e) => {
                                        const files = Array.from(e.target.files ?? []);
                                        e.target.value = "";
                                        uploadPhotos(files);
                                    }}
                                />

                                {!hasPhotos && (
                                    <>
                                        <span className="fbm-sub">{t("noPhotos")}</span>
                                        <button type="button" className="fbm-upload-btn" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                                            {uploading ? <Loader2 size={15} className="spin" /> : <ImagePlus size={15} />}
                                            {uploading ? t("uploading") : t("uploadPhotos")}
                                        </button>
                                    </>
                                )}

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
                                                    <button
                                                        type="button"
                                                        className="fbm-del"
                                                        onClick={() => deletePhotos([i])}
                                                        disabled={anyProcessing}
                                                        aria-label={t("deletePhoto")}
                                                        title={anyProcessing ? t("deleteWhileProcessing") : t("deletePhoto")}
                                                    >
                                                        <Trash2 size={15} />
                                                    </button>
                                                </div>
                                            </div>

                                            <div className="fbm-thumbs" ref={thumbsRef}>
                                                {car.images.map((_, j) => {
                                                    const thumbOrder = selected.indexOf(j);
                                                    const thumbOn = thumbOrder >= 0;
                                                    const processed = hasNewBackground(j);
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
                                                            <button
                                                                type="button"
                                                                className="fbm-thumb-del"
                                                                onClick={() => deletePhotos([j])}
                                                                disabled={anyProcessing}
                                                                aria-label={t("deletePhoto")}
                                                                title={anyProcessing ? t("deleteWhileProcessing") : t("deletePhoto")}
                                                            >
                                                                <X size={12} />
                                                            </button>
                                                        </div>
                                                    );
                                                })}
                                                <button
                                                    type="button"
                                                    className="fbm-thumb-add"
                                                    onClick={() => fileInputRef.current?.click()}
                                                    disabled={uploading}
                                                    title={t("uploadPhotos")}
                                                >
                                                    {uploading ? <Loader2 size={18} className="spin" /> : <ImagePlus size={18} />}
                                                    <span>{uploading ? t("uploading") : t("uploadPhotos")}</span>
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {hasPhotos && (
                                    <div className="fbm-bulk">
                                        <button
                                            type="button"
                                            className="fbm-bulk-all"
                                            onClick={() => (allSelected ? setSelected([]) : selectAll())}
                                        >
                                            {allSelected ? <X size={14} /> : <Check size={14} />}
                                            {allSelected ? t("deselectAll") : t("selectAll")}
                                        </button>
                                        {selected.length > 0 && (
                                            <button
                                                type="button"
                                                className="fbm-bulk-del"
                                                onClick={() => deletePhotos(selected)}
                                                disabled={anyProcessing}
                                                title={anyProcessing ? t("deleteWhileProcessing") : undefined}
                                            >
                                                <Trash2 size={14} /> {t("deleteSelected", { count: selected.length })}
                                            </button>
                                        )}
                                    </div>
                                )}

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
                                        <button type="button" className="fbm-gen" onClick={generateDescription}>
                                            <RotateCw size={13} /> {t("regenerate")}
                                        </button>
                                    </div>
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
                            {photoSaveError && <span className="fbm-warn">{photoSaveError}</span>}
                            {uploadError && <span className="fbm-warn">{uploadError}</span>}
                            <div className="fbm-spacer" />
                            <button type="button" className="fbm-cancel" onClick={onClose}>
                                {tCommon("cancel")}
                            </button>
                            {noPhotosSelected && <span className="fbm-warn">{t("selectPhotoWarning")}</span>}
                            <button type="button" className="fbm-send" onClick={saveAndSend} disabled={sending || uploading || noPhotosSelected}>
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
