import { NextResponse } from "next/server";
import { FB_UNAUTHORIZED, getFbUser, parseJson } from "@/lib/facebook/auth";
import { fromAuctionSchema } from "@/lib/facebook/schemas";
import { copyFromAuction } from "@/lib/facebook/cars";

// "Add to Facebook" from the auction list (single and bulk). Copies VIN, data
// and photos into FbCar; an existing VIN returns the existing car.
export const maxDuration = 300;

export async function POST(req: Request) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const parsed = await parseJson(req, fromAuctionSchema);
    if (!parsed.ok) return parsed.response;
    const results = await copyFromAuction(user.id, [...new Set(parsed.data.ids)]);
    return NextResponse.json({ results });
}
