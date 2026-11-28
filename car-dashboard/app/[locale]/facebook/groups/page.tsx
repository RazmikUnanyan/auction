import { notFound } from "next/navigation";
import { getFbUser } from "@/lib/facebook/auth";
import { activeJob, getOrCreateAccount, toJobDto } from "@/lib/facebook/account";
import { listGroups } from "@/lib/facebook/groups";
import GroupsManager from "@/components/facebook/GroupsManager";

export default async function FacebookGroupsPage() {
    const user = await getFbUser();
    if (!user) notFound();
    const [groups, account, job] = await Promise.all([listGroups(user.id), getOrCreateAccount(user.id), activeJob(user.id, "sync_groups")]);
    return <GroupsManager initialGroups={groups} initialJob={job ? toJobDto(job) : null} connected={account.status === "connected"} paused={account.paused} />;
}
