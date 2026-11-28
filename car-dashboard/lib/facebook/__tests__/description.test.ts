import { describe, expect, it } from "vitest";
import { buildDescriptionInput, descriptionInputHash } from "@/lib/facebook/description";

const base = {
    year: 2017, make: "Nissan", model: "Pathfinder", trim: "S", body: null, engine: "3.5L 6-cyl V",
    drivetrain: null, fuel: "Gasoline", transmission: "CVT", price: 6750, mileage: 93869, city: "Houston",
    condition: "good", exteriorColor: "Black", interiorColor: null, titleStatus: "clean", notes: "  New tires  ",
};

describe("AI description input", () => {
    it("keeps only non-empty fields with short keys", () => {
        const input = buildDescriptionInput(base);
        expect(input).toEqual({
            y: 2017, mk: "Nissan", md: "Pathfinder", tr: "S", en: "3.5L 6-cyl V", fu: "Gasoline", tx: "CVT",
            usd: 6750, mi: 93869, loc: "Houston", cond: "good", ext: "Black", title: "clean", notes: "New tires",
        });
    });

    it("hash is stable for unchanged data and changes with any field", () => {
        const h = descriptionInputHash(buildDescriptionInput(base));
        expect(descriptionInputHash(buildDescriptionInput({ ...base }))).toBe(h);
        expect(descriptionInputHash(buildDescriptionInput({ ...base, price: 6500 }))).not.toBe(h);
        expect(descriptionInputHash(buildDescriptionInput({ ...base, notes: "New tires, one owner" }))).not.toBe(h);
    });
});
