// FbCar fields -> Facebook Marketplace "Vehicle for sale" form fields.
//
// Mirrors the extension's mapping (auction-to-marketplace/content-scripts/
// fb-field-mappings.js: FIELD_LABELS, BODY_STYLE_MAP, FUEL_TYPE_MAP,
// TRANSMISSION_MAP, mapValue). Those are global-scope content scripts, not
// modules, so they can't be imported; keep the two in sync when Facebook
// renames a label or an option. Used by the pre-flight sheet (app) and the
// publish handler (lib/facebook/bot). Pure, no imports beyond types.

export const FIELD_LABELS = {
    vehicleType: "Vehicle type",
    year: "Year",
    make: "Make",
    model: "Model",
    mileage: "Mileage",
    price: "Price",
    location: "Location",
    bodyStyle: "Body style",
    exteriorColor: "Exterior color",
    interiorColor: "Interior color",
    vehicleCondition: "Vehicle condition",
    fuelType: "Fuel type",
    transmission: "Transmission",
    description: "Description",
    cleanTitle: "This vehicle has a clean title",
} as const;

export type MarketplaceFieldKey = keyof typeof FIELD_LABELS;

const BODY_STYLE_MAP: Record<string, string> = {
    suv: "SUV", "sport utility": "SUV", "sport utility vehicle": "SUV", crossover: "SUV",
    pickup: "Truck", "pickup truck": "Truck", truck: "Truck",
    convertible: "Convertible", cabriolet: "Convertible",
    hatchback: "Hatchback", liftback: "Hatchback",
    minivan: "Minivan", van: "Minivan",
    wagon: "Wagon", coupe: "Coupe", "2dr": "Coupe",
    sedan: "Sedan", saloon: "Sedan", "4dr": "Sedan",
};

const FUEL_TYPE_MAP: Record<string, string> = {
    hybrid: "Hybrid", electric: "Electric", ev: "Electric", diesel: "Diesel",
    "flex fuel": "Flex", flex: "Flex", ffv: "Flex", gasoline: "Gasoline", gas: "Gasoline",
};

const TRANSMISSION_MAP: Record<string, string> = {
    manual: "Manual", standard: "Manual", stick: "Manual",
    automatic: "Automatic", auto: "Automatic", cvt: "Automatic",
};

const CONDITION_MAP: Record<string, string> = {
    excellent: "Excellent", very_good: "Very good", good: "Good", fair: "Fair", poor: "Poor",
};

// Exact whole-string match first, then any dictionary key contained in the value.
export function mapValue(raw: string | null | undefined, dict: Record<string, string>): string {
    const s = (raw ?? "").toLowerCase().trim();
    if (!s) return "";
    if (dict[s]) return dict[s];
    const key = Object.keys(dict).find((k) => s.includes(k));
    return key ? dict[key] : "";
}

export const normalizeBodyStyle = (raw: string | null | undefined) => mapValue(raw, BODY_STYLE_MAP);
export const normalizeFuelType = (raw: string | null | undefined) => mapValue(raw, FUEL_TYPE_MAP);
export const normalizeTransmission = (raw: string | null | undefined) => mapValue(raw, TRANSMISSION_MAP);

export type MappableCar = {
    year: number | null;
    make: string | null;
    model: string | null;
    trim: string | null;
    body: string | null;
    fuel: string | null;
    transmission: string | null;
    price: number | null;
    mileage: number | null;
    zip: string | null;
    city: string | null;
    condition: string | null;
    exteriorColor: string | null;
    interiorColor: string | null;
    titleStatus: string | null;
    description: string | null;
    photoCount: number;
};

export type MarketplaceField = {
    key: MarketplaceFieldKey | "photos";
    label: string;
    value: string;
    required: boolean;
};

// Everything the bot will type, in form order. `value === ""` on a required
// field blocks the publish button in the pre-flight sheet.
export function toMarketplaceFields(car: MappableCar): MarketplaceField[] {
    const f = (key: MarketplaceFieldKey, value: string | number | null | undefined, required = false): MarketplaceField => ({
        key,
        label: FIELD_LABELS[key],
        value: value === null || value === undefined ? "" : String(value),
        required,
    });
    return [
        { key: "photos", label: "Photos", value: car.photoCount > 0 ? String(car.photoCount) : "", required: true },
        f("vehicleType", "Car/Truck", true),
        f("location", car.zip ?? car.city, true),
        f("year", car.year, true),
        f("make", car.make, true),
        f("model", [car.model, car.trim].filter(Boolean).join(" ") || null, true),
        f("mileage", car.mileage, true),
        f("price", car.price, true),
        f("bodyStyle", normalizeBodyStyle(car.body) || car.body),
        f("exteriorColor", car.exteriorColor),
        f("interiorColor", car.interiorColor),
        f("vehicleCondition", car.condition ? CONDITION_MAP[car.condition] ?? "" : ""),
        f("fuelType", normalizeFuelType(car.fuel) || car.fuel),
        f("transmission", normalizeTransmission(car.transmission) || car.transmission),
        // A legal statement: only checked when the user explicitly chose "clean".
        f("cleanTitle", car.titleStatus === "clean" ? "Yes" : "No"),
        f("description", car.description, true),
    ];
}

export function missingRequired(fields: MarketplaceField[]): MarketplaceField[] {
    return fields.filter((x) => x.required && !x.value);
}
