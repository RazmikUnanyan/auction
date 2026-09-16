import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import AnalysisPage from "@/components/AnalysisPage";

export const dynamic = "force-dynamic";

export default async function Analysis({
                                           searchParams,
                                       }: {
    searchParams: Promise<{ ids?: string }>;
}) {
    const { ids } = await searchParams;
    const initialSelectedIds = (ids ?? "").split(",").filter(Boolean);

    const cars = await prisma.car.findMany({ orderBy: { createdAt: "desc" }, select: CAR_LIST_SELECT });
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
            />
        </main>
    );
}
