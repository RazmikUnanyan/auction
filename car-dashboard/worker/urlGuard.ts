import type { Page } from "playwright";
import type { JobType } from "@/lib/facebook/jobs";
import { GuardViolationError } from "./errors";

// Every navigation of the main frame is checked against a per-job allowlist.
// classifyUrl is pure (unit-tested); installUrlGuard blocks forbidden document
// requests before they load, and guardedGoto refuses forbidden targets.

export type GuardContext = {
    jobType: JobType;
    // Marketplace listing ids this app created (FbCar.marketplaceListingId).
    ownListingIds: readonly string[];
    // FbGroup.fbId of groups that are enabled and active.
    enabledGroupFbIds: readonly string[];
    // marketplace_publish only, set right after the bot clicked Publish:
    // Facebook may redirect to the new listing, whose id isn't known yet.
    allowNewListing?: boolean;
};

export type UrlClass = "allowed" | "login" | "checkpoint" | "forbidden";

const FACEBOOK_HOSTS = new Set(["facebook.com", "www.facebook.com", "web.facebook.com"]);

const CHECKPOINT_PATHS = [/^\/checkpoint(\/|$)/, /^\/two_step_verification(\/|$)/, /^\/two_factor(\/|$)/, /^\/auth_platform(\/|$)/, /^\/captcha(\/|$)/, /^\/login\/(device-based|identify)/];
const LOGIN_PATHS = [/^\/login(\.php)?\/?$/, /^\/login\/?$/];

function normalizePath(pathname: string): string {
    return pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
}

export function classifyUrl(raw: string, ctx: GuardContext): UrlClass {
    if (raw === "about:blank") return "allowed";
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return "forbidden";
    }
    if (url.protocol !== "https:" || !FACEBOOK_HOSTS.has(url.hostname) || url.username || url.password) return "forbidden";

    const path = normalizePath(url.pathname);
    if (CHECKPOINT_PATHS.some((re) => re.test(path))) return "checkpoint";
    if (LOGIN_PATHS.some((re) => re.test(path))) return "login";

    switch (ctx.jobType) {
        case "connect_account":
            // The worker itself only opens the login page and the home page to
            // confirm the login; everything else in that window is the user's own browsing.
            return path === "/" ? "allowed" : "forbidden";
        case "marketplace_publish": {
            if (path === "/marketplace/create/vehicle" || path === "/marketplace/you/selling") return "allowed";
            if (ctx.allowNewListing && /^\/marketplace\/item\/\d+$/.test(path)) return "allowed";
            return isOwnItem(path, ctx) ? "allowed" : "forbidden";
        }
        case "marketplace_update":
            if (path === "/marketplace/you/selling") return "allowed";
            return isOwnItem(path, ctx) ? "allowed" : "forbidden";
        case "group_post": {
            const m = /^\/groups\/([^/]+)(\/.*)?$/.exec(path);
            return m && ctx.enabledGroupFbIds.includes(decodeURIComponent(m[1])) ? "allowed" : "forbidden";
        }
        case "sync_groups":
            return path === "/groups/joins" ? "allowed" : "forbidden";
        case "find_listings":
            return path === "/marketplace/you/selling" ? "allowed" : "forbidden";
    }
}

function isOwnItem(path: string, ctx: GuardContext): boolean {
    const m = /^\/marketplace\/item\/(\d+)$/.exec(path);
    return Boolean(m && ctx.ownListingIds.includes(m[1]));
}

// Blocks forbidden main-frame navigations at the network level and records
// the first violation; the handler calls `check()` between steps.
export async function installUrlGuard(page: Page, ctx: GuardContext) {
    let violation: string | null = null;
    let lastClass: UrlClass = "allowed";

    await page.route("**/*", async (route) => {
        const req = route.request();
        if (!req.isNavigationRequest() || req.frame() !== page.mainFrame()) return route.fallback();
        const cls = classifyUrl(req.url(), ctx);
        lastClass = cls;
        if (cls === "forbidden") {
            violation ??= req.url();
            return route.abort("blockedbyclient");
        }
        return route.fallback();
    });
    page.on("framenavigated", (frame) => {
        if (frame !== page.mainFrame()) return;
        const cls = classifyUrl(frame.url(), ctx);
        lastClass = cls;
        if (cls === "forbidden") violation ??= frame.url();
    });

    return {
        check() {
            if (violation) throw new GuardViolationError(violation);
        },
        lastClass: () => lastClass,
    };
}

// The worker may open a URL only if it is allowed for the job. Opening the
// login page is allowed only for connect_account, where the user logs in themselves.
export function mayNavigate(url: string, ctx: GuardContext): boolean {
    const cls = classifyUrl(url, ctx);
    return cls === "allowed" || (cls === "login" && ctx.jobType === "connect_account");
}

export async function guardedGoto(page: Page, url: string, ctx: GuardContext) {
    if (!mayNavigate(url, ctx)) throw new GuardViolationError(url);
    return page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
}
