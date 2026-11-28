import { NextResponse } from "next/server";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, getFbUser } from "@/lib/facebook/auth";
import { getCarDetail } from "@/lib/facebook/carDetail";

type Ctx = { params: Promise<{ id: string }> };

// Data for the car drawer on the workspace page.
export async function GET(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const data = await getCarDetail(user.id, (await params).id);
    return data ? NextResponse.json(data) : FB_NOT_FOUND();
}
