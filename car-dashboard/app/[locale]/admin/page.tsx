import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isAdminEmail } from "@/lib/auth/admin";
import { getAdminUserStats } from "@/lib/admin-stats";
import { getArchivedCars } from "@/lib/admin-archived-cars";
import { getAdminUsersList } from "@/lib/admin-users-list";
import AdminUsersPage from "@/components/AdminUsersPage";
import AdminArchivedCars from "@/components/AdminArchivedCars";
import AdminUsersTable from "@/components/AdminUsersTable";
import AdminFbProxies from "@/components/AdminFbProxies";
import { getAdminFbAccounts } from "@/lib/admin-fb-accounts";

export const dynamic = "force-dynamic";

export default async function Admin() {
    const user = await getCurrentUser();
    if (!isAdminEmail(user?.email)) {
        redirect("/");
    }

    const [stats, archivedCars, usersList, fbAccounts] = await Promise.all([
        getAdminUserStats(),
        getArchivedCars(),
        getAdminUsersList(),
        getAdminFbAccounts(),
    ]);
    const t = await getTranslations("admin");

    return (
        <main className="page" style={{ maxWidth: 1500 }}>
            <div className="page-header">
                <div>
                    <div className="page-title">{t("pageTitle")}</div>
                    <div className="page-subtitle">{t("pageSubtitle", { count: stats.totalUsers })}</div>
                </div>
            </div>
            <AdminUsersPage stats={stats} />
            <AdminUsersTable users={usersList} />
            <AdminFbProxies accounts={fbAccounts} />
            <AdminArchivedCars cars={archivedCars} />
        </main>
    );
}
