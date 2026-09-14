import { prisma } from "@/lib/prisma";
import { parseCar } from "@/lib/car";
import { getAllComps } from "@/lib/flipper-comps";
import AnalysisPage from "@/components/AnalysisPage";

export const dynamic = "force-dynamic";

export default async function Analysis({
                                           searchParams,
                                       }: {
    searchParams: Promise<{ ids?: string }>;
}) {
    const { ids } = await searchParams;
    const initialSelectedIds = (ids ?? "").split(",").filter(Boolean);

    const cars = await prisma.car.findMany({ orderBy: { createdAt: "desc" } });
    const parsed = cars.map(parseCar);

    // Точка истины по рынку Houston (таблица MarketComp) — для селекта "Флипер"
    // и дашборда MarketInsights. Если таблица ещё пустая, вернётся [], и дашборд
    // просто не покажется (MarketInsights возвращает null при comps.length === 0).
    const comps = await getAllComps();

    return (
        <main className="page" style={{ maxWidth: 1500 }}>
            <div className="page-header">
                <div>
                    <div className="page-title">Анализ ИИ</div>
                    <div className="page-subtitle">
                        Выбери машины для сравнения — Gemini оценит риски и перспективность каждой
                    </div>
                </div>
            </div>
            <AnalysisPage cars={parsed} initialSelectedIds={initialSelectedIds} comps={comps} />
        </main>
    );
}