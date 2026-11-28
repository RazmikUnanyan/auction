// Enumerations of the Facebook module, shared by zod schemas, API routes and UI.
// Kept free of server-only imports so client components can use them.

export const FB_CAR_STATUSES = ["draft", "publishing", "listed", "sold", "paused"] as const;
export type FbCarStatus = (typeof FB_CAR_STATUSES)[number];

// Statuses the user may set directly. "publishing" is owned by the worker.
export const FB_USER_SETTABLE_STATUSES = ["draft", "listed", "sold", "paused"] as const;

// Same wording as the Marketplace "Vehicle condition" dropdown.
export const FB_CONDITIONS = ["excellent", "very_good", "good", "fair", "poor"] as const;
export type FbCondition = (typeof FB_CONDITIONS)[number];

export const FB_TITLE_STATUSES = ["clean", "rebuilt", "salvage", "other"] as const;
export type FbTitleStatus = (typeof FB_TITLE_STATUSES)[number];

// Marketplace colour options (exterior and interior share the list).
export const FB_COLORS = [
    "Black", "Blue", "Brown", "Gold", "Green", "Gray", "Pink", "Purple", "Red",
    "Silver", "Orange", "White", "Yellow", "Charcoal", "Off white", "Tan",
    "Beige", "Burgundy", "Turquoise",
] as const;

export const FB_MAX_PHOTOS = 20;
export const FB_PHOTO_MAX_EDGE = 2048;
export const FB_PHOTO_JPEG_QUALITY = 0.82;
export const FB_PHOTO_MAX_BYTES = 6 * 1024 * 1024;

export const FB_DESCRIPTION_MAX_CHARS = 5000;
export const FB_DESCRIPTION_TARGET = { min: 600, max: 900 } as const;

export function fbPhotoPathPrefix(carId: string): string {
    return `fb/cars/${carId}/`;
}

export type FbModuleStatus = "connected" | "needs_attention" | "paused" | "not_connected";

// Groups (client-safe: no server imports here).
export const GROUP_RELEVANCE = ["high", "medium", "low"] as const;
export const GROUP_CATEGORIES = ["car_sales", "local_buy_sell", "auto_enthusiasts", "unrelated"] as const;
export const GROUP_FREQUENCIES = ["daily", "every_2_days", "every_3_days", "weekly", "custom"] as const;
export type GroupRelevance = (typeof GROUP_RELEVANCE)[number];
export type GroupCategory = (typeof GROUP_CATEGORIES)[number];
export type GroupFrequency = (typeof GROUP_FREQUENCIES)[number];

// Only car-themed groups are shown and can receive posts.
export const CAR_GROUP_CATEGORIES: readonly GroupCategory[] = ["car_sales", "auto_enthusiasts"];
export function isCarGroup(category: string | null | undefined): boolean {
    return (CAR_GROUP_CATEGORIES as readonly string[]).includes(category ?? "");
}
