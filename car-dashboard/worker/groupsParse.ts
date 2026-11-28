import { GROUP_LINK_NOISE, GROUP_RESERVED_SLUGS } from "./selectors";

// Pure parsing of the links found on facebook.com/groups/joins (unit-tested).
// Facebook renders each joined group as a card with a name link and a
// "View group" link to the same /groups/{id}/ URL.

export type RawLink = { href: string; text: string };
export type ParsedGroup = { fbId: string; name: string; url: string };

export function groupIdFromHref(href: string): string | null {
    let url: URL;
    try {
        url = new URL(href, "https://www.facebook.com");
    } catch {
        return null;
    }
    if (!/(^|\.)facebook\.com$/.test(url.hostname)) return null;
    const m = /^\/groups\/([^/?#]+)\/?$/.exec(url.pathname);
    if (!m) return null;
    const slug = decodeURIComponent(m[1]);
    if (GROUP_RESERVED_SLUGS.has(slug.toLowerCase())) return null;
    if (!/^[\w.-]{2,100}$/.test(slug)) return null;
    return slug;
}

function cleanName(text: string): string {
    // A card link may include extra lines ("Last active 2 hours ago"): keep the first.
    return text.split("\n").map((l) => l.trim()).filter(Boolean)[0]?.slice(0, 200) ?? "";
}

export function parseGroupLinks(links: readonly RawLink[]): ParsedGroup[] {
    const byId = new Map<string, ParsedGroup>();
    for (const l of links) {
        const fbId = groupIdFromHref(l.href);
        if (!fbId) continue;
        const name = cleanName(l.text);
        const usable = name.length >= 2 && !GROUP_LINK_NOISE.test(name);
        const prev = byId.get(fbId);
        if (!prev) {
            byId.set(fbId, { fbId, name: usable ? name : "", url: `https://www.facebook.com/groups/${encodeURIComponent(fbId)}/` });
        } else if (usable && !prev.name) {
            prev.name = name;
        }
    }
    return [...byId.values()].filter((g) => g.name);
}
