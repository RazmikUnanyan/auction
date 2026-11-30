import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ALLOWED_DOMAINS } from "@/lib/config";
import BrowserAgent from "@/components/BrowserAgent";

export const dynamic = "force-dynamic";

// Cloud browser with an AI agent: every signed-in user gets their own window
// (own Browserbase context with their cookies and logins).
export default async function BrowserPage() {
    const user = await getCurrentUser();
    if (!user) redirect("/login");
    const t = await getTranslations("browserAgent");
    return (
        <main className="page" style={{ maxWidth: 1400 }}>
            <div className="page-header">
                <div>
                    <div className="page-title">{t("pageTitle")}</div>
                    <div className="page-subtitle">{t("pageSubtitle", { domains: ALLOWED_DOMAINS.join(", ") })}</div>
                </div>
            </div>
            <BrowserAgent />
        </main>
    );
}
