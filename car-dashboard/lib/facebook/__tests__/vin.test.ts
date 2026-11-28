import { describe, expect, it } from "vitest";
import { checkVin, computeCheckDigit, normalizeVin } from "@/lib/facebook/vin";
import { vinSchema } from "@/lib/facebook/schemas";

describe("VIN validation", () => {
    it("accepts a VIN with a correct check digit", () => {
        expect(checkVin("1HGCM82633A004352")).toEqual({ ok: true, vin: "1HGCM82633A004352", checkDigitOk: true });
        expect(computeCheckDigit("1M8GDM9AXKP042788")).toBe("X");
    });

    it("normalises case, spaces and dashes", () => {
        expect(normalizeVin(" 1hgcm8-2633a 004352 ")).toBe("1HGCM82633A004352");
    });

    it("flags a wrong check digit without rejecting the VIN", () => {
        expect(checkVin("1HGCM82634A004352")).toMatchObject({ ok: true, checkDigitOk: false });
    });

    it("rejects wrong length and forbidden letters", () => {
        expect(checkVin("1HGCM82633A00435")).toMatchObject({ ok: false, reason: "length" });
        expect(checkVin("1HGCM82633A00435O")).toMatchObject({ ok: false, reason: "characters" });
    });

    it("server schema enforces the same pattern", () => {
        expect(vinSchema.safeParse("1hgcm82633a004352").success).toBe(true);
        expect(vinSchema.safeParse("IHGCM82633A004352").success).toBe(false);
    });
});
