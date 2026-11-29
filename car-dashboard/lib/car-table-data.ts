import { prisma } from "@/lib/prisma";
import { ARCHIVE_STATUS, CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import { computeHeat, fbTotals, type Heat } from "@/lib/fb-heat";

// Data for <CarTable>. The dashboard (My Cars) loads the cars only; the
// Facebook page also loads what the extension synced from Facebook: the latest
// Facebook price, Clicks / Saves / Messages and the "hot offer" heat.
export async function loadCarTableData(userId: string, opts: { facebook: boolean }) {
    const cars = await prisma.car.findMany({ where: { userId, status: { not: ARCHIVE_STATUS } }, orderBy: { createdAt: "desc" }, select: CAR_LIST_SELECT });
    const parsed = cars.map(parseCarListItem);
    const settings = await prisma.analysisSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
    const analysisSettings = { bidMarkupOverMmr: settings.bidMarkupOverMmr, targetMarkupOverCost: settings.targetMarkupOverCost };
    if (!opts.facebook) return { cars: parsed, inquiryCounts: {}, heat: {}, fbPrices: {}, analysisSettings };

    const [inquiryGroups, latestFbPrices, fbSnaps] = await Promise.all([
        prisma.fbInquiry.groupBy({ by: ["carId"], where: { userId }, _count: { _all: true } }),
        // The "Price" column shows the latest Facebook price (see displayPrice in CarTable).
        prisma.fbPriceSnapshot.findMany({ where: { userId }, orderBy: { observedAt: "desc" }, distinct: ["carId"], select: { carId: true, price: true } }),
        prisma.fbClickSnapshot.findMany({ where: { userId }, orderBy: { observedAt: "asc" }, select: { carId: true, clicks: true, saves: true, messages: true, observedAt: true } }),
    ]);
    const fbPrices: Record<string, number> = Object.fromEntries(latestFbPrices.map((p) => [p.carId, p.price]));

    // Clicks / Saves / Messages from the Listings page, summed over all snapshots.
    // Conversations = Messages over all time or threads from the old inbox sync, whichever is larger.
    const snapsByCar = new Map<string, typeof fbSnaps>();
    for (const s of fbSnaps) snapsByCar.set(s.carId, [...(snapsByCar.get(s.carId) ?? []), s]);
    const statsByCar = new Map([...snapsByCar].map(([carId, snaps]) => [carId, fbTotals(snaps)]));
    const firstSeen = new Map([...snapsByCar].map(([carId, snaps]) => [carId, snaps[0].observedAt]));
    const inquiryCounts: Record<string, number> = Object.fromEntries(inquiryGroups.map((g) => [g.carId, g._count._all]));
    for (const [carId, s] of statsByCar) inquiryCounts[carId] = Math.max(inquiryCounts[carId] ?? 0, s.messages);

    // "Hot offer" (lib/fb-heat.ts) for unsold cars with Facebook data; days count
    // from the listing date, or from the first snapshot when it is unknown.
    const heat: Record<string, Heat> = {};
    for (const car of parsed) {
        if (car.status === "sold") continue;
        const s = statsByCar.get(car.id);
        const messages = inquiryCounts[car.id] ?? 0;
        if (!s && !messages) continue;
        const since = car.listedAt ?? firstSeen.get(car.id) ?? car.createdAt;
        heat[car.id] = computeHeat({ messages, saves: s?.saves ?? 0, clicks: s?.clicks ?? 0 }, new Date(since));
    }
    return { cars: parsed, inquiryCounts, heat, fbPrices, analysisSettings };
}
