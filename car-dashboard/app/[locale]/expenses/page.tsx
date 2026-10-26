import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import ExpensesPage from "@/components/ExpensesPage";
import { getCurrentUser } from "@/lib/auth/current-user";

export const dynamic = "force-dynamic";

export default async function Expenses() {
    const user = await getCurrentUser();
    if (!user) redirect("/login");

    const t = await getTranslations("expenses");
    // Опубликованные (listed), но ещё не проданные машины тоже показываются
    // здесь — их можно отфильтровать отдельно от проданных на клиенте
    // (components/ExpensesPage.tsx). Сортировка по soldAt приемлема: у
    // listed-машин soldAt всегда null, ExpensesPage всё равно перегруппирует
    // список по месяцам сам. Машины в статусе testing (выложены на пробу)
    // сюда намеренно не попадают — это не расходы.
    const cars = await prisma.car.findMany({
        where: { userId: user.id, status: { in: ["sold", "listed"] } },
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
            <ExpensesPage cars={parsed} userSince={user.createdAt.toISOString()} />
        </main>
    );
}
