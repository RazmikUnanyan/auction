import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { parseCar } from "@/lib/car";
import AnalysisPage from "@/components/AnalysisPage";

export const dynamic = "force-dynamic";

export default async function Analysis({
                                           searchParams,
                                       }: {
    searchParams: Promise<{ ids?: string }>;
}) {
    const { ids } = await searchParams;
    const initialSelectedIds = (ids ?? "").split(",").filter(Boolean);

    const cars = await prisma.car.findMany({ orderBy: { createdAt: "desc" } });
    const parsed = cars.map(parseCar);
    const t = await getTranslations("analysis");

    return (
        <main className="page" style={{ maxWidth: 1500 }}>
            <div className="page-header">
                <div>
                    <div className="page-title">{t("pageTitle")}</div>
                    <div className="page-subtitle">{t("pageSubtitle")}</div>
                </div>
            </div>
            <AnalysisPage cars={parsed} initialSelectedIds={initialSelectedIds} />
        </main>
    );
}
