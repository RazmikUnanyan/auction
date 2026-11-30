import { request } from "playwright";
import { db } from "../db";
import { env } from "../env";
import { encryptJson, parseKey } from "../crypto";
import { parseProxyUrl, proxyHost, type ProxySettings } from "../proxy";
import { profileForProxy } from "../accountBrowser";
import type { Prisma } from "@prisma/client";

// Operator tool: gives a Facebook account its own exit IP (static residential
// proxy). Run where FB_SESSION_KEY and the database URL are set:
//
//   npm run fb:proxy -- list
//   npm run fb:proxy -- set <user email> http://user:pass@host:port [--force]
//   npm run fb:proxy -- clear <user email> [--force]
//
// `set` first checks the proxy works and where its IP is, then stores it
// encrypted. An account's IP should stay the same for its whole life: replacing
// or removing a working proxy needs --force.

type IpInfo = { ip?: string; city?: string; region?: string; country?: string; org?: string; timezone?: string };

async function checkProxy(proxy: ProxySettings): Promise<IpInfo> {
    const ctx = await request.newContext({ proxy, timeout: 20_000 });
    try {
        const res = await ctx.get("https://ipinfo.io/json");
        if (!res.ok()) throw new Error(`ipinfo.io answered ${res.status()}`);
        return (await res.json()) as IpInfo;
    } finally {
        await ctx.dispose();
    }
}

async function accountByEmail(email: string) {
    const user = await db.user.findFirst({ where: { email: { equals: email.trim(), mode: "insensitive" } }, select: { id: true, email: true } });
    if (!user) throw new Error(`No user with email ${email}`);
    const account = await db.fbAccount.findUnique({ where: { userId: user.id }, select: { userId: true, proxyEnc: true, proxyLabel: true, status: true, browserProfile: true, lastVerifiedAt: true } });
    return { user, account };
}

async function main() {
    const [cmd, email, value, ...rest] = process.argv.slice(2);
    const force = [value, ...rest].includes("--force");

    if (cmd === "list") {
        const rows = await db.fbAccount.findMany({ select: { status: true, proxyLabel: true, proxyEnc: true, user: { select: { email: true } } }, orderBy: { createdAt: "asc" } });
        for (const r of rows) console.log(`${r.user.email}\t${r.status}\t${r.proxyEnc ? r.proxyLabel ?? "proxy set" : "NO PROXY"}`);
        return;
    }

    if (cmd === "set" && email && value && value !== "--force") {
        const proxy = parseProxyUrl(value);
        const key = parseKey(env.sessionKeyHex);
        const { user, account } = await accountByEmail(email);
        if (account?.proxyEnc && !force) throw new Error(`${user.email} already has a proxy (${account.proxyLabel}). Changing an account's IP looks suspicious to Facebook; add --force if you really mean it.`);
        console.log(`Checking ${proxyHost(proxy)}…`);
        const info = await checkProxy(proxy);
        const place = [info.city, info.region, info.country].filter(Boolean).join(", ");
        const label = [place, info.ip].filter(Boolean).join(" · ") || proxyHost(proxy);
        // The browser's clock matches where the IP is.
        const profile = info.timezone ? (profileForProxy(account ?? null, info.timezone) as unknown as Prisma.InputJsonValue) : undefined;
        await db.fbAccount.upsert({
            where: { userId: user.id },
            update: { proxyEnc: encryptJson(proxy, key), proxyLabel: label, ...(profile ? { browserProfile: profile } : {}) },
            create: { userId: user.id, proxyEnc: encryptJson(proxy, key), proxyLabel: label, ...(profile ? { browserProfile: profile } : {}) },
        });
        console.log(`OK: ${user.email} now goes out via ${label}${info.org ? ` (${info.org})` : ""}; browser timezone ${info.timezone ?? "unchanged"}`);
        return;
    }

    if (cmd === "clear" && email) {
        const { user, account } = await accountByEmail(email);
        if (!account?.proxyEnc) return console.log(`${user.email} has no proxy.`);
        if (!force) throw new Error(`Removing the proxy changes ${user.email}'s IP; add --force if you really mean it.`);
        await db.fbAccount.update({ where: { userId: user.id }, data: { proxyEnc: null, proxyLabel: null } });
        console.log(`OK: proxy removed for ${user.email}`);
        return;
    }

    console.log("Usage:\n  npm run fb:proxy -- list\n  npm run fb:proxy -- set <email> http://user:pass@host:port [--force]\n  npm run fb:proxy -- clear <email> [--force]");
    process.exitCode = 1;
}

main()
    .catch((e) => {
        console.error(e instanceof Error ? e.message : e);
        process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
