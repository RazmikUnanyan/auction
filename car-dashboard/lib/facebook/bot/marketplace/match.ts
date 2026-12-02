// Pure helpers for the Marketplace publish flow (unit-tested).

// Picks the dropdown option that best matches a value. Ported from the
// extension (content-scripts/fb-fill.js → findBestOption): exact match >
// substring either way > word overlap. Returns -1 if the best is too weak.
export function bestOptionIndex(options: readonly string[], value: string): number {
    const target = value.trim().toLowerCase();
    if (!target) return -1;
    let best = -1;
    let bestScore = 0;
    options.forEach((raw, i) => {
        const text = raw.trim().toLowerCase();
        if (!text) return;
        let score: number;
        if (text === target) score = 100;
        else if (text.includes(target) || target.includes(text)) score = 70;
        else {
            const a = new Set(target.split(/\W+/).filter(Boolean));
            const b = new Set(text.split(/\W+/).filter(Boolean));
            const overlap = [...a].filter((w) => b.has(w)).length;
            const union = new Set([...a, ...b]).size;
            score = union ? Math.round((overlap / union) * 60) : 0;
        }
        if (score > bestScore) {
            bestScore = score;
            best = i;
        }
    });
    return bestScore >= 30 ? best : -1;
}

// A listing found on marketplace/you/selling.
export type SellingListing = { listingId: string; title: string; price: number | null };

function norm(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// Idempotency: before publishing again, look for a listing we may already have
// created (title starts with "year make" and the model's first word appears,
// same price). Returns the listing id or null.
export function findMatchingListing(listings: readonly SellingListing[], car: { year: number | null; make: string | null; model: string | null; price: number | null }): string | null {
    if (!car.year || !car.make || !car.price) return null;
    const head = norm(`${car.year} ${car.make}`);
    const modelWord = norm(car.model ?? "").split(" ")[0] ?? "";
    const hit = listings.find((l) => {
        const title = norm(l.title);
        return title.startsWith(head) && (!modelWord || title.includes(modelWord)) && l.price === car.price;
    });
    return hit?.listingId ?? null;
}

export function listingIdFromHref(href: string): string | null {
    const m = /[?&](?:listing_id|target_id)=(\d{5,25})/.exec(href) ?? /\/marketplace\/item\/(\d{5,25})/.exec(href);
    return m ? m[1] : null;
}

export function parsePrice(text: string): number | null {
    const m = /currently\s+(?:US)?\$\s?([\d,]+(?:\.\d{1,2})?)/i.exec(text) ?? /(?:US)?\$\s?([\d,]+(?:\.\d{1,2})?)/.exec(text);
    return m ? Math.round(Number(m[1].replace(/,/g, ""))) : null;
}

// Selector self-healing input: interactive lines of a Playwright ARIA snapshot,
// text cut to 60 chars, at most 200 lines (~4k tokens).
const INTERACTIVE = /^\s*-\s*(textbox|combobox|button|checkbox|option|listbox|spinbutton|searchbox|radio|switch|menuitem|link)\b/;
export function pruneAriaSnapshot(yaml: string, maxNodes = 200): string {
    const out: string[] = [];
    for (const line of yaml.split("\n")) {
        if (!INTERACTIVE.test(line)) continue;
        out.push(line.trim().replace(/"([^"]{60})[^"]+"/g, '"$1…"').slice(0, 110));
        if (out.length >= maxNodes) break;
    }
    return out.join("\n");
}
