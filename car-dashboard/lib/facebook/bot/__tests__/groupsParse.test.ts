import { describe, expect, it } from "vitest";
import { groupIdFromHref, parseGroupLinks } from "../groupsParse";

describe("groups page parsing", () => {
    it("extracts ids from group URLs only", () => {
        expect(groupIdFromHref("https://www.facebook.com/groups/123456789/")).toBe("123456789");
        expect(groupIdFromHref("/groups/houston.cars/")).toBe("houston.cars");
        expect(groupIdFromHref("https://www.facebook.com/groups/joins/")).toBeNull();
        expect(groupIdFromHref("https://www.facebook.com/groups/feed/")).toBeNull();
        expect(groupIdFromHref("https://www.facebook.com/groups/123/posts/456")).toBeNull();
        expect(groupIdFromHref("https://evil.com/groups/123/")).toBeNull();
        expect(groupIdFromHref("https://www.facebook.com/marketplace/item/1")).toBeNull();
    });

    it("dedupes cards and skips button texts", () => {
        const groups = parseGroupLinks([
            { href: "https://www.facebook.com/groups/111/", text: "View group" },
            { href: "https://www.facebook.com/groups/111/", text: "Houston Cars For Sale\nLast active 2 hours ago" },
            { href: "https://www.facebook.com/groups/222/", text: "Katy Buy Sell Trade" },
            { href: "https://www.facebook.com/groups/222/?ref=x", text: "View group" },
            { href: "https://www.facebook.com/groups/333/", text: "View group" },
            { href: "https://www.facebook.com/groups/discover/", text: "Discover" },
        ]);
        expect(groups).toEqual([
            { fbId: "111", name: "Houston Cars For Sale", url: "https://www.facebook.com/groups/111/" },
            { fbId: "222", name: "Katy Buy Sell Trade", url: "https://www.facebook.com/groups/222/" },
        ]);
    });
});
