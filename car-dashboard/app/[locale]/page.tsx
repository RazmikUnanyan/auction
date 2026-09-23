import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Puzzle } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { ARCHIVE_STATUS, CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import CarTable from "@/components/CarTable";
import FbSyncButton from "@/components/FbSyncButton";
import ExtensionRequiredBanner from "@/components/ExtensionRequiredBanner";
import { getCurrentUser } from "@/lib/auth/current-user";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const t = await getTranslations("dashboard");
  const cars = await prisma.car.findMany({ where: { userId: user.id, status: { not: ARCHIVE_STATUS } }, orderBy: { createdAt: "desc" }, select: CAR_LIST_SELECT });
  const parsed = cars.map(parseCarListItem);
  const inquiryGroups = await prisma.fbInquiry.groupBy({ by: ["carId"], where: { userId: user.id }, _count: { _all: true } });
  // Последняя цена, прочитанная расширением с Facebook, по каждой машине —
  // колонка "Price" показывает её вместо целевой (см. displayPrice в CarTable).
  const latestFbPrices = await prisma.fbPriceSnapshot.findMany({
    where: { userId: user.id },
    orderBy: { observedAt: "desc" },
    distinct: ["carId"],
    select: { carId: true, price: true },
  });
  const fbPrices = Object.fromEntries(latestFbPrices.map((p) => [p.carId, p.price]));
  const inquiryCounts = Object.fromEntries(inquiryGroups.map((g) => [g.carId, g._count._all]));

  return (
    <main className="page">
      <ExtensionRequiredBanner />
      <div className="page-header">
        <div>
          <div className="page-title">{t("title")}</div>
          <div className="page-subtitle">{t("subtitleCount", { count: parsed.length })}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <FbSyncButton />
        </div>
      </div>

      {/* Временная подсказка, пока кнопка выше не так надёжна, как синк из
          попапа расширения (там нет 2-минутного ожидания через service
          worker, см. FbSyncButton.tsx) — убрать, когда все обновятся на
          extension v0.16.5+ и дашборд-кнопка станет полностью надёжной. */}
      <div
        className="card"
        style={{
          display: "flex",
          gap: 12,
          alignItems: "flex-start",
          padding: "14px 16px",
          marginBottom: 16,
          background: "var(--primary-soft)",
          borderColor: "var(--primary)",
        }}
      >
        <Puzzle size={20} style={{ color: "var(--primary)", flexShrink: 0, marginTop: 2 }} />
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>{t("syncTipTitle")}</div>
          <div style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 }}>{t("syncTipText")}</div>
        </div>
      </div>

      <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 8 }}>
        {t("hint")}
      </div>
      <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 16 }}>
        {t("supportedAuctions")}
      </div>

      <div className="card" style={{ padding: 16 }}>
        <CarTable cars={parsed} inquiryCounts={inquiryCounts} fbPrices={fbPrices} />
      </div>
    </main>
  );
}
