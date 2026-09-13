import type { Car as PrismaCar } from "@prisma/client";

// Разобранная версия Car для использования в UI — JSON-строки полей
// images/features/damage превращены обратно в массивы. Сами байты
// reportFileData сюда не попадают (могут быть увесистыми) — вместо них
// только hasReport; сам файл отдаётся отдельно через /api/cars/[id]/report.
export type CarWithParsed = Omit<PrismaCar, "images" | "features" | "damage" | "reportFileData"> & {
  images: string[];
  features: string[];
  damage: string[];
  hasReport: boolean;
};

export function parseCar(car: PrismaCar): CarWithParsed {
  const { reportFileData, ...rest } = car;
  return {
    ...rest,
    images: safeParseArray(car.images),
    features: safeParseArray(car.features),
    damage: safeParseArray(car.damage),
    hasReport: Boolean(reportFileData),
  };
}

function safeParseArray(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Поля, которые можно передать при создании/обновлении машины через API.
// images/features/damage приходят как обычные массивы в JSON-запросе и
// сериализуются в строки перед записью в БД.
export type CarInput = {
  vin?: string;
  title?: string;
  year?: string;
  make?: string;
  model?: string;
  trim?: string;
  mileage?: string;
  transmission?: string;
  drivetrain?: string;
  engine?: string;
  body?: string;
  exteriorColor?: string;
  interiorColor?: string;
  location?: string;
  price?: string;
  mmr?: string;
  damage?: string[];
  features?: string[];
  images?: string[];
  description?: string;
  autocheckUrl?: string;
  sourceUrl?: string;
  status?: string;
  // Поля анализа перспективности (страница /compare) — заполняются частично
  // вручную (аналитик читает отчёт AutoCheck сам), частично рассчитываются.
  titleStatus?: string;
  openComplaints?: string;
  ownersCount?: string;
  minBid?: string;
  maxBid?: string;
  purchaseFee?: string;
  targetPrice?: string;
  saleFee?: string;
  analystNotes?: string;
  // Расширение иногда присылает эти поля вместо sourceUrl — принимаем и их,
  // но в базу они не пишутся напрямую (см. normalizeCarInput).
  pageUrl?: string;
};

// Прибираем "сырые" данные от расширения перед сохранением: берём только
// известные Prisma-схеме поля (у расширения бывают свои служебные поля вроде
// id/source/pageUrl, которые `prisma.car.create()` не примет) и приводим
// разночтения в названиях (pageUrl -> sourceUrl).
const ALLOWED_KEYS = [
  "vin", "title", "year", "make", "model", "trim", "mileage",
  "transmission", "drivetrain", "engine", "body",
  "exteriorColor", "interiorColor", "location", "price", "mmr",
  "damage", "features", "images", "description", "autocheckUrl",
  "sourceUrl", "status",
  "titleStatus", "openComplaints", "ownersCount", "minBid", "maxBid",
  "purchaseFee", "targetPrice", "saleFee", "analystNotes",
] as const;

export function normalizeCarInput(raw: Record<string, unknown>): CarInput {
  const input = { ...raw } as Record<string, unknown>;
  if (!input.sourceUrl && typeof input.pageUrl === "string") {
    input.sourceUrl = input.pageUrl;
  }
  const clean: Record<string, unknown> = {};
  for (const key of ALLOWED_KEYS) {
    if (input[key] !== undefined) clean[key] = input[key];
  }
  return clean as CarInput;
}

export function serializeCarInput(input: CarInput) {
  return {
    ...input,
    damage: input.damage ? JSON.stringify(input.damage) : undefined,
    features: input.features ? JSON.stringify(input.features) : undefined,
    images: input.images ? JSON.stringify(input.images) : undefined,
  };
}