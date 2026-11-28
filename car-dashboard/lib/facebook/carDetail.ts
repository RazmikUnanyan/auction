import { prisma } from "@/lib/prisma";
import { getOwnedCar, toCarDto, type FbCarDto } from "@/lib/facebook/cars";
import type { CarGroupRow, CarPostRow } from "@/components/facebook/CarDetail";

export type CarDetailData = { car: FbCarDto; posts: CarPostRow[]; groups: CarGroupRow[] };

// Everything the car drawer shows: the car, its post history and the enabled
// groups with this car's exclusions. Scoped by userId.
export async function getCarDetail(userId: string, carId: string): Promise<CarDetailData | null> {
    const car = await getOwnedCar(userId, carId);
    if (!car) return null;
    const [posts, groups, exclusions] = await Promise.all([
        prisma.fbPost.findMany({ where: { carId: car.id, userId }, orderBy: { postedAt: "desc" }, include: { group: { select: { name: true, url: true } } } }),
        prisma.fbGroup.findMany({ where: { userId, status: "active", enabled: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        prisma.fbCarGroupExclusion.findMany({ where: { carId: car.id }, select: { groupId: true } }),
    ]);
    const excluded = new Set(exclusions.map((e) => e.groupId));
    return {
        car: toCarDto(car),
        posts: posts.map((p) => ({
            id: p.id,
            groupName: p.group.name,
            groupUrl: p.group.url,
            status: p.status as CarPostRow["status"],
            postUrl: p.postUrl,
            screenshotUrl: p.screenshotUrl,
            postedAt: p.postedAt.toISOString(),
        })),
        groups: groups.map((g) => ({ id: g.id, name: g.name, excluded: excluded.has(g.id) })),
    };
}
