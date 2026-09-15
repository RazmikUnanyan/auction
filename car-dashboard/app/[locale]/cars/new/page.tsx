"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { ArrowLeft } from "lucide-react";

const FIELD_NAMES = [
  "vin", "year", "make", "model", "trim", "mileage", "transmission",
  "drivetrain", "engine", "body", "exteriorColor", "interiorColor",
  "location", "price", "mmr", "autocheckUrl", "sourceUrl",
] as const;

export default function NewCarPage() {
  const t = useTranslations("carForm");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [imagesText, setImagesText] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const images = imagesText.split("\n").map((s) => s.trim()).filter(Boolean);
    await fetch("/api/cars", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...values, description, images }),
    });
    router.push("/");
  }

  return (
    <main className="page" style={{ maxWidth: 640 }}>
      <Link href="/" className="link" style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 4 }}>
        <ArrowLeft size={13} /> {tCommon("backToList")}
      </Link>
      <h1 className="page-title" style={{ margin: "8px 0 20px" }}>{t("title")}</h1>
      <form onSubmit={handleSubmit} className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
          {FIELD_NAMES.map((name) => (
            <label key={name}>
              <span className="field-label">{t(`fields.${name}`)}</span>
              <input
                className="input"
                value={values[name] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))}
              />
            </label>
          ))}
        </div>

        <label>
          <span className="field-label">{t("descriptionLabel")}</span>
          <textarea
            className="input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
          />
        </label>

        <label>
          <span className="field-label">{t("imagesLabel")}</span>
          <textarea
            className="input"
            value={imagesText}
            onChange={(e) => setImagesText(e.target.value)}
            rows={4}
          />
        </label>

        <button type="submit" disabled={saving} className="btn btn-primary" style={{ alignSelf: "flex-start" }}>
          {saving ? t("saving") : t("submit")}
        </button>
      </form>
    </main>
  );
}
