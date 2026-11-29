import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getFbUser } from "@/lib/facebook/auth";
import { getOrCreateAccount, toAccountDto, toJobDto } from "@/lib/facebook/account";
import { listGroups } from "@/lib/facebook/groups";
import { isAdminEmail } from "@/lib/auth/admin";
import { loadCarTableData } from "@/lib/car-table-data";
import FbCarsTable from "@/components/facebook/FbCarsTable";
import FbWorkspace from "@/components/facebook/FbWorkspace";

// Everything Facebook on one page. Tabs: ?tab=cars|groups. Cars are the cars
// of My Cars with the Facebook columns and "Publish to Facebook" (button +
// modal); groups and the bot as before. ?settings=1 opens the settings drawer.
export default async function FacebookPage({ searchParams }: { searchParams: Promise<{ settings?: string; tab?: string }> }) {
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
            cars={<FbCarsTable cars={data.cars} fbPrices={data.fbPrices} inquiryCounts={data.inquiryCounts} heat={data.heat} isAdmin={isAdminEmail(user.email)} />}
            openSettings={sp.settings === "1"}
            initialTab={sp.tab === "groups" ? "groups" : "cars"}
        />
    );
}
