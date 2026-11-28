"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { upload } from "@vercel/blob/client";
import { ImagePlus, Star, Trash2 } from "lucide-react";
import { compressPhoto } from "@/lib/facebook/client/compress";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { FB_MAX_PHOTOS, fbPhotoPathPrefix } from "@/lib/facebook/constants";
import type { FbPhotoDto } from "@/lib/facebook/cars";
import { useFbToast } from "@/components/facebook/FbToast";

// Photos of a car: drop / paste / pick -> compress in the browser -> upload
// straight to Vercel Blob with per-photo progress -> register. Drag to
// reorder (the first photo is the cover), delete. Max FB_MAX_PHOTOS.

type Pending = { key: string; name: string; progress: number; previewUrl: string; error?: string };

type Props = {
    carId: string;
    photos: FbPhotoDto[];
    onChange: (photos: FbPhotoDto[]) => void;
    // Listen to Ctrl+V on the whole page (the drawer / detail page owns the screen).
    capturePaste?: boolean;
};

export default function PhotoManager({ carId, photos, onChange, capturePaste = true }: Props) {
    const t = useTranslations("facebook.photos");
    const toast = useFbToast();
    const [pending, setPending] = useState<Pending[]>([]);
    const [dragOver, setDragOver] = useState(false);
    const [dragIndex, setDragIndex] = useState<number | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    // Latest photos for async callbacks (uploads finish one by one).
    const photosRef = useRef(photos);
    useEffect(() => {
        photosRef.current = photos;
    }, [photos]);

    const dropPending = useCallback((key: string) => {
        setPending((list) => {
            const item = list.find((p) => p.key === key);
            if (item) URL.revokeObjectURL(item.previewUrl);
            return list.filter((p) => p.key !== key);
        });
    }, []);

    const uploadOne = useCallback(
        async (file: File, key: string) => {
            const setP = (patch: Partial<Pending>) => setPending((list) => list.map((p) => (p.key === key ? { ...p, ...patch } : p)));
            try {
                let compressed: Awaited<ReturnType<typeof compressPhoto>>;
                try {
                    compressed = await compressPhoto(file);
                } catch {
                    setP({ error: t("unsupported") });
                    return;
                }
                const { blob, width, height } = compressed;
                const result = await upload(`${fbPhotoPathPrefix(carId)}${crypto.randomUUID()}.jpg`, blob, {
                    access: "public",
                    contentType: "image/jpeg",
                    handleUploadUrl: "/api/facebook/upload",
                    clientPayload: JSON.stringify({ carId }),
                    onUploadProgress: ({ percentage }) => setP({ progress: Math.min(99, Math.round(percentage)) }),
                });
                const { photo } = await fbApi<{ photo: FbPhotoDto }>(`/cars/${carId}/photos`, { body: { url: result.url, width, height } });
                photosRef.current = [...photosRef.current, photo];
                onChange(photosRef.current);
                dropPending(key);
            } catch (e) {
                setP({ error: e instanceof FbApiError ? e.message : t("uploadFailed") });
            }
        },
        [carId, dropPending, onChange, t]
    );

    const addFiles = useCallback(
        (files: File[]) => {
            const images = files.filter((f) => /^image\/(jpeg|png|webp|heic|heif)$/.test(f.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
            const room = FB_MAX_PHOTOS - photosRef.current.length - pending.filter((p) => !p.error).length;
            if (images.length === 0) return;
            if (room <= 0) {
                toast.show(t("limit", { max: FB_MAX_PHOTOS }), "error");
                return;
            }
            const accepted = images.slice(0, room);
            if (accepted.length < images.length) toast.show(t("limitPartial", { count: accepted.length, max: FB_MAX_PHOTOS }), "info");
            const items = accepted.map((f) => ({ file: f, key: crypto.randomUUID() }));
            setPending((list) => [...list, ...items.map(({ file, key }) => ({ key, name: file.name, progress: 0, previewUrl: URL.createObjectURL(file) }))]);
            // Two at a time keeps the order roughly as picked and the browser responsive.
            const queue = [...items];
            const worker = async () => {
                for (let next = queue.shift(); next; next = queue.shift()) await uploadOne(next.file, next.key);
            };
            void Promise.all([worker(), worker()]);
        },
        [pending, t, toast, uploadOne]
    );

    useEffect(() => {
        if (!capturePaste) return;
        const onPaste = (e: ClipboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
            const files = Array.from(e.clipboardData?.files ?? []);
            if (files.length) {
                e.preventDefault();
                addFiles(files);
            }
        };
        document.addEventListener("paste", onPaste);
        return () => document.removeEventListener("paste", onPaste);
    }, [addFiles, capturePaste]);

    async function persistOrder(next: FbPhotoDto[]) {
        const prev = photos;
        onChange(next.map((p, order) => ({ ...p, order })));
        try {
            await fbApi(`/cars/${carId}/photos`, { method: "PUT", body: { ids: next.map((p) => p.id) } });
        } catch (e) {
            onChange(prev);
            toast.show(e instanceof FbApiError ? e.message : t("reorderFailed"), "error");
        }
    }

    function move(from: number, to: number) {
        if (from === to) return;
        const next = [...photos];
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item);
        void persistOrder(next);
    }

    async function remove(photo: FbPhotoDto) {
        const prev = photos;
        onChange(photos.filter((p) => p.id !== photo.id).map((p, order) => ({ ...p, order })));
        try {
            await fbApi(`/cars/${carId}/photos/${photo.id}`, { method: "DELETE" });
        } catch (e) {
            onChange(prev);
            toast.show(e instanceof FbApiError ? e.message : t("deleteFailed"), "error");
        }
    }

    const total = photos.length + pending.filter((p) => !p.error).length;

    return (
        <div
            className={"fbm-photos" + (dragOver ? " is-dragover" : "")}
            onDragOver={(e) => {
                if (e.dataTransfer.types.includes("Files")) {
                    e.preventDefault();
                    setDragOver(true);
                }
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
                if (!e.dataTransfer.files.length) return;
                e.preventDefault();
                setDragOver(false);
                addFiles(Array.from(e.dataTransfer.files));
            }}
        >
            <div className="fbm-photos-head">
                <span className="field-label">{t("title", { count: photos.length, max: FB_MAX_PHOTOS })}</span>
                <span className="fbm-muted">{t("hint")}</span>
            </div>
            <div className="fbm-photo-grid">
                {total < FB_MAX_PHOTOS && (
                    <button type="button" className="fbm-photo-add" onClick={() => inputRef.current?.click()}>
                        <ImagePlus size={22} />
                        <span>{t("add")}</span>
                    </button>
                )}
                {photos.map((p, i) => (
                    <figure
                        key={p.id}
                        className={"fbm-photo" + (dragIndex === i ? " is-dragging" : "")}
                        draggable
                        onDragStart={(e) => {
                            setDragIndex(i);
                            e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDragIndex(null)}
                        onDragOver={(e) => {
                            if (dragIndex !== null) e.preventDefault();
                        }}
                        onDrop={(e) => {
                            if (dragIndex === null) return;
                            e.preventDefault();
                            e.stopPropagation();
                            move(dragIndex, i);
                            setDragIndex(null);
                        }}
                    >
                        {/* eslint-disable-next-line @next/next/no-img-element -- Blob URLs, already sized */}
                        <img src={p.url} alt={t("alt", { n: i + 1 })} loading="lazy" draggable={false} />
                        {i === 0 && <span className="fbm-photo-cover"><Star size={11} /> {t("cover")}</span>}
                        <div className="fbm-photo-tools">
                            {i > 0 && (
                                <button type="button" onClick={() => move(i, 0)} title={t("makeCover")} aria-label={t("makeCover")}>
                                    <Star size={14} />
                                </button>
                            )}
                            <button type="button" onClick={() => remove(p)} title={t("delete")} aria-label={t("delete")}>
                                <Trash2 size={14} />
                            </button>
                        </div>
                    </figure>
                ))}
                {pending.map((p) => (
                    <figure key={p.key} className={"fbm-photo is-pending" + (p.error ? " is-error" : "")} title={p.error ?? p.name}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
                        <img src={p.previewUrl} alt="" />
                        {p.error ? (
                            <div className="fbm-photo-error">
                                <span>{p.error}</span>
                                <button type="button" className="btn btn-sm btn-outline" onClick={() => dropPending(p.key)}>
                                    {t("dismiss")}
                                </button>
                            </div>
                        ) : (
                            <div className="fbm-progress" role="progressbar" aria-valuenow={p.progress} aria-valuemin={0} aria-valuemax={100}>
                                <div className="fbm-progress-bar" style={{ width: `${p.progress}%` }} />
                            </div>
                        )}
                    </figure>
                ))}
            </div>
            <input
                ref={inputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                    addFiles(Array.from(e.target.files ?? []));
                    e.target.value = "";
                }}
            />
        </div>
    );
}
