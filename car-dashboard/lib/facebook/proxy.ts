import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { BROWSER_REGION, BROWSER_VIEWPORT } from "@/lib/config";

// The account's network layer: its own exit IP (a static residential proxy,
// set by the operator with `npm run fb:proxy`) and a browser profile fixed at
// first use, so Facebook always sees the same "computer" in the same place.
// Server only: proxy passwords never leave this module except to Browserbase,
// and are never logged.

// ---------------------------------------------------------------- encryption

export class SessionKeyError extends Error {}

// FB_SESSION_KEY: 32 bytes, as base64 or hex (`openssl rand -base64 32`).
function sessionKey(): Buffer {
    const raw = process.env.FB_SESSION_KEY?.trim();
    if (!raw) throw new SessionKeyError("FB_SESSION_KEY is not set: it is needed to encrypt account secrets.");
    const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
    if (key.length !== 32) throw new SessionKeyError(`FB_SESSION_KEY must be 32 bytes (base64 or hex); it decodes to ${key.length}.`);
    return key;
}

const VERSION = "v1";

// AES-256-GCM. Output: "v1.<iv>.<tag>.<ciphertext>", each part base64url.
export function encryptSecret(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", sessionKey(), iv);
    const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return [VERSION, iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function decryptSecret(box: string): string {
    const [version, iv, tag, data] = box.split(".");
    if (version !== VERSION || !iv || !tag || data === undefined) throw new Error("Unrecognized encrypted value");
    const decipher = createDecipheriv("aes-256-gcm", sessionKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

// ---------------------------------------------------------------- the proxy

export type AccountProxy = { server: string; username?: string; password?: string };

export async function getAccountProxy(userId: string): Promise<AccountProxy | null> {
    const row = await prisma.fbAccount.findUnique({ where: { userId }, select: { proxyEnc: true } });
    return row?.proxyEnc ? parseProxy(decryptSecret(row.proxyEnc)) : null;
}

export async function setAccountProxy(userId: string, proxy: AccountProxy, label: string | null): Promise<void> {
    const value = JSON.stringify(parseProxy(JSON.stringify(proxy)));
    await prisma.fbAccount.update({ where: { userId }, data: { proxyEnc: encryptSecret(value), proxyLabel: label } });
}

function parseProxy(json: string): AccountProxy {
    const p = JSON.parse(json) as Partial<AccountProxy>;
    if (typeof p.server !== "string" || !p.server) throw new Error("The stored proxy has no server");
    return { server: p.server, ...(p.username ? { username: p.username } : {}), ...(p.password ? { password: p.password } : {}) };
}

// ---------------------------------------------------------------- the profile

export type BrowserProfile = { timezone: string; locale: string; viewport: { width: number; height: number } };

function isProfile(v: unknown): v is BrowserProfile {
    const p = v as BrowserProfile | null;
    return !!p && typeof p.timezone === "string" && typeof p.locale === "string" && typeof p.viewport?.width === "number" && typeof p.viewport?.height === "number";
}

// The stored profile, or a new one written once (never changed afterwards).
async function fixProfile(userId: string, stored: unknown, timezone: string): Promise<BrowserProfile> {
    if (isProfile(stored)) return stored;
    const profile: BrowserProfile = { timezone, locale: "en-US", viewport: { ...BROWSER_VIEWPORT } };
    // Only where none is set yet: two first sessions at once can't overwrite each other.
    await prisma.fbAccount.updateMany({ where: { userId, browserProfile: { equals: Prisma.DbNull } }, data: { browserProfile: profile } });
    const row = await prisma.fbAccount.findUnique({ where: { userId }, select: { browserProfile: true } });
    return isProfile(row?.browserProfile) ? row.browserProfile : profile;
}

// ---------------------------------------------------------------- the network

export type Region = "us-west-2" | "us-east-1" | "eu-central-1" | "ap-southeast-1";

type ProxyParam =
    | { type: "external"; server: string; username?: string; password?: string }
    | { type: "browserbase"; geolocation?: { country: string; city?: string; state?: string } };

export type SessionNetwork = {
    // Passed to Browserbase as SessionCreateParams.proxies.
    proxies: ProxyParam[] | boolean;
    region: Region;
    // null: the user has no Facebook account row (plain agent sessions).
    profile: BrowserProfile | null;
};

// The Browserbase region nearest to an account's time zone. Eastern and
// Central US are nearer Virginia (us-east-1) than Oregon (us-west-2).
const EAST = /^America\/(New_York|Detroit|Chicago|Indiana\/|Kentucky\/|North_Dakota\/|Menominee|Toronto|Montreal|Winnipeg|Halifax|Puerto_Rico|Havana|Mexico_City|Monterrey|Merida|Bogota|Lima|Sao_Paulo|Argentina\/)|^US\/(Eastern|Central)/;
const WEST = /^America\/(Los_Angeles|Denver|Phoenix|Boise|Anchorage|Juneau|Vancouver|Edmonton|Tijuana|Hermosillo)|^Pacific\/Honolulu|^US\/(Pacific|Mountain|Arizona|Alaska|Hawaii)/;

export function regionForTimezone(tz: string | null | undefined): Region {
    if (!tz) return BROWSER_REGION;
    if (EAST.test(tz)) return "us-east-1";
    if (WEST.test(tz)) return "us-west-2";
    if (/^(Europe|Africa)\//.test(tz)) return "eu-central-1";
    if (/^(Asia|Australia)\//.test(tz)) return "ap-southeast-1";
    return BROWSER_REGION;
}

// "Houston, TX" -> { city: "Houston", state: "TX" }; "Houston" -> { city }.
export function parseCity(text: string | null | undefined): { city?: string; state?: string } {
    const t = text?.trim();
    if (!t) return {};
    const m = t.match(/^(.+?),\s*([A-Za-z]{2})(?:\s+\d{5})?$/);
    if (m) return { city: m[1].trim(), state: m[2].toUpperCase() };
    return { city: t.replace(/,.*$/, "").trim() || undefined };
}

// How a session of this user goes online:
//  (a) the account has its own proxy -> that proxy, region nearest to it;
//  (b) no proxy, but a default city/ZIP -> Browserbase's residential pool
//      located there;
//  (c) nothing -> as before: no proxy (unless asked for), the default region.
export async function resolveSessionNetwork(userId: string, opts?: { proxies?: boolean }): Promise<SessionNetwork> {
    const account = await prisma.fbAccount.findUnique({
        where: { userId },
        select: { proxyEnc: true, timezone: true, defaultCity: true, defaultZip: true, browserProfile: true },
    });
    if (!account) return { proxies: opts?.proxies ?? false, region: BROWSER_REGION, profile: null };

    const profile = await fixProfile(userId, account.browserProfile, account.timezone);

    if (account.proxyEnc) {
        const p = parseProxy(decryptSecret(account.proxyEnc));
        return { proxies: [{ type: "external", ...p }], region: regionForTimezone(profile.timezone), profile };
    }
    if (account.defaultCity || account.defaultZip) {
        const { city, state } = parseCity(account.defaultCity);
        // A state needs the country US; a city alone is allowed too.
        const geolocation = { country: "US", ...(city ? { city } : {}), ...(state ? { state } : {}) };
        return { proxies: [{ type: "browserbase", geolocation }], region: BROWSER_REGION, profile };
    }
    return { proxies: opts?.proxies ?? false, region: BROWSER_REGION, profile };
}
