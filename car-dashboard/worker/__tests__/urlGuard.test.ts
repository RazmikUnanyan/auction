import { describe, expect, it } from "vitest";
import { classifyUrl, mayNavigate, type GuardContext } from "../urlGuard";

const ctx = (jobType: GuardContext["jobType"]): GuardContext => ({ jobType, ownListingIds: ["111"], enabledGroupFbIds: ["555", "cars.houston"] });

describe("URL guard", () => {
    it("publish: only the vehicle form, own items and Your listings", () => {
        const c = ctx("marketplace_publish");
        expect(classifyUrl("https://www.facebook.com/marketplace/create/vehicle", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/marketplace/create/vehicle/", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/marketplace/you/selling", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/marketplace/item/111", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/marketplace/item/222", c)).toBe("forbidden");
        expect(classifyUrl("https://www.facebook.com/marketplace/create/item", c)).toBe("forbidden");
        expect(classifyUrl("https://www.facebook.com/groups/555", c)).toBe("forbidden");
        // Only after the bot clicked Publish may Facebook show the new listing.
        expect(classifyUrl("https://www.facebook.com/marketplace/item/999", { ...c, allowNewListing: true })).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/marketplace/category/vehicles", { ...c, allowNewListing: true })).toBe("forbidden");
        expect(classifyUrl("https://www.facebook.com/marketplace/item/999", { ...ctx("marketplace_update"), allowNewListing: true })).toBe("forbidden");
    });

    it("group_post: only enabled groups (and their subpaths)", () => {
        const c = ctx("group_post");
        expect(classifyUrl("https://www.facebook.com/groups/555", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/groups/555/", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/groups/cars.houston/posts/9", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/groups/666", c)).toBe("forbidden");
        expect(classifyUrl("https://www.facebook.com/groups/joins", c)).toBe("forbidden");
        expect(classifyUrl("https://www.facebook.com/messages/t/123", c)).toBe("forbidden");
    });

    it("sync_groups: only the joined-groups list", () => {
        const c = ctx("sync_groups");
        expect(classifyUrl("https://www.facebook.com/groups/joins", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/groups/joins/?nav_source=tab", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/groups/555", c)).toBe("forbidden");
    });

    it("find_listings: only Your listings", () => {
        const c = ctx("find_listings");
        expect(classifyUrl("https://www.facebook.com/marketplace/you/selling", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/marketplace/item/123/", c)).toBe("forbidden");
        expect(classifyUrl("https://www.facebook.com/marketplace/create/vehicle", c)).toBe("forbidden");
    });

    it("never allows the feed, profiles, messages or friends for bot jobs", () => {
        for (const t of ["marketplace_publish", "marketplace_update", "group_post", "sync_groups", "find_listings"] as const) {
            for (const u of ["https://www.facebook.com/", "https://www.facebook.com/me", "https://www.facebook.com/friends", "https://www.facebook.com/messages", "https://www.facebook.com/settings"]) {
                expect(classifyUrl(u, ctx(t))).toBe("forbidden");
            }
        }
    });

    it("recognises login and checkpoint pages", () => {
        const c = ctx("group_post");
        expect(classifyUrl("https://www.facebook.com/login", c)).toBe("login");
        expect(classifyUrl("https://www.facebook.com/login.php?next=x", c)).toBe("login");
        expect(classifyUrl("https://www.facebook.com/checkpoint/1501092823525282/?next=x", c)).toBe("checkpoint");
        expect(classifyUrl("https://www.facebook.com/two_step_verification/two_factor/", c)).toBe("checkpoint");
    });

    it("rejects other hosts, http, credentials and garbage", () => {
        const c = ctx("marketplace_publish");
        expect(classifyUrl("https://evil.com/marketplace/create/vehicle", c)).toBe("forbidden");
        expect(classifyUrl("https://facebook.com.evil.com/marketplace/create/vehicle", c)).toBe("forbidden");
        expect(classifyUrl("http://www.facebook.com/marketplace/create/vehicle", c)).toBe("forbidden");
        expect(classifyUrl("https://user:pw@www.facebook.com/marketplace/create/vehicle", c)).toBe("forbidden");
        expect(classifyUrl("not a url", c)).toBe("forbidden");
        expect(classifyUrl("about:blank", c)).toBe("allowed");
    });

    it("connect_account: the worker itself only opens login and home", () => {
        const c = ctx("connect_account");
        expect(classifyUrl("https://www.facebook.com/login", c)).toBe("login");
        expect(classifyUrl("https://www.facebook.com/", c)).toBe("allowed");
        expect(classifyUrl("https://www.facebook.com/marketplace/create/vehicle", c)).toBe("forbidden");
    });

    it("only connect_account may open the login page itself", () => {
        expect(mayNavigate("https://www.facebook.com/login", ctx("connect_account"))).toBe(true);
        expect(mayNavigate("https://www.facebook.com/", ctx("connect_account"))).toBe(true);
        expect(mayNavigate("https://www.facebook.com/marketplace/create/vehicle", ctx("connect_account"))).toBe(false);
        expect(mayNavigate("https://www.facebook.com/checkpoint/123", ctx("connect_account"))).toBe(false);
        expect(mayNavigate("https://www.facebook.com/login", ctx("marketplace_publish"))).toBe(false);
        expect(mayNavigate("https://www.facebook.com/login", ctx("group_post"))).toBe(false);
    });
});
