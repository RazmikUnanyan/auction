import type { FbCarDto } from "@/lib/facebook/cars";
import type { DecodedVin } from "@/lib/facebook/vpic";

// Form state of the car editor: every input is a string; converted to the
// API payload (numbers / nulls) on save.

export const TEXT_KEYS = ["make", "model", "trim", "body", "engine", "drivetrain", "fuel", "transmission", "zip", "city", "notes"] as const;
export const NUMBER_KEYS = ["year", "price", "mileage"] as const;
export const ENUM_KEYS = ["condition", "exteriorColor", "interiorColor", "titleStatus"] as const;

type Key = (typeof TEXT_KEYS)[number] | (typeof NUMBER_KEYS)[number] | (typeof ENUM_KEYS)[number];
export type CarFormValues = Record<Key, string>;

export function emptyForm(): CarFormValues {
    const out = {} as CarFormValues;
    for (const k of [...TEXT_KEYS, ...NUMBER_KEYS, ...ENUM_KEYS]) out[k] = "";
    return out;
}

export function formFromCar(car: Pick<FbCarDto, Key>): CarFormValues {
    const out = emptyForm();
    for (const k of Object.keys(out) as Key[]) {
        const v = car[k];
        out[k] = v === null || v === undefined ? "" : String(v);
    }
    return out;
}

export function formFromDecoded(decoded: DecodedVin | null, defaults: { zip: string; city: string; condition: string }): CarFormValues {
    const out = emptyForm();
    if (decoded) {
        for (const k of ["make", "model", "trim", "body", "engine", "drivetrain", "fuel", "transmission"] as const) out[k] = decoded[k] ?? "";
        out.year = decoded.year ? String(decoded.year) : "";
    }
    out.zip = defaults.zip;
    out.city = defaults.city;
    out.condition = defaults.condition;
    return out;
}

export type CarPayload = Record<Key, string | number | null>;

export function toPayload(v: CarFormValues): CarPayload {
    const out = {} as CarPayload;
    for (const k of TEXT_KEYS) out[k] = v[k].trim() || null;
    for (const k of ENUM_KEYS) out[k] = v[k] || null;
    for (const k of NUMBER_KEYS) {
        const n = Number(v[k].replace(/[^\d]/g, ""));
        out[k] = v[k].trim() && Number.isFinite(n) ? n : null;
    }
    return out;
}

export function isDirty(a: CarFormValues, b: CarFormValues): boolean {
    return (Object.keys(a) as Key[]).some((k) => a[k] !== b[k]);
}
