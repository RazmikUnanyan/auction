import { buildHeaderLines, type DescriptionHeaderFields } from "@/lib/description";

// Text of a group post: the car's description (the one prepared for the
// Marketplace listing), shortened for a feed post, then the listing link
// (Facebook shows it as a card with the photos). Without a description, the
// fixed header lines only ("2015 Mercedes-Benz GLK350 - Clean Title / Price /
// VIN / miles").

const MAX_BODY = 900;

export type GroupPostSource = {
    header: DescriptionHeaderFields;
    titleStatus: string | null;
    description: string | null;
    listingUrl: string;
};

function shorten(text: string, max: number): string {
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    // End on a sentence when one ends in the last third, otherwise on a word.
    const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("\n"));
    if (sentence > max * 0.66) return cut.slice(0, sentence + 1).trim();
    return cut.slice(0, cut.lastIndexOf(" ")).trim() + "…";
}

export function buildGroupPostText(src: GroupPostSource): string {
    const saved = (src.description ?? "").trim();
    const body = saved ? shorten(saved, MAX_BODY) : buildHeaderLines(src.header, src.titleStatus).join("\n");
    return [body, src.listingUrl].filter(Boolean).join("\n\n");
}
