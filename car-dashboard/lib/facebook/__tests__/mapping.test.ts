import { describe, expect, it } from "vitest";
import { missingRequired, normalizeBodyStyle, normalizeFuelType, normalizeTransmission, toMarketplaceFields, type MappableCar } from "@/lib/facebook/marketplaceMapping";
import { mapVpicRow } from "@/lib/facebook/vpic";

const car: MappableCar = {
    year: 2019, make: "Toyota", model: "Camry", trim: "SE", body: "Sedan/Saloon", fuel: "Gasoline",
    transmission: "8-speed Automatic", price: 18500, mileage: 41000, zip: "77002", city: null,
    condition: "very_good", exteriorColor: "White", interiorColor: "Black", titleStatus: "rebuilt",
    description: "Clean, well kept.", photoCount: 8,
};

describe("Marketplace mapping (mirror of the extension)", () => {
    it("normalises vPIC / auction wording to Marketplace options", () => {
        expect(normalizeBodyStyle("Sport Utility Vehicle (SUV)/Multi-Purpose Vehicle (MPV)")).toBe("SUV");
        expect(normalizeBodyStyle("Pickup")).toBe("Truck");
        expect(normalizeFuelType("Flexible Fuel Vehicle (FFV)")).toBe("Flex");
        expect(normalizeTransmission("Continuously Variable Transmission (CVT)")).toBe("Automatic");
    });

    it("builds every field and only checks clean title when the user chose clean", () => {
        const fields = toMarketplaceFields(car);
        const get = (k: string) => fields.find((f) => f.key === k)?.value;
        expect(get("bodyStyle")).toBe("Sedan");
        expect(get("vehicleCondition")).toBe("Very good");
        expect(get("model")).toBe("Camry SE");
        expect(get("cleanTitle")).toBe("No");
        expect(toMarketplaceFields({ ...car, titleStatus: "clean" }).find((f) => f.key === "cleanTitle")?.value).toBe("Yes");
        expect(missingRequired(fields)).toEqual([]);
    });

    it("reports missing required fields", () => {
        const missing = missingRequired(toMarketplaceFields({ ...car, price: null, photoCount: 0, zip: null }));
        expect(missing.map((f) => f.key).sort()).toEqual(["location", "photos", "price"]);
    });
});

describe("vPIC row mapping", () => {
    it("maps and cleans the fields the form uses", () => {
        expect(
            mapVpicRow({
                ModelYear: "2017", Make: "NISSAN", Model: "Pathfinder", Trim: "S", BodyClass: "Sport Utility Vehicle (SUV)/Multi-Purpose Vehicle (MPV)",
                DisplacementL: "3.5", EngineCylinders: "6", EngineConfiguration: "V-Shaped", DriveType: "4WD/4-Wheel Drive/4x4",
                FuelTypePrimary: "Gasoline", TransmissionStyle: "Continuously Variable Transmission (CVT)", TransmissionSpeeds: "",
            })
        ).toEqual({
            year: 2017, make: "Nissan", model: "Pathfinder", trim: "S", body: "Sport Utility Vehicle (SUV)/Multi-Purpose Vehicle (MPV)",
            engine: "3.5L 6-cyl V", drivetrain: "4WD/4-Wheel Drive/4x4", fuel: "Gasoline", transmission: "Continuously Variable Transmission (CVT)",
        });
        expect(mapVpicRow({ Make: "BMW" }).make).toBe("BMW");
        expect(mapVpicRow({ Make: "LAND ROVER" }).make).toBe("Land Rover");
        expect(mapVpicRow({}).year).toBeNull();
    });
});
