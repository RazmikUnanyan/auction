import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import CarTable from "@/components/CarTable";
import DashboardHeader from "@/components/DashboardHeader";
import { JetBrains_Mono, Manrope } from "next/font/google";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isAdminEmail } from "@/lib/auth/admin";
import { loadCarTableData } from "@/lib/car-table-data";

export const dynamic = "force-dynamic";

// Шрифты страницы "My Cars" (редизайн таблицы инвентаря): Manrope — текст,
// JetBrains Mono — VIN и Lane/Run. Подключаются как CSS-переменные на <main
// className="inv">, остальные страницы их не используют.
const manrope = Manrope({ subsets: ["latin", "cyrillic"], weight: ["400", "500", "600", "700"], variable: "--font-manrope", display: "swap" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin", "cyrillic"], weight: ["400", "500"], variable: "--font-jbmono", display: "swap" });

// My Cars. Nothing Facebook here: publishing, sync, demand and listing links
// live on the Facebook page (app/[locale]/facebook).
export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const t = await getTranslations("dashboard");
  const data = await loadCarTableData(user.id, { facebook: false });

  return (
    <main className={`page inv ${manrope.variable} ${jetbrainsMono.variable}`} style={{ maxWidth: 1500 }}>
      <DashboardHeader title={t("title")} count={data.cars.length} email={user.email} />

      <div>
        <CarTable {...data} isAdmin={isAdminEmail(user.email)} />
      </div>
    </main>
  );
}
