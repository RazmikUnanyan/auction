// Аукцион по ссылке на лот (car.sourceUrl) — с какого сайта расширение
// прислало машину. Используется в карточке машины на дашборде (откуда она)
// и в событии FirstLotAdded для Meta (см. lib/meta-first-lot.ts).

export type AuctionSource = "carmax" | "adesa" | "manheim" | "edgepipeline";

export const AUCTION_NAMES: Record<AuctionSource, string> = {
  carmax: "CarMax",
  adesa: "ADESA",
  manheim: "Manheim",
  edgepipeline: "EDGE Pipeline",
};

export function auctionSource(sourceUrl: string | null | undefined): AuctionSource | null {
  if (!sourceUrl) return null;
  try {
    const host = new URL(sourceUrl).hostname;
    if (host.includes("carmax")) return "carmax";
    if (host.includes("adesa")) return "adesa";
    if (host.includes("manheim")) return "manheim";
    if (host.includes("edgepipeline")) return "edgepipeline";
  } catch {
    // невалидный URL — источник неизвестен
  }
  return null;
}
