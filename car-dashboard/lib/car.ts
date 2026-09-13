import type { Car as PrismaCar } from "@prisma/client";

// Разобранная версия Car для использования в UI — JSON-строки полей
// images/features/damage превращены обратно в массивы.
export type CarWithParsed = Omit<PrismaCar, "images" | "features" | "damage"> & {
  images: string[];
  features: string[];
  damage: string[];
};

export function parseCar(car: PrismaCar): CarWithParsed {
  return {
    ...car,
    images: safeParseArray(car.images),
    features: safeParseArray(car.features),
    damage: safeParseArray(car.damage),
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
};

export function serializeCarInput(input: CarInput) {
  return {
    ...input,
    damage: input.damage ? JSON.stringify(input.damage) : undefined,
    features: input.features ? JSON.stringify(input.features) : undefined,
    images: input.images ? JSON.stringify(input.images) : undefined,
  };
}
