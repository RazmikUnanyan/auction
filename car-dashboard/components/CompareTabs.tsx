"use client";

import { useState } from "react";
import type { CarWithParsed } from "@/lib/car";
import SimpleCompareTable from "@/components/SimpleCompareTable";
import AiAnalysisPanel from "@/components/AiAnalysisPanel";

export default function CompareTabs({ cars }: { cars: CarWithParsed[] }) {
    const [tab, setTab] = useState<"table" | "ai">("table");

    return (
        <div>
            <div className="tabs">
                <button className={"tab-btn" + (tab === "table" ? " active" : "")} onClick={() => setTab("table")}>
                    Таблица
                </button>
                <button className={"tab-btn" + (tab === "ai" ? " active" : "")} onClick={() => setTab("ai")}>
                    🤖 Анализ ИИ
                </button>
            </div>

            {tab === "table" ? <SimpleCompareTable cars={cars} /> : <AiAnalysisPanel cars={cars} />}
        </div>
    );
}