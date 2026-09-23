import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import ExtensionStatus from "@/components/ExtensionStatus";

export const dynamic = "force-dynamic";

type Faq = { q: string; a: string };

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
    const faq = t.raw("faq") as Faq[];

    return (
        <main className="page" style={{ maxWidth: 820 }}>
            <h1 className="page-title">{t("pageTitle")}</h1>
            <p className="page-subtitle" style={{ marginBottom: 20 }}>{t("pageSubtitle")}</p>

            <ExtensionStatus email={user.email} />

            <h2 style={H2}>{t("faqTitle")}</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {faq.map((f, i) => (
                    <details key={i} className="card" style={{ padding: "12px 16px" }}>
                        <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 14.5 }}>{f.q}</summary>
                        <div style={{ fontSize: 14.5, lineHeight: 1.6, marginTop: 8, color: "var(--text-muted)" }}><Rich text={f.a} /></div>
                    </details>
                ))}
            </div>
        </main>
    );
}
