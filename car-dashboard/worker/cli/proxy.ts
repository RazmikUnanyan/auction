import { db } from "../db";
import { assignProxy, clearProxy } from "../proxyAdmin";

// Operator tool, same as the proxy section on /admin. Run where FB_SESSION_KEY
// and the database URL are set:
//
//   npm run fb:proxy -- list
//   npm run fb:proxy -- check <user email> http://user:pass@host:port
//   npm run fb:proxy -- set <user email> http://user:pass@host:port [--force]
//   npm run fb:proxy -- clear <user email> [--force]

async function userByEmail(email: string) {
    const user = await db.user.findFirst({ where: { email: { equals: email.trim(), mode: "insensitive" } }, select: { id: true, email: true } });
    if (!user) throw new Error(`No user with email ${email}`);
    return user;
}

async function main() {
    const [cmd, email, value, ...rest] = process.argv.slice(2);
    const force = [value, ...rest].includes("--force");

    if (cmd === "list") {
        const rows = await db.fbAccount.findMany({ select: { status: true, proxyLabel: true, proxyEnc: true, user: { select: { email: true } } }, orderBy: { createdAt: "asc" } });
        for (const r of rows) console.log(`${r.user.email}\t${r.status}\t${r.proxyEnc ? r.proxyLabel ?? "proxy set" : "NO PROXY"}`);
        return;
    }

    if ((cmd === "set" || cmd === "check") && email && value && value !== "--force") {
        const user = await userByEmail(email);
        const c = await assignProxy(user.id, value, { force, save: cmd === "set" });
        console.log(`${cmd === "set" ? "Saved" : "Checked"}: ${c.label} · ${c.org ?? "unknown network"} · timezone ${c.timezone ?? "?"}`);
        if (c.looksHosting) console.log("WARNING: this IP looks like a data centre / hosting network, not a home ISP.");
        return;
    }

    if (cmd === "clear" && email) {
        const user = await userByEmail(email);
        console.log((await clearProxy(user.id, force)) ? `OK: proxy removed for ${user.email}` : `${user.email} has no proxy.`);
        return;
    }

    console.log("Usage:\n  npm run fb:proxy -- list\n  npm run fb:proxy -- check <email> http://user:pass@host:port\n  npm run fb:proxy -- set <email> http://user:pass@host:port [--force]\n  npm run fb:proxy -- clear <email> [--force]");
    process.exitCode = 1;
}

main()
    .catch((e) => {
        console.error(e instanceof Error ? e.message : e);
        process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
