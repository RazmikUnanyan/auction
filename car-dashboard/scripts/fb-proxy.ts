// Assigns a Facebook account its own exit IP (a static residential proxy).
//
//   npm run fb:proxy -- --user <userId|email> --server <host:port> \
//       --username <u> --password <p> --label "Houston, TX · 203.0.113.7"
//   npm run fb:proxy -- --user <userId|email>        # show what is assigned
//
// The proxy is stored AES-GCM encrypted with FB_SESSION_KEY; nothing secret is
// printed. Needs PRISMA_DATABASE_URL and FB_SESSION_KEY (.env.local).
import { parseArgs } from "node:util";
import { prisma } from "@/lib/prisma";
import { getAccountProxy, setAccountProxy } from "@/lib/facebook/proxy";

async function main() {
    const { values } = parseArgs({
        options: {
            user: { type: "string" },
            server: { type: "string" },
            username: { type: "string" },
            password: { type: "string" },
            label: { type: "string" },
        },
    });
    if (!values.user) throw new Error("--user <userId|email> is required");

    const user = await prisma.user.findFirst({ where: { OR: [{ id: values.user }, { email: values.user }] }, select: { id: true } });
    if (!user) throw new Error("No such user");
    const account = await prisma.fbAccount.findUnique({ where: { userId: user.id }, select: { proxyLabel: true, proxyEnc: true, browserProfile: true } });
    if (!account) throw new Error("This user has no Facebook account yet (open the Facebook page in the app once)");

    if (!values.password) {
        if (!account.proxyEnc) {
            console.log("No proxy assigned.");
        } else {
            const p = await getAccountProxy(user.id); // also proves FB_SESSION_KEY decrypts it
            console.log(`Proxy assigned: ${account.proxyLabel ?? "(no label)"}${p?.username ? " · with credentials" : ""}`);
        }
        console.log(`Browser profile: ${account.browserProfile ? JSON.stringify(account.browserProfile) : "not fixed yet (set on the first session)"}`);
        return;
    }

    if (!values.server || !/^(https?:\/\/)?[^\s:/]+:\d{2,5}$/.test(values.server)) throw new Error("--server <host:port> is required");
    await setAccountProxy(user.id, { server: values.server, username: values.username, password: values.password }, values.label ?? null);
    console.log(`Proxy saved: ${values.label ?? "(no label)"}. The next cloud browser session of this account uses it.`);
}

main()
    .catch((e) => {
        console.error(e instanceof Error ? e.message : String(e));
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
