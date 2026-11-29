import { describe, expect, it } from "vitest";
import { planListingLinks } from "@/lib/facebook/listingLink";

const car = (id: string, title: string, status = "listed", fbListingId: string | null = null) => {
    const [year, make, ...model] = title.split(" ");
    return { id, year, make, model: model.join(" "), status, fbListingId };
};

describe("planListingLinks", () => {
    it("sets a missing link on a published car", () => {
        const plan = planListingLinks([{ listingId: "111", title: "2015 Mercedes-Benz GLK350 · 98K miles" }], [car("a", "2015 Mercedes-Benz GLK350")]);
        expect(plan.changes).toEqual([{ carId: "a", listingId: "111", previous: null }]);
    });
    it("keeps a right link and replaces a wrong one", () => {
        const listings = [{ listingId: "111", title: "2015 Mercedes-Benz GLK350" }, { listingId: "222", title: "2014 Honda Accord EX" }];
        expect(planListingLinks(listings, [car("a", "2015 Mercedes-Benz GLK350", "listed", "111")])).toMatchObject({ changes: [], verified: ["a"] });
        expect(planListingLinks(listings, [car("a", "2015 Mercedes-Benz GLK350", "listed", "222")]).changes).toEqual([{ carId: "a", listingId: "111", previous: "222" }]);
        expect(planListingLinks(listings, [car("a", "2015 Mercedes-Benz GLK350", "listed", "999")]).changes).toEqual([{ carId: "a", listingId: "111", previous: "999" }]);
    });
    it("leaves unpublished cars and links of other cars alone", () => {
        const cars = [car("b", "2014 Honda Accord", "new"), car("c", "2018 Ford Focus"), car("d", "2016 Ford Explorer", "sold", "333")];
        const plan = planListingLinks([{ listingId: "222", title: "2014 Honda Accord EX" }, { listingId: "333", title: "2018 Ford Focus SE" }], cars);
        expect(plan.changes).toEqual([]);
    });
    it("no change when two listings match or the cars are twins", () => {
        const two = planListingLinks([{ listingId: "1", title: "2018 Ford Focus" }, { listingId: "2", title: "2018 Ford Focus SE" }], [car("c", "2018 Ford Focus", "listed", "9")]);
        expect(two).toMatchObject({ changes: [], unsure: ["c"] });
        const twins = planListingLinks([{ listingId: "1", title: "2018 Ford Focus" }], [car("c", "2018 Ford Focus"), car("d", "2018 Ford Focus")]);
        expect(twins.changes).toEqual([]);
    });
});
