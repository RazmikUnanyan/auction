import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import CarTable from "@/components/CarTable";
import { Link } from "@/i18n/navigation";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const t = await getTranslations("dashboard");
  const cars = await prisma.car.findMany({ orderBy: { createdAt: "desc" }, select: CAR_LIST_SELECT });
  const parsed = cars.map(parseCarListItem);

  return (
    <main className="page">
      <div className="page-header">
        <div>
          <div className="page-title">{t("title")}</div>
          <div className="page-subtitle">{t("subtitleCount", { count: parsed.length })}</div>
        </div>
        <Link href="/cars/new" className="btn btn-primary">{t("addCar")}</Link>
      </div>

      <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 16 }}>
        {t("hint")}
      </div>

      <div className="card" style={{ padding: 16 }}>
        <CarTable cars={parsed} />
      </div>
    </main>
  );
}
