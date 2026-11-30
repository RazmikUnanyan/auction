import type { Prisma } from "@prisma/client";
import { request } from "playwright";
import { db } from "./db";
import { env } from "./env";
import { encryptJson, parseKey } from "./crypto";
import { parseProxyUrl, proxyHost, type ProxySettings } from "./proxy";
import { profileForProxy } from "./accountBrowser";

// Giving an account its own exit IP (static ISP proxy). Used by the admin page
// (through the worker's HTTP server, because the check must run where the bot
// runs) and by the CLI (npm run fb:proxy). An account's IP should stay the same
// for its whole life: replacing or removing a proxy needs `force`.

export type ProxyCheck = {
    ip: string | null;
    place: string;
    org: string | null;
    hostname: string | null;
    timezone: string | null;
    label: string;
    // The IP looks like a data centre / hosting network: Facebook treats those as servers.
    looksHosting: boolean;
};

export class ProxyAdminError extends Error {}

const HOSTING = /data ?cent|datacamp|hosting|cloud|server|vps|colo|amazon|digitalocean|ovh|hetzner|linode|vultr|leaseweb|m247|choopa|cdn77/i;

type IpInfo = { ip?: string; city?: string; region?: string; country?: string; org?: string; hostname?: string; timezone?: string };

export async function checkProxy(proxy: ProxySettings): Promise<ProxyCheck> {
    const ctx = await request.newContext({ proxy, timeout: 20_000 });
    let info: IpInfo;
    try {
        const res = await ctx.get("https://ipinfo.io/json");
        if (!res.ok()) throw new ProxyAdminError(`The proxy answered, but ipinfo.io returned ${res.status()}.`);
        info = (await res.json()) as IpInfo;
    } catch (e) {
        if (e instanceof ProxyAdminError) throw e;
        throw new ProxyAdminError(`The proxy doesn't work: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    } finally {
        await ctx.dispose();
    }
    const place = [info.city, info.region, info.country].filter(Boolean).join(", ");
    return {
        ip: info.ip ?? null,
        place,
        org: info.org ?? null,
        hostname: info.hostname ?? null,
        timezone: info.timezone ?? null,
        label: [place, info.ip].filter(Boolean).join(" · ") || proxyHost(proxy),
        looksHosting: HOSTING.test(`${info.org ?? ""} ${info.hostname ?? ""}`),
    };
}

function parseOrThrow(url: string): ProxySettings {
    try {
        return parseProxyUrl(url);
    } catch (e) {
        throw new ProxyAdminError(e instanceof Error ? e.message : "Bad proxy URL.");
    }
}

// `save: false` only checks the proxy (nothing is stored).
export async function assignProxy(userId: string, url: string, opts: { force?: boolean; save?: boolean } = {}): Promise<ProxyCheck> {
    const proxy = parseOrThrow(url);
    const key = parseKey(env.sessionKeyHex);
    const account = await db.fbAccount.findUnique({ where: { userId }, select: { proxyEnc: true, proxyLabel: true, browserProfile: true, lastVerifiedAt: true } });
    const check = await checkProxy(proxy);
    if (opts.save === false) return check;
    if (account?.proxyEnc && !opts.force) {
        throw new ProxyAdminError(`This account already has a proxy (${account.proxyLabel}). Changing an account's IP looks suspicious to Facebook; confirm the replacement if you really mean it.`);
    }
    // The browser's clock matches where the IP is.
    const profile = check.timezone ? (profileForProxy(account, check.timezone) as unknown as Prisma.InputJsonValue) : undefined;
    const data = { proxyEnc: encryptJson(proxy, key), proxyLabel: check.label, ...(profile ? { browserProfile: profile } : {}) };
    await db.fbAccount.upsert({ where: { userId }, update: data, create: { userId, ...data } });
    return check;
}

export async function clearProxy(userId: string, force: boolean): Promise<boolean> {
    const account = await db.fbAccount.findUnique({ where: { userId }, select: { proxyEnc: true } });
    if (!account?.proxyEnc) return false;
    if (!force) throw new ProxyAdminError("Removing the proxy changes this account's IP; confirm it if you really mean it.");
    await db.fbAccount.update({ where: { userId }, data: { proxyEnc: null, proxyLabel: null } });
    return true;
}

// POST /admin/<action> on the worker's HTTP server (WORKER_SECRET checked there).
// Body: { userId, url?, force? }. Actions: proxy-check, proxy-set, proxy-clear.
export async function handleAdmin(action: string, body: unknown): Promise<{ status: number; body: unknown }> {
    const b = (body ?? {}) as { userId?: unknown; url?: unknown; force?: unknown };
    const userId = typeof b.userId === "string" && /^[\w-]{5,40}$/.test(b.userId) ? b.userId : null;
    if (!userId) return { status: 400, body: { error: "userId is required." } };
    const url = typeof b.url === "string" ? b.url.trim() : "";
    const force = b.force === true;
    try {
        if (action === "proxy-check" || action === "proxy-set") {
            if (!url) return { status: 400, body: { error: "Proxy URL is required." } };
            return { status: 200, body: { check: await assignProxy(userId, url, { force, save: action === "proxy-set" }) } };
        }
        if (action === "proxy-clear") return { status: 200, body: { removed: await clearProxy(userId, force) } };
        return { status: 404, body: { error: "Unknown action." } };
    } catch (e) {
        if (e instanceof ProxyAdminError) return { status: 422, body: { error: e.message } };
        throw e;
    }
}
