import { describe, expect, it } from "vitest";
import { bestOptionIndex, findMatchingListing, listingIdFromHref, parsePrice, pruneAriaSnapshot } from "../marketplace/match";

describe("dropdown option matching", () => {
    const bodies = ["Coupe", "Truck", "Sedan", "Hatchback", "SUV", "Convertible", "Wagon", "Minivan", "Small Car", "Other"];
    it("exact, substring and word overlap", () => {
        expect(bodies[bestOptionIndex(bodies, "SUV")]).toBe("SUV");
        expect(bodies[bestOptionIndex(bodies, "4dr Sedan")]).toBe("Sedan");
        expect(bestOptionIndex(["2014", "2013", "2012"], "2013")).toBe(1);
        expect(bestOptionIndex(["Car/Truck", "Motorcycle", "Boat"], "Car/Truck")).toBe(0);
    });
    it("refuses weak matches", () => {
        expect(bestOptionIndex(bodies, "Spaceship")).toBe(-1);
        expect(bestOptionIndex(bodies, "")).toBe(-1);
    });
});

describe("idempotency: matching an existing listing", () => {
    const listings = [
        { listingId: "111", title: "2013 Toyota Highlander", price: 12500 },
        { listingId: "222", title: "2018 Ford Focus SE", price: 9000 },
    ];
    it("matches year + make + model word + price", () => {
        expect(findMatchingListing(listings, { year: 2013, make: "Toyota", model: "Highlander Hybrid", price: 12500 })).toBe("111");
        expect(findMatchingListing(listings, { year: 2018, make: "FORD", model: "Focus", price: 9000 })).toBe("222");
    });
    it("no match on another price, model or missing data", () => {
        expect(findMatchingListing(listings, { year: 2013, make: "Toyota", model: "Highlander", price: 12000 })).toBeNull();
        expect(findMatchingListing(listings, { year: 2013, make: "Toyota", model: "Camry", price: 12500 })).toBeNull();
        expect(findMatchingListing(listings, { year: null, make: "Toyota", model: "Highlander", price: 12500 })).toBeNull();
    });
});

describe("selling page parsing", () => {
    it("listing ids from links", () => {
        expect(listingIdFromHref("https://www.facebook.com/marketplace/item/1234567890/")).toBe("1234567890");
        expect(listingIdFromHref("/marketplace/edit/?listing_id=98765432")).toBe("98765432");
        expect(listingIdFromHref("/marketplace/you/selling")).toBeNull();
    });
    it("prices", () => {
        expect(parsePrice("Edit price for 2013 Toyota, currently $12,500.00")).toBe(12500);
        expect(parsePrice("$9,625")).toBe(9625);
        expect(parsePrice("Free")).toBeNull();
    });
});

describe("aria snapshot pruning", () => {
    it("keeps interactive nodes only and truncates text", () => {
        const yaml = [
            "- main:",
            '  - heading "Vehicle for sale" [level=1]',
            '  - textbox "Price"',
            '  - combobox "Year"',
            "  - text: Some long help text",
            `  - button "${"x".repeat(100)}"`,
        ].join("\n");
        const out = pruneAriaSnapshot(yaml);
        expect(out).toContain('textbox "Price"');
        expect(out).toContain('combobox "Year"');
        expect(out).not.toContain("heading");
        expect(out).not.toContain("help text");
        expect(out).toContain("…");
    });
});
