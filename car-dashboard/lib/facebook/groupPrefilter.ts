import { createHash } from "node:crypto";

// Free, deterministic first pass of group classification (zero tokens).
// It only decides the obvious cases; everything else goes to Gemini in batches.

import type { GroupCategory, GroupRelevance } from "./constants";

export type GroupVerdict = { relevance: GroupRelevance; category: GroupCategory; location: string | null; reason: string };

// en / es / ru vehicle words. Word boundaries keep "cart" or "autumn" out.
const VEHICLE = /\b(cars?|autos?|vehicles?|trucks?|pick-?ups?|suvs?|motors?|dealers?|dealerships?|carros?|coches?|trocas?|camionetas?|veh[ií]culos?)\b|авто|машин|тачк/i;
const SALE = /\b(for sale|sale|sales|sell|selling|buy|buying|trade|marketplace|listings?|venta|ventas|vendo|compra|compro)\b|b\/s|buy\s*(\/|&|and|n)\s*sell|продаж|прода|купл|покупк|барахолк/i;
const BUY_SELL = /buy\s*(\/|&|and|n|,)?\s*sell|\bb\/s\b|\bmarketplace\b|\bswap\b|\byard sale\b|garage sale|compra\s*(y|&)?\s*venta|барахолк|купл[яю]\s*[/и-]?\s*прода/i;
const UNRELATED = /\b(recipes?|cooking|baking|church|prayer|bible|yoga|fitness|workout|dating|singles|anime|memes?|crypto|bitcoin|knitting|crochet|gardening|photography|poetry|book club|gaming|gamers?|minecraft|fortnite|weight loss|keto|astrology|tarot)\b/i;

export function groupNameHash(name: string): string {
    return createHash("sha256").update(name.trim().toLowerCase()).digest("hex").slice(0, 16);
}

function normalize(s: string): string {
    return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// city: the user's default city (FbAccount.defaultCity), used to spot local groups.
export function prefilterGroup(name: string, city: string | null): GroupVerdict | null {
    const n = name.trim();
    const vehicle = VEHICLE.test(n);
    const sale = SALE.test(n);
    const local = Boolean(city && city.trim().length >= 3 && normalize(n).includes(normalize(city.trim())));

    if (vehicle && sale) {
        return { relevance: "high", category: "car_sales", location: local ? city!.trim() : null, reason: "Name says it is for buying and selling vehicles" };
    }
    if (BUY_SELL.test(n) && local) {
        return { relevance: "high", category: "local_buy_sell", location: city!.trim(), reason: "Local buy & sell group in your city" };
    }
    if (!vehicle && !sale && !BUY_SELL.test(n) && UNRELATED.test(n)) {
        return { relevance: "low", category: "unrelated", location: null, reason: "Topic is not about buying or selling" };
    }
    return null;
}
