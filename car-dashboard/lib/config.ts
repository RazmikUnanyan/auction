// Guardrails for the cloud browser agent (lib/agent.ts). Server only.

// Sites the agent may open. A task that mentions any other site is refused
// before a browser starts; the browser itself also blocks other domains
// (Stagehand domain policy). Subdomains are included: "facebook.com" allows
// "www.facebook.com" and "m.facebook.com".
export const ALLOWED_DOMAINS = ["example.com", "facebook.com"] as const;

// At most this many cloud browser sessions per user at the same time.
export const MAX_CONCURRENT_SESSIONS = 2;

// A session ends on its own after this many seconds, even if something hangs.
export const SESSION_TIMEOUT_SEC = 600;

// The same "computer" every time, so Facebook sees one stable device: a fixed
// window size (Browserbase's default is 2560x1440, unreadable in the app's
// panel; 16:10 matches the panel) and one fixed region, so the exit IP doesn't
// jump between data centers. us-west-2 is Browserbase's default, where the
// existing logins were made. (OS can't be changed: Linux only below Enterprise.)
export const BROWSER_VIEWPORT = { width: 1280, height: 800 } as const;
export const BROWSER_REGION = "us-west-2" as const;

// The model Stagehand uses for act / extract / observe. Gemini, with the
// project's existing GEMINI_API_KEY. Override with STAGEHAND_MODEL.
export const STAGEHAND_MODEL = (process.env.STAGEHAND_MODEL || "google/gemini-3.1-flash-lite") as `google/${string}`;

export function isAllowedHost(host: string): boolean {
    const h = host.toLowerCase().replace(/\.$/, "");
    return ALLOWED_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
}

// URLs and bare domains written in a task ("open example.com", "https://x.y/z").
const URL_RE = /\bhttps?:\/\/[^\s"'<>()]+/gi;
const DOMAIN_RE = /\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi;

export function hostsInTask(task: string): string[] {
    const hosts = new Set<string>();
    for (const m of task.match(URL_RE) ?? []) {
        try {
            hosts.add(new URL(m).hostname.toLowerCase());
        } catch {
            // not a URL after all
        }
    }
    for (const m of task.replace(URL_RE, " ").match(DOMAIN_RE) ?? []) hosts.add(m.toLowerCase());
    return [...hosts];
}

// The first site the task names, as a URL to open; null if it names none.
export function startUrl(task: string): string | null {
    const url = task.match(URL_RE)?.[0];
    if (url) return url;
    const host = task.match(DOMAIN_RE)?.[0];
    return host ? `https://${host.toLowerCase()}` : null;
}

// null = the task may run; otherwise a message for the user.
export function checkTask(task: string): string | null {
    const hosts = hostsInTask(task);
    if (!hosts.length) return `Name the site to open, e.g. "Open example.com and …". Allowed: ${ALLOWED_DOMAINS.join(", ")}.`;
    const bad = hosts.filter((h) => !isAllowedHost(h));
    if (bad.length) return `The agent may not open ${bad.join(", ")}. Allowed sites: ${ALLOWED_DOMAINS.join(", ")}.`;
    return null;
}
