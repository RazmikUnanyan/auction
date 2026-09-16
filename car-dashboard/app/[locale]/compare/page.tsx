import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import { Link } from "@/i18n/navigation";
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
    const cars = await prisma.car.findMany({ where: { id: { in: idList } }, select: CAR_LIST_SELECT });
    const parsed = idList
        .map((id) => cars.find((c) => c.id === id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map(parseCarListItem);
    const t = await getTranslations("compare");
    const tCommon = await getTranslations("common");

    return (
        <main className="page" style={{ maxWidth: 1500 }}>
            <Link href="/" className="link" style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 4 }}>
                <ArrowLeft size={13} /> {tCommon("backToList")}
            </Link>
            <h1 className="page-title" style={{ marginTop: 8, marginBottom: 20 }}>{t("pageTitle")}</h1>

            {parsed.length < 2 ? (
                <p style={{ color: "var(--text-muted)" }}>{t("selectAtLeastTwo")}</p>
            ) : (
                <SimpleCompareTable cars={parsed} />
            )}
        </main>
    );
}
