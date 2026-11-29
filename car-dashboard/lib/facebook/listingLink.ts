// Matching Marketplace listings to the cars of My Cars by title (pure, no DB).
// The title Facebook builds from the vehicle form is "<year> <make> <model>…",
// so a listing matches a car when its title contains the car's year, make and
// every word of its model — in any order, with any extras.

export type MatchableCar = { id: string; year: string | null; make: string | null; model: string | null; status: string };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const SHAREABLE = new Set(["listed", "testing"]);

// The car id only when the match is unambiguous. Two identical cars (two
// Camrys) are ambiguous; published cars (listed/testing) win over the rest,
// since buyers can't see unpublished ones.
export function matchCarByTitle(title: string, cars: readonly MatchableCar[]): { carId: string | null; ambiguous: boolean } {
    const words = new Set(norm(title).split(" ").filter(Boolean));
    const hits = cars.filter((c) => {
        if (!c.year || !c.make || !c.model) return false;
        return norm(`${c.year} ${c.make} ${c.model}`).split(" ").filter(Boolean).every((w) => words.has(w));
    });
    const listed = hits.filter((c) => SHAREABLE.has(c.status));
    const pool = listed.length ? listed : hits;
    if (pool.length === 1) return { carId: pool[0].id, ambiguous: false };
    return { carId: null, ambiguous: pool.length > 1 };
}

export type LinkableCar = MatchableCar & { fbListingId: string | null };
export type FoundListing = { listingId: string; title: string };
export type LinkChange = { carId: string; listingId: string; previous: string | null };

// Which listing link to save on which published car (listed / testing), read
// from the seller's own listings:
// - the car's listing is the one listing whose title matches only this car;
// - a saved link that is one of those matching listings is right and kept;
// - a missing link, or one pointing elsewhere (another car's listing, a
//   deleted listing, a typo), is set / replaced by the single matching listing;
// - when no listing or two listings match (relisted, twin cars) the car is left
//   as it is: better no change than the wrong link;
// - a link saved on any other car is never taken over.
export function planListingLinks(
    listings: readonly FoundListing[],
    cars: readonly LinkableCar[]
): { changes: LinkChange[]; verified: string[]; unsure: string[] } {
    const matches = new Map<string, string[]>();
    for (const l of listings) {
        const { carId } = matchCarByTitle(l.title, cars);
        if (carId) matches.set(carId, [...(matches.get(carId) ?? []), l.listingId]);
    }
    const changes: LinkChange[] = [];
    const verified: string[] = [];
    const unsure: string[] = [];
    for (const car of cars) {
        if (!SHAREABLE.has(car.status)) continue;
        const ids = matches.get(car.id) ?? [];
        if (car.fbListingId && ids.includes(car.fbListingId)) {
            verified.push(car.id);
            continue;
        }
        const takenElsewhere = (id: string) => cars.some((c) => c.id !== car.id && c.fbListingId === id && !(changes.some((x) => x.carId === c.id)));
        if (ids.length === 1 && !takenElsewhere(ids[0])) changes.push({ carId: car.id, listingId: ids[0], previous: car.fbListingId });
        else unsure.push(car.id);
    }
    return { changes, verified, unsure };
}
