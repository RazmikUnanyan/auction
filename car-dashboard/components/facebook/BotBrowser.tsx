"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Expand, Hand, MonitorOff, MousePointerClick, PauseCircle, PlayCircle, Shrink } from "lucide-react";

// The bot's cloud browser (Browserbase live view) inside the app. Read-only by
// default; "Take control" lets the user click and type in it (logging in,
// resolving a Facebook check). Full screen is the same iframe stretched over
// the page: moving it in the DOM would reload it and drop the session view.

export default function BotBrowser({
    liveViewUrl,
    controlByDefault = false,
    statusText,
    nextText,
    paused,
    onTogglePause,
    children,
}: {
    liveViewUrl: string | null;
    // true while it is the user's turn (Connect Facebook)
    controlByDefault?: boolean;
    statusText: string | null;
    nextText: string | null;
    // null: no Pause button (Facebook not connected)
    paused: boolean | null;
    onTogglePause: () => void;
    children?: React.ReactNode;
}) {
    const t = useTranslations("facebook.bot");
    const [full, setFull] = useState(false);
    const [control, setControl] = useState(controlByDefault);

    // A new session (or a new "whose turn" default) resets control; no session: back to the panel.
    const [seen, setSeen] = useState({ live: liveViewUrl !== null, controlByDefault });
    if (seen.live !== (liveViewUrl !== null) || seen.controlByDefault !== controlByDefault) {
        setSeen({ live: liveViewUrl !== null, controlByDefault });
        setControl(controlByDefault);
        if (!liveViewUrl) setFull(false);
    }

    useEffect(() => {
        if (!full) return;
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && !control && setFull(false);
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [full, control]);

    const active = liveViewUrl !== null;
    const dot = active ? (control ? "you" : "busy") : paused ? "paused" : "idle";
    const label = active ? (control ? t("yourTurn") : t("working")) : paused ? t("paused") : t("idle");

    const controlButton = active && (
        <button type="button" className={"btn btn-sm " + (control ? "btn-primary" : "btn-outline")} onClick={() => setControl((c) => !c)} aria-pressed={control}>
            <Hand size={14} /> {control ? t("releaseControl") : t("takeControl")}
        </button>
    );

    return (
        <section className="fbv-card fbv-botcard" aria-labelledby="fbx-bot-title">
            <div className="fbv-card-head">
                <div className="fbv-card-title">
                    <span className={`fbv-dot fbv-dot--${dot}`} aria-hidden />
                    <strong id="fbx-bot-title">{t("title")}</strong>
                    <span>{label}</span>
                </div>
                <div className="fbv-inline">
                    {active && (
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => setFull(true)} aria-label={t("expand")} title={t("expand")}>
                            <Expand size={14} /> <span className="fbv-only-compact">{t("viewLive")}</span>
                        </button>
                    )}
                    {paused !== null && !active && (
                        <button type="button" className="btn btn-sm btn-outline" onClick={onTogglePause}>
                            {paused ? <><PlayCircle size={14} /> {t("resume")}</> : <><PauseCircle size={14} /> {t("pause")}</>}
                        </button>
                    )}
                </div>
            </div>

            <div className={"fbx-bot-stage" + (full ? " is-full" : "")} role={full ? "dialog" : undefined} aria-modal={full || undefined} aria-label={full ? t("title") : undefined}>
                {full && (
                    <div className="fbv-card-head fbx-bot-stage-head">
                        <div className="fbv-card-title">
                            <span className={`fbv-dot fbv-dot--${dot}`} aria-hidden />
                            <strong>{t("title")}</strong>
                            <span>{statusText ?? label}</span>
                        </div>
                        <div className="fbv-inline">
                            {controlButton}
                            <button type="button" className="btn btn-sm btn-outline" onClick={() => setFull(false)}>
                                <Shrink size={14} /> {t("collapse")}
                            </button>
                        </div>
                    </div>
                )}
                <div className={"fbx-bot-screen" + (control ? " is-interactive is-focused" : "")} aria-label={t("screenLabel")}>
                    {liveViewUrl ? (
                        <iframe
                            src={liveViewUrl}
                            title={t("screenLabel")}
                            sandbox="allow-same-origin allow-scripts"
                            allow="clipboard-read; clipboard-write"
                            tabIndex={control ? 0 : -1}
                            style={{ pointerEvents: control ? "auto" : "none" }}
                        />
                    ) : (
                        <div className="fbx-bot-empty">
                            <MonitorOff size={26} />
                            <span>{t("idleHint")}</span>
                        </div>
                    )}
                    {active && !control && (
                        <button type="button" className="fbx-bot-overlay fbx-bot-overlay--btn" onClick={() => setControl(true)}>
                            <MousePointerClick size={16} /> {t("takeControl")}
                        </button>
                    )}
                </div>
                {full && control && <p className="fbx-bot-hint fbx-xs"><Hand size={13} /> {t("controlHint")}</p>}
            </div>

            {!full && active && <div className="fbv-inline">{controlButton}</div>}
            {!full && control && <p className="fbx-bot-hint fbx-xs"><Hand size={13} /> {t("controlHint")}</p>}
            {children}
            <dl className="fbv-kv">
                <div><dt>{t("now")}</dt><dd>{statusText ?? t("nothingRunning")}</dd></div>
                <div><dt>{t("next")}</dt><dd>{nextText ?? t("nothingNext")}</dd></div>
            </dl>
        </section>
    );
}
