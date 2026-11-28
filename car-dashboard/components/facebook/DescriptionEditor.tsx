"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { RotateCcw, Sparkles, Undo2 } from "lucide-react";
import { FB_DESCRIPTION_MAX_CHARS, FB_DESCRIPTION_TARGET } from "@/lib/facebook/constants";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import { useFbToast } from "@/components/facebook/FbToast";

// Listing description: "Generate" streams AI text into the editor (cached by
// car data on the server: unchanged car -> no AI call), "Regenerate" forces a
// new call, "Undo" steps back through previous versions. The user's final text
// is saved on blur and after each generation.

type Props = {
    carId: string;
    initial: string;
    hasAiText: boolean;
    onSaved?: (description: string) => void;
};

export default function DescriptionEditor({ carId, initial, hasAiText, onSaved }: Props) {
    const t = useTranslations("facebook.description");
    const toast = useFbToast();
    const [text, setText] = useState(initial);
    const [history, setHistory] = useState<string[]>([]);
    const [streaming, setStreaming] = useState(false);
    const [generatedOnce, setGeneratedOnce] = useState(hasAiText);
    const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
    const savedRef = useRef(initial);
    const abortRef = useRef<AbortController | null>(null);

    async function save(value: string) {
        if (value === savedRef.current) return;
        setSaveState("saving");
        try {
            await fbApi(`/cars/${carId}`, { method: "PATCH", body: { description: value } });
            savedRef.current = value;
            setSaveState("saved");
            onSaved?.(value);
        } catch (e) {
            setSaveState("idle");
            toast.show(e instanceof FbApiError ? e.message : t("saveFailed"), "error");
        }
    }

    async function generate(regenerate: boolean) {
        if (streaming) return;
        const before = text;
        const controller = new AbortController();
        abortRef.current = controller;
        setStreaming(true);
        try {
            // Unsaved edits first, so the server sees what the user sees.
            await save(text);
            const resp = await fetch(`/api/facebook/cars/${carId}/description`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ regenerate }),
                signal: controller.signal,
            });
            if (!resp.ok || !resp.body) {
                const data = (await resp.json().catch(() => ({}))) as { error?: string };
                toast.show(data.error ?? t("failed"), "error");
                return;
            }
            if (before.trim()) setHistory((h) => [...h.slice(-9), before]);
            const cached = resp.headers.get("X-Fb-Cached") === "1";
            const reader = resp.body.getReader();
            const decoder = new TextDecoder();
            let acc = "";
            setText("");
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                acc += decoder.decode(value, { stream: true });
                setText(acc);
            }
            acc = acc.trim();
            setText(acc);
            setGeneratedOnce(true);
            if (cached) toast.show(t("cachedNotice"), "info");
            if (acc) await save(acc);
        } catch (e) {
            if (!(e instanceof DOMException && e.name === "AbortError")) toast.show(t("failed"), "error");
            setText(before);
        } finally {
            setStreaming(false);
            abortRef.current = null;
        }
    }

    function undo() {
        const prev = history[history.length - 1];
        if (prev === undefined) return;
        setHistory((h) => h.slice(0, -1));
        setText(prev);
        void save(prev);
    }

    const len = text.length;
    const lenClass = len === 0 ? "" : len < FB_DESCRIPTION_TARGET.min || len > FB_DESCRIPTION_TARGET.max ? " is-off" : " is-ok";

    return (
        <section className="fbx-desc">
            <div className="fbx-desc-head">
                <span className="field-label">{t("title")}</span>
                <div className="fbx-desc-actions">
                    {history.length > 0 && !streaming && (
                        <button type="button" className="btn btn-sm btn-ghost" onClick={undo}>
                            <Undo2 size={14} /> {t("undo")}
                        </button>
                    )}
                    {streaming ? (
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => abortRef.current?.abort()}>
                            {t("stop")}
                        </button>
                    ) : generatedOnce ? (
                        <>
                            <button type="button" className="btn btn-sm btn-outline" onClick={() => generate(false)} title={t("generateCachedHint")}>
                                <Sparkles size={14} /> {t("generate")}
                            </button>
                            <button type="button" className="btn btn-sm btn-outline" onClick={() => generate(true)}>
                                <RotateCcw size={14} /> {t("regenerate")}
                            </button>
                        </>
                    ) : (
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => generate(false)}>
                            <Sparkles size={14} /> {t("generate")}
                        </button>
                    )}
                </div>
            </div>
            <textarea
                className={"input fbx-desc-text" + (streaming ? " is-streaming" : "")}
                value={text}
                onChange={(e) => {
                    setText(e.target.value);
                    setSaveState("idle");
                }}
                onBlur={() => void save(text)}
                readOnly={streaming}
                rows={10}
                maxLength={FB_DESCRIPTION_MAX_CHARS}
                placeholder={t("placeholder")}
                aria-busy={streaming}
            />
            <div className="fbx-desc-foot">
                <span className={"fbx-counter" + lenClass}>
                    {t("counter", { count: len, min: FB_DESCRIPTION_TARGET.min, max: FB_DESCRIPTION_TARGET.max })}
                </span>
                <span className="fbx-muted">{streaming ? t("writing") : saveState === "saving" ? t("saving") : saveState === "saved" ? t("saved") : ""}</span>
            </div>
        </section>
    );
}
