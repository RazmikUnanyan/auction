import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { env } from "./env";
import { decryptJson, parseKey } from "./crypto";
import { JobError } from "./errors";
import { newBrowserProfile, readBrowserProfile, type BrowserProfile, type ProxySettings } from "./proxy";
import type { AccountBrowserOptions } from "./browser";

const LEGACY_PROFILE = { timezoneId: "America/Chicago", locale: "en-US", viewport: { width: 1280, height: 900 } };

// The account's exit IP and browser parameters for every context the worker
// opens for it (connect_account and all jobs). The profile is created and saved
// the first time; the proxy is set by the operator (npm run fb:proxy). With
// WORKER_REQUIRE_PROXY=true (servers) an account without a proxy doesn't run at
// all: it must never reach Facebook from the server's own data-centre IP.

export async function loadAccountBrowserOptions(userId: string): Promise<AccountBrowserOptions> {
    const account = await db.fbAccount.findUnique({ where: { userId }, select: { proxyEnc: true, browserProfile: true, timezone: true, lastVerifiedAt: true } });

    let proxy: ProxySettings | null = null;
    if (account?.proxyEnc) {
        try {
            proxy = decryptJson<ProxySettings>(account.proxyEnc, parseKey(env.sessionKeyHex));
        } catch {
            throw new JobError("The bot can't read this account's connection settings. Ask support to set them up again.", "proxyEnc can't be decrypted (FB_SESSION_KEY changed?)");
        }
    }
    if (!proxy && env.requireProxy) {
        throw new JobError("This Facebook account has no dedicated connection yet. Ask support to set it up; nothing was done.", "WORKER_REQUIRE_PROXY: account has no proxy");
    }

    let profile = readBrowserProfile(account?.browserProfile);
    if (!profile) {
        profile = initialProfile(account, account?.timezone ?? "America/Chicago");
        if (account) await db.fbAccount.update({ where: { userId }, data: { browserProfile: profile as unknown as Prisma.InputJsonValue } });
    }
    return { proxy, profile };
}

// The browser's clock follows the exit IP, not the user: a New York IP gets a New
// York clock even if the user sells in Houston (the posting schedule still uses
// the user's own timezone). Called when an account gets its proxy.
export function profileForProxy(account: { browserProfile: unknown; lastVerifiedAt: Date | null } | null, ipTimezone: string): BrowserProfile {
    const current = readBrowserProfile(account?.browserProfile);
    return current ? { ...current, timezoneId: ipTimezone } : initialProfile(account, ipTimezone);
}

function initialProfile(account: { lastVerifiedAt: Date | null } | null, timezone: string): BrowserProfile {
    // Accounts connected before profiles existed keep the window size they always had.
    return account?.lastVerifiedAt ? { ...LEGACY_PROFILE, timezoneId: timezone } : newBrowserProfile(timezone);
}
