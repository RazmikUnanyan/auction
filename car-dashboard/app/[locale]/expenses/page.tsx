import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import ExpensesPage from "@/components/ExpensesPage";

export const dynamic = "force-dynamic";

export default async function Expenses() {
    const t = await getTranslations("expenses");
    const cars = await prisma.car.findMany({
        where: { status: "sold" },
        orderBy: { soldAt: "desc" },
        select: CAR_LIST_SELECT,
    });
    const parsed = cars.map(parseCarListItem);

    return (
        <main className="page" style={{ maxWidth: 1400 }}>
            <div className="page-header">
                <div>
                    <div className="page-title">{t("pageTitle")}</div>
                    <div className="page-subtitle">{t("pageSubtitle")}</div>
                </div>
            </div>
            <ExpensesPage cars={parsed} />
        </main>
    );
}
