import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";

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

// Частые вопросы по расширению и синхронизации с Facebook — один компактный
// список. Статус расширения и кнопки подключения — на главной
// (components/ExtensionStatusBar.tsx).
export default async function FaqPage() {
    const user = await getCurrentUser();
    if (!user) redirect("/login");

    const t = await getTranslations("extension");
    const faq = t.raw("faq") as Faq[];

    return (
        <main className="page" style={{ maxWidth: 760 }}>
            <h1 className="page-title">{t("faqPageTitle")}</h1>
            <p className="page-subtitle" style={{ marginBottom: 16 }}>{t("faqPageSubtitle")}</p>

            <div className="card faq-list">
                {faq.map((f, i) => (
                    <details key={i} className="faq-item">
                        <summary>{f.q}</summary>
                        <div className="faq-answer">
                            <Rich text={f.a} />
                        </div>
                    </details>
                ))}
            </div>
        </main>
    );
}
