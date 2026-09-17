// Поиск похожих объявлений на Marketplace (не создание объявления), чтобы
// оценить, по какой цене сейчас продаются такие же машины. sortBy=best_match —
// параметр самого Facebook для сортировки результатов поиска по "Предложено для вас".
export function searchOnFacebookMarketplace(car: { year?: string | null; make?: string | null; model?: string | null }) {
    const query = [car.year, car.make, car.model].filter(Boolean).join(" ");
    const url = `https://www.facebook.com/marketplace/search/?query=${encodeURIComponent(query)}&sortBy=best_match`;
    window.open(url, "_blank");
}
