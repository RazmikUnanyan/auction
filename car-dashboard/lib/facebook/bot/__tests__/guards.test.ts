import { describe, expect, it } from "vitest";
import { assertJobAllowed, zonedParts, type GuardData, type GuardJob } from "../guards";

const NOW = new Date("2026-11-28T18:00:00Z"); // 12:00 in America/Chicago, a Saturday
const USER = "user-a";

const job = (over: Partial<GuardJob> = {}): GuardJob => ({
    id: "job1",
    userId: USER,
    type: "group_post",
    payload: { carId: "car1", groupId: "g1" },
    requestedByUserId: null,
    requestedAt: null,
    ...over,
});

const data = (over: Partial<GuardData> = {}): GuardData => ({
    account: { userId: USER, status: "connected", paused: false, timezone: "America/Chicago", maxPostsPerDay: 20 },
    car: { id: "car1", userId: USER, status: "listed", marketplaceUrl: "https://www.facebook.com/marketplace/item/123", marketplaceListingId: "123" },
    group: { id: "g1", userId: USER, status: "active", maxPerDay: 1, category: "car_sales" },
    share: { enabled: true, frequency: "every_3_days", daysOfWeek: [], windowStart: 540, windowEnd: 1200 },
    selected: true,
    groupPostsToday: 0,
    accountPostsToday: 0,
    accountPostsLastHour: 0,
    maxPostsPerHour: 6,
    pairLastPostedAt: null,
    ...over,
});

const reason = (r: ReturnType<typeof assertJobAllowed>) => (r.ok ? "OK" : r.reason);

describe("assertJobAllowed — group_post", () => {
    it("allows a valid post", () => {
        expect(assertJobAllowed(job(), data(), NOW)).toEqual({ ok: true, type: "group_post" });
    });

    it("rejects a group not chosen for the car, sharing off, a left or foreign group", () => {
        expect(reason(assertJobAllowed(job(), data({ selected: false }), NOW))).toMatch(/not chosen/);
        expect(reason(assertJobAllowed(job(), data({ share: null }), NOW))).toMatch(/turned off/);
        expect(reason(assertJobAllowed(job(), data({ share: { ...data().share!, enabled: false } }), NOW))).toMatch(/turned off/);
        expect(reason(assertJobAllowed(job(), data({ group: { ...data().group!, status: "left" } }), NOW))).toMatch(/no longer a member/);
        expect(reason(assertJobAllowed(job(), data({ group: { ...data().group!, userId: "user-b" } }), NOW))).toMatch(/Group not found/);
        expect(reason(assertJobAllowed(job(), data({ group: null }), NOW))).toMatch(/Group not found/);
        for (const category of ["local_buy_sell", "unrelated", null]) {
            expect(reason(assertJobAllowed(job(), data({ group: { ...data().group!, category } }), NOW))).toMatch(/car-themed/);
        }
        expect(assertJobAllowed(job(), data({ group: { ...data().group!, category: "auto_enthusiasts" } }), NOW).ok).toBe(true);
    });

    it("rejects a sold, unlisted or foreign car", () => {
        const car = data().car!;
        expect(reason(assertJobAllowed(job(), data({ car: { ...car, status: "sold" } }), NOW))).toMatch(/sold/);
        expect(reason(assertJobAllowed(job(), data({ car: { ...car, status: "new" } }), NOW))).toMatch(/not listed/);
        expect(reason(assertJobAllowed(job(), data({ car: { ...car, marketplaceListingId: null } }), NOW))).toMatch(/not listed/);
        expect(assertJobAllowed(job(), data({ car: { ...car, status: "testing" } }), NOW).ok).toBe(true);
        expect(reason(assertJobAllowed(job(), data({ car: { ...car, userId: "user-b" } }), NOW))).toMatch(/Car not found/);
    });

    it("rejects the daily and hourly limits", () => {
        expect(reason(assertJobAllowed(job(), data({ groupPostsToday: 1 }), NOW))).toMatch(/daily post limit/);
        // The account-wide cap across all groups.
        expect(reason(assertJobAllowed(job(), data({ accountPostsToday: 20 }), NOW))).toMatch(/daily limit of group posts/);
        expect(assertJobAllowed(job(), data({ accountPostsToday: 19 }), NOW).ok).toBe(true);
        expect(reason(assertJobAllowed(job(), data({ accountPostsLastHour: 6 }), NOW))).toMatch(/hourly limit/);
    });

    it("respects the time window in the account timezone", () => {
        const early = new Date("2026-11-28T13:00:00Z"); // 07:00 Chicago
        expect(reason(assertJobAllowed(job(), data(), early))).toMatch(/posting hours/);
    });

    it("respects the frequency", () => {
        const twoDaysAgo = new Date("2026-11-26T18:00:00Z");
        const threeDaysAgo = new Date("2026-11-25T18:00:00Z");
        expect(reason(assertJobAllowed(job(), data({ pairLastPostedAt: twoDaysAgo }), NOW))).toMatch(/too recently/);
        expect(reason(assertJobAllowed(job(), data({ pairLastPostedAt: NOW }), NOW))).toMatch(/too recently/);
        expect(assertJobAllowed(job(), data({ pairLastPostedAt: threeDaysAgo }), NOW).ok).toBe(true);
        // Saturday = 6
        expect(reason(assertJobAllowed(job(), data({ share: { ...data().share!, frequency: "custom", daysOfWeek: [1, 3] } }), NOW))).toMatch(/Not a posting day/);
        expect(assertJobAllowed(job(), data({ share: { ...data().share!, frequency: "custom", daysOfWeek: [6] } }), NOW).ok).toBe(true);
    });
});

describe("assertJobAllowed — account and triggers", () => {
    it("rejects when the account is paused, logged out, in checkpoint, missing or foreign", () => {
        const acc = data().account!;
        expect(reason(assertJobAllowed(job(), data({ account: { ...acc, paused: true } }), NOW))).toMatch(/paused/);
        expect(reason(assertJobAllowed(job(), data({ account: { ...acc, status: "needs_login" } }), NOW))).toMatch(/not connected/);
        expect(reason(assertJobAllowed(job(), data({ account: { ...acc, status: "checkpoint" } }), NOW))).toMatch(/verify/);
        expect(reason(assertJobAllowed(job(), data({ account: null }), NOW))).toMatch(/account not found/);
        expect(reason(assertJobAllowed(job(), data({ account: { ...acc, userId: "user-b" } }), NOW))).toMatch(/account not found/);
    });

    it("requires requestedBy/requestedAt from the same user for user-triggered jobs", () => {
        const publish = job({ type: "marketplace_publish", payload: { carId: "car1" } });
        const draftCar = { ...data().car!, status: "draft", marketplaceUrl: null, marketplaceListingId: null };
        expect(reason(assertJobAllowed(publish, data({ car: draftCar }), NOW))).toMatch(/started by you/);
        expect(reason(assertJobAllowed({ ...publish, requestedByUserId: "user-b", requestedAt: NOW }, data({ car: draftCar }), NOW))).toMatch(/started by you/);
        expect(assertJobAllowed({ ...publish, requestedByUserId: USER, requestedAt: NOW }, data({ car: draftCar }), NOW).ok).toBe(true);
    });

    it("rejects every job while paused or not connected", () => {
        const sync = job({ type: "sync_groups", payload: {}, requestedByUserId: USER, requestedAt: NOW });
        expect(reason(assertJobAllowed(sync, data({ account: { ...data().account!, paused: true } }), NOW))).toMatch(/paused/);
        expect(reason(assertJobAllowed(sync, data({ account: { ...data().account!, status: "needs_login" } }), NOW))).toMatch(/not connected/);
    });

    it("rejects unknown types and payloads with extra or missing fields", () => {
        expect(reason(assertJobAllowed(job({ type: "send_message" }), data(), NOW))).toMatch(/whitelisted/);
        expect(reason(assertJobAllowed(job({ payload: { carId: "car1", groupId: "g1", text: "hi" } }), data(), NOW))).toMatch(/Invalid job data/);
        expect(reason(assertJobAllowed(job({ payload: { carId: "car1" } }), data(), NOW))).toMatch(/Invalid job data/);
    });

    it("marketplace_update only touches listings this app created", () => {
        const upd = job({ type: "marketplace_update", payload: { carId: "car1", action: "mark_sold" }, requestedByUserId: USER, requestedAt: NOW });
        expect(assertJobAllowed(upd, data(), NOW).ok).toBe(true);
        expect(reason(assertJobAllowed(upd, data({ car: { ...data().car!, marketplaceListingId: null } }), NOW))).toMatch(/created by the app/);
    });

    it("marketplace_publish refuses sold, paused and already listed cars", () => {
        const pub = job({ type: "marketplace_publish", payload: { carId: "car1" }, requestedByUserId: USER, requestedAt: NOW });
        const car = { ...data().car!, status: "draft", marketplaceUrl: null, marketplaceListingId: null };
        expect(reason(assertJobAllowed(pub, data({ car: { ...car, status: "sold" } }), NOW))).toMatch(/sold/);
        expect(reason(assertJobAllowed(pub, data({ car: { ...car, status: "paused" } }), NOW))).toMatch(/paused/);
        expect(reason(assertJobAllowed(pub, data({ car: { ...car, marketplaceListingId: "9" } }), NOW))).toMatch(/already listed/);
    });
});

describe("zonedParts", () => {
    it("gives local date, weekday and minutes", () => {
        expect(zonedParts(NOW, "America/Chicago")).toEqual({ ymd: "2026-11-28", dow: 6, minutes: 720 });
        expect(zonedParts(new Date("2026-11-29T03:30:00Z"), "America/Chicago").ymd).toBe("2026-11-28");
    });
});
