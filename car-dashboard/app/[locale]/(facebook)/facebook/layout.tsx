import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getFbUser } from "@/lib/facebook/auth";
import { getModuleStatus } from "@/lib/facebook/overview";
import FbNav from "@/components/facebook/FbNav";
import { FbToastProvider } from "@/components/facebook/FbToast";
import "@/components/facebook/facebook.css";

export const dynamic = "force-dynamic";

// Isolated Facebook module. Only users with the FB role see it (see
// lib/facebook/auth.ts); others get a 404, like any unknown page.
export default async function FacebookLayout({ children }: { children: ReactNode }) {
    const user = await getFbUser();
    if (!user) notFound();
    const t = await getTranslations("facebook");
    const { status, alert } = await getModuleStatus(user.id);

    return (
        <FbToastProvider>
            <main className="page fbm">
                <div className="page-header fbm-header">
                    <div>
                        <h1 className="page-title">{t("title")}</h1>
                        <p className="page-subtitle">{t("subtitle")}</p>
                    </div>
                </div>
                <FbNav status={status} alert={alert} />
                {children}
            </main>
        </FbToastProvider>
    );
}
