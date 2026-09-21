import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AlertTriangle, Download } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/current-user";
import ExtensionStatus from "@/components/ExtensionStatus";
import GuideImage from "@/components/GuideImage";
import { Link } from "@/i18n/navigation";

export const dynamic = "force-dynamic";

type Step = { title: string; items: string[] };
type Faq = { q: string; a: string };
type SideloadStep = { title: string; text: string };

// Архив расширения для установки из папки (public/downloads/), пока нет публикации в магазине.
const EXTENSION_ZIP = "/downloads/auction-flip-extension.zip";
// Скриншоты инструкции: public/extension-guide/01-download.png … 06-connected.png
// null — у шага картинки нет (шаг 2, распаковка).
const GUIDE_SHOTS = ["01-download.png", null, "02-extensions-page.png", "03-developer-mode.png", "04-load-unpacked.png", "05-pin.png", "06-connected.png"];

// В текстах **так** выделяются названия кнопок и пунктов меню.
function Rich({ text }: { text: string }) {
    return (
        <>
            {text.split("**").map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <span key={i}>{part}</span>))}
        </>
    );
}

const H2 = { fontSize: 18, margin: "32px 0 12px" } as const;

export default async function ExtensionPage() {
    const user = await getCurrentUser();
    if (!user) redirect("/login");

    const t = await getTranslations("extension");
    const what = t.raw("what") as string[];
    const steps = t.raw("steps") as Step[];
    const manual = t.raw("manual") as string[];
    const privacy = t.raw("privacy") as string[];
    const faq = t.raw("faq") as Faq[];
    const sideloadSteps = t.raw("sideload.steps") as SideloadStep[];
    const sideloadTrouble = t.raw("sideload.trouble") as string[];
    // Ссылка на страницу расширения в Chrome Web Store — переменная окружения
    // EXTENSION_STORE_URL. Пока её нет, показываем подсказку вместо кнопки.
    const storeUrl = process.env.EXTENSION_STORE_URL;

    return (
        <main className="page" style={{ maxWidth: 820 }}>
            <h1 className="page-title">{t("pageTitle")}</h1>
            <p className="page-subtitle">{t("pageSubtitle")}</p>

            <div
                role="alert"
                style={{
                    display: "flex",
                    gap: 14,
                    alignItems: "flex-start",
                    margin: "20px 0",
                    padding: "18px 20px",
                    borderRadius: 12,
                    background: "var(--danger-bg)",
                    color: "var(--danger-text)",
                    border: "1px solid var(--danger-text)",
                }}
            >
                <AlertTriangle size={26} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                    <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>{t("warningTitle")}</div>
                    <div style={{ fontSize: 14.5, lineHeight: 1.5 }}>{t("warningText")}</div>
                </div>
            </div>

            <ExtensionStatus email={user.email} />

            <div className="card" style={{ padding: 20, marginTop: 16, display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
                {storeUrl ? (
                    <a href={storeUrl} target="_blank" rel="noreferrer" className="btn btn-primary" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <Download size={16} /> {t("storeBtn")}
                    </a>
                ) : (
                    <>
                        <a href={EXTENSION_ZIP} download className="btn btn-primary" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                            <Download size={16} /> {t("sideload.downloadBtn")}
                        </a>
                        <div style={{ fontSize: 14, flex: "1 1 260px" }}>{t("storeMissing")}</div>
                    </>
                )}
            </div>

            {!storeUrl && (
                <>
                    <h2 style={H2}>{t("sideload.title")}</h2>
                    <p style={{ fontSize: 14.5, lineHeight: 1.6, margin: "0 0 12px" }}>{t("sideload.intro")}</p>
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        {sideloadSteps.map((s, i) => (
                            <section key={i} className="card" style={{ padding: 20, display: "flex", gap: 16 }}>
                                <div
                                    aria-hidden="true"
                                    style={{
                                        width: 34,
                                        height: 34,
                                        borderRadius: "50%",
                                        background: "var(--primary)",
                                        color: "#fff",
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        fontWeight: 700,
                                        flexShrink: 0,
                                    }}
                                >
                                    {i + 1}
                                </div>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <h3 style={{ fontSize: 16, margin: "4px 0 8px" }}>{s.title}</h3>
                                    <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6 }}><Rich text={s.text} /></p>
                                    {i === 0 && (
                                        <p style={{ margin: "8px 0 0", fontSize: 13, color: "var(--text-muted)" }}>{t("sideload.fileNote")}</p>
                                    )}
                                    {GUIDE_SHOTS[i] && <GuideImage file={GUIDE_SHOTS[i]} alt={s.title} hint={t("sideload.screenshot")} />}
                                </div>
                            </section>
                        ))}
                    </div>

                    <h3 style={{ fontSize: 16, margin: "24px 0 8px" }}>{t("sideload.updateTitle")}</h3>
                    <p style={{ fontSize: 14.5, lineHeight: 1.6, margin: 0 }}><Rich text={t("sideload.updateText")} /></p>

                    <h3 style={{ fontSize: 16, margin: "24px 0 8px" }}>{t("sideload.troubleTitle")}</h3>
                    <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14.5, lineHeight: 1.6 }}>
                        {sideloadTrouble.map((x, i) => (
                            <li key={i} style={{ marginBottom: 6 }}><Rich text={x} /></li>
                        ))}
                    </ul>
                </>
            )}

            <h2 style={H2}>{t("whatTitle")}</h2>
            <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14.5, lineHeight: 1.6 }}>
                {what.map((w, i) => (
                    <li key={i} style={{ marginBottom: 6 }}><Rich text={w} /></li>
                ))}
            </ul>

            <h2 style={H2}>{t("stepsTitle")}</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {steps.map((s, i) => (
                    <section key={i} className="card" style={{ padding: 20, display: "flex", gap: 16 }}>
                        <div
                            aria-hidden="true"
                            style={{
                                width: 34,
                                height: 34,
                                borderRadius: "50%",
                                background: "var(--primary)",
                                color: "#fff",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontWeight: 700,
                                flexShrink: 0,
                            }}
                        >
                            {i + 1}
                        </div>
                        <div style={{ minWidth: 0 }}>
                            <h3 style={{ fontSize: 16, margin: "4px 0 8px" }}>{s.title}</h3>
                            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14.5, lineHeight: 1.6 }}>
                                {s.items.map((it, k) => (
                                    <li key={k} style={{ marginBottom: 4 }}><Rich text={it} /></li>
                                ))}
                            </ul>
                        </div>
                    </section>
                ))}
            </div>

            <h2 style={H2}>{t("privacyTitle")}</h2>
            <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14.5, lineHeight: 1.6 }}>
                {privacy.map((p, i) => (
                    <li key={i} style={{ marginBottom: 6 }}><Rich text={p} /></li>
                ))}
            </ul>
            <p style={{ fontSize: 14.5, marginTop: 10 }}>
                <Link href="/privacy" className="link">{t("privacyLink")}</Link>
            </p>

            <h2 style={H2}>{t("faqTitle")}</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {faq.map((f, i) => (
                    <details key={i} className="card" style={{ padding: "12px 16px" }}>
                        <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 14.5 }}>{f.q}</summary>
                        <div style={{ fontSize: 14.5, lineHeight: 1.6, marginTop: 8, color: "var(--text-muted)" }}><Rich text={f.a} /></div>
                    </details>
                ))}
                <details className="card" style={{ padding: "12px 16px" }}>
                    <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 14.5 }}>{t("manualTitle")}</summary>
                    <ol style={{ fontSize: 14.5, lineHeight: 1.6, margin: "8px 0 0", paddingLeft: 20, color: "var(--text-muted)" }}>
                        {manual.map((m, i) => (
                            <li key={i} style={{ marginBottom: 4 }}><Rich text={m} /></li>
                        ))}
                    </ol>
                </details>
            </div>
        </main>
    );
}
