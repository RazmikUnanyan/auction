import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getFbUser } from "@/lib/facebook/auth";
import { getFbLocale } from "@/lib/facebook/locale";
import { getModuleStatus } from "@/lib/facebook/overview";
import FbNav from "@/components/facebook/FbNav";
import { FbToastProvider } from "@/components/facebook/FbToast";

export const dynamic = "force-dynamic";

// Only users with the FB role see the module (see lib/facebook/auth.ts);
// everyone else gets a 404, like any unknown page. Guests are sent to /login
// by proxy.ts before this runs.
export default async function FacebookLayout({ children }: { children: ReactNode }) {
    const user = await getFbUser();
    if (!user) notFound();
    const t = await getTranslations({ locale: await getFbLocale(), namespace: "facebook" });
    const { status, alert } = await getModuleStatus(user.id);

    return (
        <FbToastProvider>
            <main className="page fbm">
                <div className="page-header fbm-header">
                    <div>
                        <h1 className="page-title">{t("title")}</h1>
                        <p className="page-subtitle">{t("subtitle")}</p>
                    </div>
                    <span className="fbm-muted fbm-small">{user.email}</span>
                </div>
                <FbNav status={status} alert={alert} />
                {children}
            </main>
        </FbToastProvider>
    );
}
