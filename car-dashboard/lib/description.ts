// Общая сборка "шапки" авто-генерируемого описания — используется и в
// модалке "Опубликовать в Facebook" (PublishToFacebookModal.tsx), и в
// авто-генерации car.description на странице машины
// (раньше components/CarDescriptionSection.tsx). Формат фиксирован под пример:
// "2017 Nissan Pathfinder S - Clean Title" / "Price: $6,750" / "VIN: ..." / "93,869 miles",
// затем пустая строка и "Features: ABS Brakes, Air Conditioning, ..." — см.
// buildFbDescription.

export function shortTitleStatus(status: string | null | undefined): string | null {
    if (!status) return null;
    if (/clean/i.test(status)) return "Clean Title";
    if (/salvage/i.test(status)) return "Salvage Title";
    if (/rebuilt/i.test(status)) return "Rebuilt Title";
    if (/flood/i.test(status)) return "Flood Title";
    return null;
}

function formatNumber(value: string): string {
    const n = Number(value);
    return value && Number.isFinite(n) ? n.toLocaleString() : value;
}

export interface DescriptionHeaderFields {
    year: string;
    make: string;
    model: string;
    trim: string;
    price: string;
    vin: string;
    mileage: string;
}

export function buildHeaderLines(f: DescriptionHeaderFields, titleStatus: string | null | undefined): string[] {
    const carLine = [f.year, f.make, f.model, f.trim].filter(Boolean).join(" ");
    const status = shortTitleStatus(titleStatus);
    const titleLine = status ? [carLine, status].filter(Boolean).join(" - ") : carLine;
    const priceLine = f.price ? `Price: $${formatNumber(f.price)}` : null;
    const vinLine = f.vin ? `VIN: ${f.vin}` : null;
    const mileageLine = f.mileage ? `${formatNumber(f.mileage)} miles` : null;
    return [titleLine, priceLine, vinLine, mileageLine].filter((l): l is string => Boolean(l));
}

// Описание объявления по умолчанию (без ИИ): шапка + список опций через запятую.
//   2017 Ford Fusion Hybrid SE - Clean Title
//   Price: $8,025
//   VIN: 3FA6P0LU0HR380897
//   125,399 miles
//
//   Features: ABS Brakes, Air Conditioning, Alloy Wheels, ...
export function buildFbDescription(f: DescriptionHeaderFields, titleStatus: string | null | undefined, features: string[]): string {
    const header = buildHeaderLines(f, titleStatus).join("\n");
    const list = features.map((x) => x.trim()).filter(Boolean);
    return [header, list.length ? `Features: ${list.join(", ")}` : null].filter(Boolean).join("\n\n");
}
