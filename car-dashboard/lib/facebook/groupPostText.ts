import { buildHeaderLines } from "@/lib/description";

// Text of a group post: the car's description (the one saved for Marketplace,
// header + paragraph, see app/api/facebook/cars/[id]/description), shortened
// for a feed post, then the Marketplace link (Facebook shows it as a card with
// the photos). Without a description, the fixed header lines only.

const MAX_BODY = 900;

export type GroupPostCar = {
    year: number | null;
    make: string | null;
    model: string | null;
    trim: string | null;
    price: number | null;
    vin: string;
    mileage: number | null;
    titleStatus: string | null;
    description: string | null;
    descriptionAi: string | null;
    marketplaceUrl: string | null;
};

function shorten(text: string, max: number): string {
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    // End on a sentence when one ends in the last third, otherwise on a word.
    const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("\n"));
    if (sentence > max * 0.66) return cut.slice(0, sentence + 1).trim();
    return cut.slice(0, cut.lastIndexOf(" ")).trim() + "…";
}

export function buildGroupPostText(car: GroupPostCar): string {
    const saved = (car.description || car.descriptionAi || "").trim();
    const body = saved
        ? shorten(saved, MAX_BODY)
        : buildHeaderLines(
              {
                  year: car.year ? String(car.year) : "",
                  make: car.make ?? "",
                  model: car.model ?? "",
                  trim: car.trim ?? "",
                  price: car.price !== null ? String(car.price) : "",
                  vin: car.vin,
                  mileage: car.mileage !== null ? String(car.mileage) : "",
              },
              car.titleStatus
          ).join("\n");
    return [body, car.marketplaceUrl].filter(Boolean).join("\n\n");
}
