"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { LineChart } from "lucide-react";
import FbDemandModal from "@/components/FbDemandModal";

// Кнопка на странице машины — открывает ту же модалку графика, что и бейдж в таблице.
export default function FbDemandChartButton({ carId, title }: { carId: string; title: string }) {
  const t = useTranslations("fbDemand");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn btn-outline btn-sm" style={{ display: "inline-flex", alignItems: "center", gap: 6 }} onClick={() => setOpen(true)}>
        <LineChart size={14} /> {t("openChart")}
      </button>
      {open && <FbDemandModal carId={carId} title={title} onClose={() => setOpen(false)} />}
    </>
  );
}
