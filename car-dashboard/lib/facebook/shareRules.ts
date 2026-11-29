// Pure rules shared by the app and the worker (no DB access here).

export const SHAREABLE_STATUSES = ["listed", "testing"] as const;

export function isPublished(car: { status: string; fbListingId: string | null }): boolean {
    return (SHAREABLE_STATUSES as readonly string[]).includes(car.status) && Boolean(car.fbListingId);
}

export function listingUrl(fbListingId: string): string {
    return `https://www.facebook.com/marketplace/item/${fbListingId}/`;
}
