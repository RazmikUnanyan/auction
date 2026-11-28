import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

// NHTSA vPIC VIN decode, cached forever in FbVinCache (vPIC is free but slow).
// Only the fields the module uses are kept, already normalised for the form.

export type DecodedVin = {
    year: number | null;
    make: string | null;
    model: string | null;
    trim: string | null;
    body: string | null;
    engine: string | null;
    drivetrain: string | null;
    fuel: string | null;
    transmission: string | null;
};

type VpicRow = Record<string, string | null | undefined>;

function clean(v: string | null | undefined): string | null {
    const s = (v ?? "").trim();
    if (!s || s === "Not Applicable" || s === "0") return null;
    return s;
}

// vPIC returns makes in capitals ("NISSAN"); keep short brand acronyms as-is.
function titleCase(s: string | null): string | null {
    if (!s) return null;
    if (s !== s.toUpperCase()) return s;
    return s
        .toLowerCase()
        .split(/(\s|-)/)
        .map((w) => (w.length <= 3 && /^(bmw|gmc|ram|kia|mg|vw)$/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
        .join("");
}

export function mapVpicRow(r: VpicRow): DecodedVin {
    const year = Number(clean(r.ModelYear));
    const displacement = clean(r.DisplacementL);
    const cylinders = clean(r.EngineCylinders);
    const engineParts = [
        displacement ? `${Number(displacement).toFixed(1)}L` : null,
        cylinders ? `${cylinders}-cyl` : null,
        clean(r.EngineConfiguration) === "V-Shaped" ? "V" : null,
    ].filter(Boolean);
    const transmissionStyle = clean(r.TransmissionStyle);
    const speeds = clean(r.TransmissionSpeeds);
    return {
        year: Number.isFinite(year) && year > 1900 ? year : null,
        make: titleCase(clean(r.Make)),
        model: clean(r.Model),
        trim: clean(r.Trim) ?? clean(r.Series),
        body: clean(r.BodyClass),
        engine: engineParts.length ? engineParts.join(" ") : null,
        drivetrain: clean(r.DriveType),
        fuel: clean(r.FuelTypePrimary),
        transmission: transmissionStyle ? [speeds ? `${speeds}-speed` : null, transmissionStyle].filter(Boolean).join(" ") : null,
    };
}

export class VinDecodeError extends Error {}

export async function decodeVin(vin: string): Promise<{ decoded: DecodedVin; cached: boolean }> {
    const hit = await prisma.fbVinCache.findUnique({ where: { vin } });
    if (hit) return { decoded: hit.decoded as DecodedVin, cached: true };

    let rows: VpicRow[];
    try {
        const resp = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${encodeURIComponent(vin)}?format=json`, {
            signal: AbortSignal.timeout(12_000),
            cache: "no-store",
        });
        if (!resp.ok) throw new VinDecodeError(`vPIC HTTP ${resp.status}`);
        const json = (await resp.json()) as { Results?: VpicRow[] };
        rows = json.Results ?? [];
    } catch (e) {
        if (e instanceof VinDecodeError) throw e;
        throw new VinDecodeError(e instanceof Error ? e.message : "vPIC request failed");
    }

    const decoded = mapVpicRow(rows[0] ?? {});
    // Don't cache a decode that found nothing: NHTSA may simply not know the VIN yet.
    if (decoded.make || decoded.model || decoded.year) {
        await prisma.fbVinCache.upsert({
            where: { vin },
            update: {},
            create: { vin, decoded: decoded as unknown as Prisma.InputJsonValue },
        });
    }
    return { decoded, cached: false };
}
