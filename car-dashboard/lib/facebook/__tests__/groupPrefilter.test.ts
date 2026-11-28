import { describe, expect, it } from "vitest";
import { groupNameHash, prefilterGroup } from "../groupPrefilter";

describe("group prefilter", () => {
    it("car sale groups are high / car_sales", () => {
        for (const name of ["Houston Cars For Sale", "Used Trucks Buy & Sell TX", "Carros en venta Houston", "Autos usados - compra y venta", "Продажа авто Хьюстон"]) {
            expect(prefilterGroup(name, null)?.category, name).toBe("car_sales");
            expect(prefilterGroup(name, null)?.relevance, name).toBe("high");
        }
    });

    it("detects the user's city", () => {
        expect(prefilterGroup("Houston Cars For Sale", "Houston")?.location).toBe("Houston");
        expect(prefilterGroup("Buy Sell Trade Katy", "Katy")).toMatchObject({ relevance: "high", category: "local_buy_sell", location: "Katy" });
        expect(prefilterGroup("Compra y venta San José", "San Jose")).toMatchObject({ category: "local_buy_sell" });
    });

    it("a buy & sell group elsewhere is left to the AI", () => {
        expect(prefilterGroup("Buy Sell Trade Dallas", "Houston")).toBeNull();
    });

    it("obvious unrelated topics are low", () => {
        expect(prefilterGroup("Keto Recipes for Beginners", "Houston")).toMatchObject({ relevance: "low", category: "unrelated" });
        expect(prefilterGroup("Minecraft builders", null)?.relevance).toBe("low");
    });

    it("ambiguous names are left to the AI", () => {
        expect(prefilterGroup("Mustang Owners of Texas", "Houston")).toBeNull();
        expect(prefilterGroup("Katy Moms", "Houston")).toBeNull();
        expect(prefilterGroup("Cartoon lovers", null)).toBeNull();
        // a vehicle word wins over an "unrelated" word
        expect(prefilterGroup("Car photography", null)).toBeNull();
    });

    it("name hash ignores case and outer spaces", () => {
        expect(groupNameHash(" Houston Cars ")).toBe(groupNameHash("houston cars"));
        expect(groupNameHash("Houston Cars")).not.toBe(groupNameHash("Houston Trucks"));
    });
});
