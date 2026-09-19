import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import ApiKeySettings from "@/components/ApiKeySettings";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
    const user = await getCurrentUser();
    if (!user) redirect("/login");

    const t = await getTranslations("settings");

    return (
        <main className="page" style={{ maxWidth: 640 }}>
            <h1 className="page-title" style={{ marginBottom: 20 }}>{t("pageTitle")}</h1>
            <ApiKeySettings hasKey={Boolean(user.apiKeyHash)} />
        </main>
    );
}
