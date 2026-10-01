import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ARCHIVE_STATUS, CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import AnalysisPage from "@/components/AnalysisPage";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isAdminEmail } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

export default async function Analysis({
                                           searchParams,
                                       }: {
    searchParams: Promise<{ ids?: string }>;
}) {
    const user = await getCurrentUser();
    if (!user) redirect("/login");

    const { ids } = await searchParams;
    const initialSelectedIds = (ids ?? "").split(",").filter(Boolean);

    const cars = await prisma.car.findMany({ where: { userId: user.id, status: { not: ARCHIVE_STATUS } }, orderBy: { createdAt: "desc" }, select: CAR_LIST_SELECT });
    const parsed = cars.map(parseCarListItem);
    const t = await getTranslations("analysis");
    const analysisSettings = await prisma.analysisSettings.upsert({
        where: { id: 1 },
        update: {},
        create: { id: 1 },
    });

    return (
        <main className="page" style={{ maxWidth: 1500 }}>
            <div className="page-header">
                <div>
                    <div className="page-title">{t("pageTitle")}</div>
                    <div className="page-subtitle">{t("pageSubtitle")}</div>
                </div>
            </div>
            <AnalysisPage
                cars={parsed}
                initialSelectedIds={initialSelectedIds}
                initialBidMarkupOverMmr={analysisSettings.bidMarkupOverMmr}
                initialTargetMarkupOverCost={analysisSettings.targetMarkupOverCost}
                isAdmin={isAdminEmail(user.email)}
            />
        </main>
    );
}
