import { describe, expect, it } from "vitest";
import { planListingLinks } from "@/lib/facebook/listingLink";

const car = (id: string, title: string, status = "listed", fbListingId: string | null = null) => {
    const [year, make, ...model] = title.split(" ");
    return { id, year, make, model: model.join(" "), status, fbListingId };
};

describe("planListingLinks", () => {
    it("links a published car without a link", () => {
        const plan = planListingLinks([{ listingId: "111", title: "2015 Mercedes-Benz GLK350 · 98K miles" }], [car("a", "2015 Mercedes-Benz GLK350")]);
        expect(plan.links).toEqual([{ carId: "a", listingId: "111" }]);
    });
    it("never overwrites, reuses or links unpublished cars", () => {
        const cars = [car("a", "2015 Mercedes-Benz GLK350", "listed", "999"), car("b", "2014 Honda Accord", "new"), car("c", "2018 Ford Focus")];
        const plan = planListingLinks(
            [
                { listingId: "111", title: "2015 Mercedes-Benz GLK350" },
                { listingId: "222", title: "2014 Honda Accord EX" },
                { listingId: "999", title: "2018 Ford Focus SE" },
            ],
            cars
        );
        expect(plan.links).toEqual([]);
    });
    it("skips a car matched by two listings and identical cars", () => {
        const twoListings = planListingLinks([{ listingId: "1", title: "2018 Ford Focus" }, { listingId: "2", title: "2018 Ford Focus SE" }], [car("c", "2018 Ford Focus")]);
        expect(twoListings.links).toEqual([]);
        expect(twoListings.ambiguous).toBe(1);
        const twins = planListingLinks([{ listingId: "1", title: "2018 Ford Focus" }], [car("c", "2018 Ford Focus"), car("d", "2018 Ford Focus")]);
        expect(twins.links).toEqual([]);
    });
});
