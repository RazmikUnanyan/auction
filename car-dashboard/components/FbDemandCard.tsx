import { getTranslations, getLocale } from "next-intl/server";
import FbDemandChartButton from "@/components/FbDemandChartButton";

type Inquiry = { id: string; buyerName: string | null; lastMessage: string | null; at: string };

// Спрос по машине = число уникальных тредов покупателей в Marketplace-инбоксе
// (см. FbInquiry в schema.prisma, синхронизирует расширение).
export default async function FbDemandCard({ inquiries, carId, title }: { inquiries: Inquiry[]; carId: string; title: string }) {
  const t = await getTranslations("fbDemand");
  const locale = await getLocale();
  const fmt = (iso: string) => new Date(iso).toLocaleDateString(locale, { month: "short", day: "numeric" });

  return (
    <div className="card" style={{ padding: 20, marginTop: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <h3 style={{ fontSize: 16, margin: 0 }}>{t("title")}</h3>
        <FbDemandChartButton carId={carId} title={title} />
        {inquiries.length > 0 && (
          <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
            <b style={{ color: "var(--text)" }}>{t("count", { count: inquiries.length })}</b> · {t("last", { date: fmt(inquiries[0].at) })}
          </span>
        )}
      </div>

      {inquiries.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "8px 0 0" }}>{t("empty")}</p>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: "12px 0 0", fontSize: 14 }}>
          {inquiries.map((i) => (
            <li key={i.id} style={{ display: "flex", gap: 12, padding: "8px 0", borderTop: "1px solid var(--border)" }}>
              <span style={{ width: 56, color: "var(--text-muted)", flexShrink: 0 }}>{fmt(i.at)}</span>
              <span style={{ minWidth: 0 }}>
                <b>{i.buyerName || t("unknown")}</b>
                {i.lastMessage && (
                  <span style={{ color: "var(--text-muted)", display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {i.lastMessage}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
