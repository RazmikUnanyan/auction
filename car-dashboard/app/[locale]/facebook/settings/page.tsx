import { notFound } from "next/navigation";
import { getFbUser } from "@/lib/facebook/auth";
import { activeJob, getOrCreateAccount, toAccountDto, toJobDto } from "@/lib/facebook/account";
import FbSettings from "@/components/facebook/FbSettings";

export default async function FacebookSettingsPage() {
    const user = await getFbUser();
    if (!user) notFound();
    const [account, job] = await Promise.all([getOrCreateAccount(user.id), activeJob(user.id, "connect_account")]);
    return <FbSettings initialAccount={toAccountDto(account)} initialJob={job ? toJobDto(job) : null} />;
}
