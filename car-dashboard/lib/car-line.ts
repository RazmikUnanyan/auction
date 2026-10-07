// Разбор чисел и номера линии на аукционе для списка машин на дашборде
// (CarTable — сортировка, VehicleCard — показ и ручная правка).

export function toNumber(value: string | null | undefined): number {
  if (!value) return NaN;
  const n = Number(String(value).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : NaN;
}

// Номер линии на аукционе — первый сегмент в car.location до "•", вида
// "A/82" (буква ряда + номер), см. carmax.js/adesa.js в auction-to-marketplace.
// Строго проверяем форму, чтобы не принять за номер линии город/штат из старых
// записей, у которых location — просто "Conroe, TX" без номера линии.
const LINE_PATTERN = /^([A-Za-z]{0,3})\s*\/?\s*(\d+)\s*$/;

export function parseLine(location: string | null | undefined): { label: string; letter: string; num: number } | null {
  if (!location) return null;
  const first = location.split("•")[0].trim();
  const m = first.match(LINE_PATTERN);
  if (!m) return null;
  return { label: first, letter: m[1].toUpperCase(), num: Number(m[2]) };
}

// Ручная правка линии: приводим ввод к виду расширения ("a55" -> "A/55") и
// меняем только первый сегмент location, город/штат после "•" сохраняем.
// null — ввод не похож на номер линии; "" — линию убрали.
export function normalizeLine(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === "") return "";
  const m = trimmed.match(LINE_PATTERN);
  if (!m) return null;
  const letter = m[1].toUpperCase();
  return letter ? `${letter}/${Number(m[2])}` : String(Number(m[2]));
}

export function withLine(location: string | null, line: string): string | null {
  const segments = (location ?? "").split("•").map((s) => s.trim()).filter(Boolean);
  const rest = parseLine(location) ? segments.slice(1) : segments;
  const next = [line, ...rest].filter(Boolean).join(" • ");
  return next || null;
}
