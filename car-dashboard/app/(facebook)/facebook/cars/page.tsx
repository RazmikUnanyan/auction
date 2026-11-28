import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getFbUser } from "@/lib/facebook/auth";
import { listCars } from "@/lib/facebook/cars";
import CarsTable from "@/components/facebook/CarsTable";

export default async function FacebookCarsPage({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
    const user = await getFbUser();
    if (!user) notFound();
    const [cars, account, { add }] = await Promise.all([
        listCars(user.id),
        prisma.fbAccount.findUnique({ where: { userId: user.id }, select: { defaultZip: true, defaultCity: true, defaultCondition: true } }),
        searchParams,
    ]);
    return (
        <CarsTable
            initialCars={cars}
            openAdd={add === "1"}
            defaults={{ zip: account?.defaultZip ?? "", city: account?.defaultCity ?? "", condition: account?.defaultCondition ?? "" }}
        />
    );
}
