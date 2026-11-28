import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getFbUser } from "@/lib/facebook/auth";
import { getOrCreateAccount, toAccountDto, toJobDto } from "@/lib/facebook/account";
import { listCars } from "@/lib/facebook/cars";
import { listGroups } from "@/lib/facebook/groups";
import FbWorkspace from "@/components/facebook/FbWorkspace";

// The whole Facebook module on one page: cars, groups, the bot's live browser
// and activity. Tabs: ?tab=cars|groups; drawers: ?car=<id>, ?settings=1.
export default async function FacebookPage({ searchParams }: { searchParams: Promise<{ car?: string; settings?: string; tab?: string }> }) {
    const user = await getFbUser();
    if (!user) notFound();
    const [account, cars, groups, active, recent, sp] = await Promise.all([
        getOrCreateAccount(user.id),
        listCars(user.id),
        listGroups(user.id),
        prisma.fbJob.findMany({ where: { userId: user.id, status: { in: ["queued", "running"] } }, orderBy: { createdAt: "asc" }, take: 20 }),
        prisma.fbJob.findMany({ where: { userId: user.id, status: { notIn: ["queued", "running"] } }, orderBy: { finishedAt: "desc" }, take: 12 }),
        searchParams,
    ]);
    return (
        <FbWorkspace
            initialAccount={toAccountDto(account)}
            initialCars={cars}
            initialGroups={groups}
            initialJobs={[...active, ...recent].map(toJobDto)}
            defaults={{ zip: account.defaultZip ?? "", city: account.defaultCity ?? "", condition: account.defaultCondition ?? "" }}
            openCarId={typeof sp.car === "string" && /^[\w-]{5,40}$/.test(sp.car) ? sp.car : null}
            openSettings={sp.settings === "1"}
            initialTab={sp.tab === "groups" ? "groups" : "cars"}
        />
    );
}
