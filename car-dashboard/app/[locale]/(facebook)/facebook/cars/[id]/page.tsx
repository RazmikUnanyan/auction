import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getFbUser } from "@/lib/facebook/auth";
import { getOwnedCar, toCarDto } from "@/lib/facebook/cars";
import CarDetail, { type CarGroupRow, type CarPostRow } from "@/components/facebook/CarDetail";

export default async function FacebookCarPage({ params }: { params: Promise<{ id: string }> }) {
    const user = await getFbUser();
    if (!user) notFound();
    const { id } = await params;
    const car = await getOwnedCar(user.id, id);
    if (!car) notFound();

    const [posts, groups, exclusions] = await Promise.all([
        prisma.fbPost.findMany({ where: { carId: car.id, userId: user.id }, orderBy: { postedAt: "desc" }, include: { group: { select: { name: true, url: true } } } }),
        prisma.fbGroup.findMany({ where: { userId: user.id, status: "active", enabled: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        prisma.fbCarGroupExclusion.findMany({ where: { carId: car.id }, select: { groupId: true } }),
    ]);
    const excluded = new Set(exclusions.map((e) => e.groupId));

    const postRows: CarPostRow[] = posts.map((p) => ({
        id: p.id,
        groupName: p.group.name,
        groupUrl: p.group.url,
        status: p.status as CarPostRow["status"],
        postUrl: p.postUrl,
        screenshotUrl: p.screenshotUrl,
        postedAt: p.postedAt.toISOString(),
    }));
    const groupRows: CarGroupRow[] = groups.map((g) => ({ id: g.id, name: g.name, excluded: excluded.has(g.id) }));

    return <CarDetail initialCar={toCarDto(car)} posts={postRows} groups={groupRows} />;
}
