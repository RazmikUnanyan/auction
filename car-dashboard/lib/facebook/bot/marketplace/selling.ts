import type { Page } from "playwright-core";
import { listingIdFromHref, parsePrice, type SellingListing } from "./match";

// Reads the listings on marketplace/you/selling (table or card layout), the
// way the extension does (content-scripts/fb-selling.js): listing id from the
// row's links, title from "View listing: …", price from "currently $…".
export async function extractSellingListings(page: Page): Promise<SellingListing[]> {
    const raw = await page.$$eval('[role="main"] a[href]', (as) =>
        as.map((a) => {
            const root = a.closest('[role="row"]') ?? a.closest('[role="article"]') ?? a.parentElement?.parentElement?.parentElement ?? a;
            const label = a.getAttribute("aria-label") ?? root.querySelector('[aria-label^="View listing: "]')?.getAttribute("aria-label") ?? "";
            const priceLabel = root.querySelector('[aria-label*="currently"]')?.getAttribute("aria-label") ?? "";
            return { href: a.getAttribute("href") ?? "", label, own: (a as HTMLElement).innerText ?? "", text: (root as HTMLElement).innerText ?? "", priceLabel };
        })
    );
    const byId = new Map<string, SellingListing>();
    for (const r of raw) {
        const id = listingIdFromHref(r.href);
        if (!id || byId.has(id)) continue;
        const firstYearLine = `${r.own}\n${r.text}`
            .split(/[\n\t]/)
            .map((l) => l.trim())
            .find((l) => /^\d{4}\s/.test(l));
        const title = r.label.replace(/^View listing:\s*/i, "").trim() || firstYearLine || "";
        byId.set(id, { listingId: id, title, price: parsePrice(r.priceLabel) ?? parsePrice(r.text) });
    }
    return [...byId.values()];
}
