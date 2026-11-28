// VIN validation shared by the browser (instant feedback in the Add car drawer)
// and the server (API input validation). Pure functions, no imports.
//
// The check digit (position 9) is mandatory for North American VINs only, so a
// mismatch is reported separately: the UI warns, but the user may still save.

const TRANSLITERATION: Record<string, number> = {
    A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
    J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
    S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

export const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

export function normalizeVin(raw: string): string {
    return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function computeCheckDigit(vin: string): string | null {
    if (!VIN_PATTERN.test(vin)) return null;
    let sum = 0;
    for (let i = 0; i < 17; i++) {
        const ch = vin[i];
        const value = /\d/.test(ch) ? Number(ch) : TRANSLITERATION[ch];
        if (value === undefined) return null;
        sum += value * WEIGHTS[i];
    }
    const rem = sum % 11;
    return rem === 10 ? "X" : String(rem);
}

export type VinCheck =
    | { ok: true; vin: string; checkDigitOk: boolean }
    | { ok: false; vin: string; reason: "length" | "characters" };

export function checkVin(raw: string): VinCheck {
    const vin = normalizeVin(raw);
    if (vin.length !== 17) return { ok: false, vin, reason: "length" };
    if (!VIN_PATTERN.test(vin)) return { ok: false, vin, reason: "characters" };
    return { ok: true, vin, checkDigitOk: computeCheckDigit(vin) === vin[8] };
}
