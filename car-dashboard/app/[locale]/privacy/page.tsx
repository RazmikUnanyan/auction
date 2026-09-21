import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

// Публичная страница (доступна без входа — см. PUBLIC_PATHS в proxy.ts): адрес
// нужен как ссылка на политику конфиденциальности для Chrome Web Store.
export const dynamic = "force-dynamic";

type Section = { title: string; items: string[] };

// В текстах **так** выделяются ключевые слова.
function Rich({ text }: { text: string }) {
    return (
        <>
            {text.split("**").map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <span key={i}>{part}</span>))}
        </>
    );
}

export default async function PrivacyPage() {
    const t = await getTranslations("privacy");
    const tAuth = await getTranslations("auth");
    const sections = t.raw("sections") as Section[];
    // Контактный адрес — переменная окружения PRIVACY_CONTACT_EMAIL (в коде его нет:
    // страница публичная, личную почту в исходники не пишем).
    const contact = process.env.PRIVACY_CONTACT_EMAIL;

    return (
        <main className="page" style={{ maxWidth: 780, margin: "0 auto" }}>
            <nav style={{ display: "flex", gap: 12, justifyContent: "flex-end", fontSize: 13, marginBottom: 8 }} aria-label="Language">
                <Link href="/privacy" locale="en" className="link">English</Link>
                <Link href="/privacy" locale="es" className="link">Español</Link>
                <Link href="/privacy" locale="ru" className="link">Русский</Link>
            </nav>

            <h1 className="page-title">{t("title")}</h1>
            <p className="page-subtitle">{t("updated")}</p>
            <p style={{ fontSize: 15, lineHeight: 1.65, marginTop: 16 }}>{t("intro")}</p>

            {sections.map((s, i) => (
                <section key={i}>
                    <h2 style={{ fontSize: 18, margin: "28px 0 10px" }}>{i + 1}. {s.title}</h2>
                    <ul style={{ margin: 0, paddingLeft: 20, fontSize: 15, lineHeight: 1.65 }}>
                        {s.items.map((it, k) => (
                            <li key={k} style={{ marginBottom: 6 }}><Rich text={it} /></li>
                        ))}
                    </ul>
                </section>
            ))}

            <section>
                <h2 style={{ fontSize: 18, margin: "28px 0 10px" }}>{sections.length + 1}. {t("contactTitle")}</h2>
                <p style={{ fontSize: 15, lineHeight: 1.65, margin: 0 }}>
                    {contact ? (
                        <>
                            {t("contactText")} <a className="link" href={`mailto:${contact}`}>{contact}</a>
                        </>
                    ) : (
                        t("contactMissing")
                    )}
                </p>
            </section>

            <p style={{ fontSize: 14, marginTop: 32 }}>
                <Link href="/terms" className="link">{tAuth("termsLink")}</Link>
            </p>
        </main>
    );
}
