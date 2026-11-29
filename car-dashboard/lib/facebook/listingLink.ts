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

// Which listing link to save on which car. Only published cars (listed /
// testing) that have no link yet get one; a link already saved on any car is
// never reused or overwritten. A car that two listings match (relisted, a
// duplicate) is left alone: better no link than the wrong one.
export function planListingLinks(listings: readonly FoundListing[], cars: readonly LinkableCar[]): { links: { carId: string; listingId: string }[]; ambiguous: number; unmatched: number } {
    const taken = new Set(cars.map((c) => c.fbListingId).filter((id): id is string => Boolean(id)));
    const byCar = new Map<string, string[]>();
    let ambiguous = 0;
    let unmatched = 0;
    for (const l of listings) {
        if (taken.has(l.listingId)) continue;
        const { carId, ambiguous: amb } = matchCarByTitle(l.title, cars);
        if (!carId) {
            if (amb) ambiguous++;
            else unmatched++;
            continue;
        }
        const car = cars.find((c) => c.id === carId);
        if (!car || car.fbListingId || !SHAREABLE.has(car.status)) continue;
        byCar.set(carId, [...(byCar.get(carId) ?? []), l.listingId]);
    }
    const links: { carId: string; listingId: string }[] = [];
    for (const [carId, ids] of byCar) {
        if (ids.length === 1) links.push({ carId, listingId: ids[0] });
        else ambiguous++;
    }
    return { links, ambiguous, unmatched };
}
