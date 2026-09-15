import { prisma } from "@/lib/prisma";
import { parseCar } from "@/lib/car";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import SimpleCompareTable from "@/components/SimpleCompareTable";

export const dynamic = "force-dynamic";

export default async function ComparePage({
                                              searchParams,
                                          }: {
    searchParams: Promise<{ ids?: string }>;
}) {
    const { ids } = await searchParams;
    const idList = (ids ?? "").split(",").filter(Boolean);
    const cars = await prisma.car.findMany({ where: { id: { in: idList } } });
    const parsed = idList
        .map((id) => cars.find((c) => c.id === id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map(parseCar);

    return (
        <main className="page" style={{ maxWidth: 1500 }}>
            <Link href="/" className="link" style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 4 }}>
                <ArrowLeft size={13} /> Назад к списку
            </Link>
            <h1 className="page-title" style={{ marginTop: 8, marginBottom: 20 }}>Сравнение машин</h1>

            {parsed.length < 2 ? (
                <p style={{ color: "var(--text-muted)" }}>Выбери минимум 2 машины на главной странице.</p>
            ) : (
                <SimpleCompareTable cars={parsed} />
            )}
        </main>
    );
}