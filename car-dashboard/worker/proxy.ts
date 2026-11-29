// Per-account exit IP and browser parameters (pure, unit-tested).
//
// On a server every Facebook account goes out through its own static
// residential proxy, so Facebook sees one steady home connection per account
// instead of a data-centre IP shared by many accounts. The browser parameters
// (timezone, locale, window size) are fixed the first time the account is used
// and never change afterwards: the same "computer" every time.

export type ProxySettings = { server: string; username?: string; password?: string };

const SCHEMES = new Set(["http:", "https:", "socks5:"]);

// "http://user:pass@host:port" (also https://, socks5://) → Playwright proxy.
export function parseProxyUrl(raw: string): ProxySettings {
    let url: URL;
    try {
        url = new URL(raw.trim());
    } catch {
        throw new Error("Proxy must look like http://user:pass@host:port");
    }
    if (!SCHEMES.has(url.protocol)) throw new Error("Proxy scheme must be http, https or socks5");
    if (!url.hostname || !url.port) throw new Error("Proxy needs a host and a port");
    if (url.pathname !== "/" && url.pathname !== "") throw new Error("Proxy URL must not have a path");
    const out: ProxySettings = { server: `${url.protocol}//${url.hostname}:${url.port}` };
    if (url.username) out.username = decodeURIComponent(url.username);
    if (url.password) out.password = decodeURIComponent(url.password);
    if (url.protocol === "socks5:" && out.username) throw new Error("Chromium doesn't support SOCKS5 with a login; use the provider's http endpoint");
    return out;
}

// For logs and the UI: never the login or password.
export function proxyHost(p: ProxySettings): string {
    return p.server.replace(/^\w+:\/\//, "");
}

export type BrowserProfile = {
    timezoneId: string;
    locale: string;
    viewport: { width: number; height: number };
};

// Common laptop window sizes; the live view scales whatever the size is.
const VIEWPORTS = [
    { width: 1280, height: 800 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1536, height: 864 },
] as const;

export function newBrowserProfile(timezone: string, random: () => number = Math.random): BrowserProfile {
    const v = VIEWPORTS[Math.floor(random() * VIEWPORTS.length) % VIEWPORTS.length];
    return { timezoneId: timezone, locale: "en-US", viewport: { ...v } };
}

// A stored profile from the DB (Json), or null if it is missing or malformed.
export function readBrowserProfile(value: unknown): BrowserProfile | null {
    if (!value || typeof value !== "object") return null;
    const v = value as Partial<BrowserProfile>;
    const w = v.viewport?.width;
    const h = v.viewport?.height;
    if (typeof v.timezoneId !== "string" || typeof v.locale !== "string" || typeof w !== "number" || typeof h !== "number") return null;
    if (w < 800 || w > 2560 || h < 600 || h > 1600) return null;
    return { timezoneId: v.timezoneId, locale: v.locale, viewport: { width: w, height: h } };
}
