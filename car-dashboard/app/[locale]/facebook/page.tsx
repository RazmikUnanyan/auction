import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getFbUser } from "@/lib/facebook/auth";
import { getOrCreateAccount, toAccountDto, toJobDto } from "@/lib/facebook/account";
import { listGroups } from "@/lib/facebook/groups";
import { isAdminEmail } from "@/lib/auth/admin";
import { loadCarTableData } from "@/lib/car-table-data";
import CarTable from "@/components/CarTable";
import FbWorkspace from "@/components/facebook/FbWorkspace";

// Everything Facebook on one page: the dashboard's cars with "Publish to
// Facebook" (button + modal, as on My Cars before), sync and demand; then
// group posting and the bot. ?settings=1 opens the settings drawer.
export default async function FacebookPage({ searchParams }: { searchParams: Promise<{ settings?: string }> }) {
    const user = await getFbUser();
    if (!user) notFound();
    const [account, groups, active, recent, data, sp] = await Promise.all([
        getOrCreateAccount(user.id),
        listGroups(user.id),
        prisma.fbJob.findMany({ where: { userId: user.id, status: { in: ["queued", "running"] } }, orderBy: { createdAt: "asc" }, take: 20 }),
        prisma.fbJob.findMany({ where: { userId: user.id, status: { notIn: ["queued", "running"] } }, orderBy: { finishedAt: "desc" }, take: 12 }),
        loadCarTableData(user.id, { facebook: true }),
        searchParams,
    ]);
    return (
        <FbWorkspace
            initialAccount={toAccountDto(account)}
            initialGroups={groups}
            initialJobs={[...active, ...recent].map(toJobDto)}
            carCount={data.cars.length}
            cars={<CarTable {...data} isAdmin={isAdminEmail(user.email)} fbFeatures facebook />}
            openSettings={sp.settings === "1"}
        />
    );
}
