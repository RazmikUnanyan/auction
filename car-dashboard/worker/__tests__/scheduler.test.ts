import { describe, expect, it } from "vitest";
import { pickNextGroupPost, type PlanInput } from "../scheduler";
import { buildGroupPostText } from "@/lib/facebook/groupPostText";

const NOW = new Date("2026-11-28T18:00:00Z"); // 12:00 Chicago, Saturday
const H = 3_600_000;
const D = 24 * H;

const group = (id: string, over: Partial<PlanInput["groups"][number]> = {}) => ({
    id, frequency: "every_3_days", daysOfWeek: [], windowStart: 540, windowEnd: 1200, maxPerDay: 1, ...over,
});

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
    now: NOW,
    timezone: "America/Chicago",
    maxPostsPerDay: 20,
    maxPostsPerHour: 6,
    groups: [group("g1"), group("g2")],
    cars: [{ id: "c1", listedAt: new Date(NOW.getTime() - 5 * D) }, { id: "c2", listedAt: new Date(NOW.getTime() - D) }],
    excluded: new Set(),
    posts: [],
    failures: [],
    random: () => 0,
    ...over,
});

describe("pickNextGroupPost", () => {
    it("picks a never-shared pair, newest listing first, right now", () => {
        expect(pickNextGroupPost(input())).toEqual({ carId: "c2", groupId: "g1", plannedAt: NOW });
    });

    it("skips excluded, recently shared and recently failed pairs", () => {
        const r = pickNextGroupPost(
            input({
                excluded: new Set(["c2:g1"]),
                posts: [{ carId: "c2", groupId: "g2", postedAt: new Date(NOW.getTime() - 2 * D) }],
                failures: [{ carId: "c1", groupId: "g1", at: new Date(NOW.getTime() - H) }],
            })
        );
        expect(r).toMatchObject({ carId: "c1", groupId: "g2" });
    });

    it("respects the group's daily cap and the account caps", () => {
        const today = [{ carId: "c1", groupId: "g1", postedAt: new Date(NOW.getTime() - 2 * H) }];
        expect(pickNextGroupPost(input({ posts: today }))).toMatchObject({ groupId: "g2" });
        expect(pickNextGroupPost(input({ posts: today, maxPostsPerDay: 1 }))).toBeNull();
        const hour = Array.from({ length: 6 }, (_, i) => ({ carId: "x", groupId: `gx${i}`, postedAt: new Date(NOW.getTime() - (i + 1) * 60_000) }));
        expect(pickNextGroupPost(input({ posts: hour }))).toBeNull();
    });

    it("spaces posts by the hourly pace and adds jitter", () => {
        const recent = [{ carId: "c9", groupId: "g9", postedAt: new Date(NOW.getTime() - 2 * 60_000) }];
        const r = pickNextGroupPost(input({ posts: recent, random: () => 0.5 }));
        // 6/hour -> 10 min after the last post, + 2 min jitter.
        expect(r?.plannedAt.getTime()).toBe(NOW.getTime() - 2 * 60_000 + 10 * 60_000 + 2 * 60_000);
    });

    it("waits for the window and skips a window that is about to close", () => {
        const early = new Date("2026-11-28T13:00:00Z"); // 07:00 Chicago
        expect(pickNextGroupPost(input({ now: early }))?.plannedAt.toISOString()).toBe("2026-11-28T15:00:00.000Z");
        const late = new Date("2026-11-29T01:55:00Z"); // 19:55 Chicago, window ends 20:00
        expect(pickNextGroupPost(input({ now: late }))).toBeNull();
    });

    it("honours custom days of the week", () => {
        expect(pickNextGroupPost(input({ groups: [group("g1", { frequency: "custom", daysOfWeek: [1] })] }))).toBeNull();
        expect(pickNextGroupPost(input({ groups: [group("g1", { frequency: "custom", daysOfWeek: [6] })] }))).toMatchObject({ groupId: "g1" });
    });
});

describe("buildGroupPostText", () => {
    const car = {
        year: 2013, make: "Toyota", model: "Highlander", trim: null, price: 6000, vin: "5TDZK3EHXDS131148", mileage: 183212,
        titleStatus: "clean", description: null, descriptionAi: null, marketplaceUrl: "https://www.facebook.com/marketplace/item/1/",
    };

    it("uses the header lines when there is no description", () => {
        expect(buildGroupPostText(car)).toBe(
            "2013 Toyota Highlander - Clean Title\nPrice: $6,000\nVIN: 5TDZK3EHXDS131148\n183,212 miles\n\nhttps://www.facebook.com/marketplace/item/1/"
        );
    });

    it("prefers the saved description and shortens it", () => {
        const long = "Great SUV. ".repeat(200);
        const text = buildGroupPostText({ ...car, description: long });
        expect(text.endsWith("\n\nhttps://www.facebook.com/marketplace/item/1/")).toBe(true);
        expect(text.length).toBeLessThan(1000);
    });
});
