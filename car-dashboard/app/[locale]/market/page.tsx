import { getTranslations } from "next-intl/server";
import { getAllComps } from "@/lib/flipper-comps";
import MarketPage from "@/components/MarketPage";

export const dynamic = "force-dynamic";

export default async function Market() {
    const comps = await getAllComps();
    const t = await getTranslations("market");

    return (
        <main className="page" style={{ maxWidth: 1500 }}>
            <div className="page-header">
                <div>
                    <div className="page-title">{t("pageTitle")}</div>
                    <div className="page-subtitle">{t("pageSubtitle")}</div>
                </div>
            </div>
            <MarketPage comps={comps} />
        </main>
    );
}
