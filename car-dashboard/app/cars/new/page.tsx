"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

const FIELDS: { name: string; label: string }[] = [
  { name: "vin", label: "VIN" },
  { name: "year", label: "Год" },
  { name: "make", label: "Марка" },
  { name: "model", label: "Модель" },
  { name: "trim", label: "Комплектация" },
  { name: "mileage", label: "Пробег" },
  { name: "transmission", label: "Трансмиссия" },
  { name: "drivetrain", label: "Привод" },
  { name: "engine", label: "Двигатель" },
  { name: "body", label: "Кузов" },
  { name: "exteriorColor", label: "Цвет кузова" },
  { name: "interiorColor", label: "Цвет салона" },
  { name: "location", label: "Локация" },
  { name: "price", label: "Цена" },
  { name: "mmr", label: "MMR" },
  { name: "autocheckUrl", label: "Ссылка на AutoCheck" },
  { name: "sourceUrl", label: "Ссылка на аукцион" },
];

export default function NewCarPage() {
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
        <ArrowLeft size={13} /> Назад к списку
      </Link>
      <h1 className="page-title" style={{ margin: "8px 0 20px" }}>Добавить машину</h1>
      <form onSubmit={handleSubmit} className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
          {FIELDS.map((f) => (
            <label key={f.name}>
              <span className="field-label">{f.label}</span>
              <input
                className="input"
                value={values[f.name] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              />
            </label>
          ))}
        </div>

        <label>
          <span className="field-label">Описание</span>
          <textarea
            className="input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
          />
        </label>

        <label>
          <span className="field-label">Ссылки на фото (по одной на строке)</span>
          <textarea
            className="input"
            value={imagesText}
            onChange={(e) => setImagesText(e.target.value)}
            rows={4}
          />
        </label>

        <button type="submit" disabled={saving} className="btn btn-primary" style={{ alignSelf: "flex-start" }}>
          {saving ? "Сохраняю..." : "Сохранить"}
        </button>
      </form>
    </main>
  );
}
