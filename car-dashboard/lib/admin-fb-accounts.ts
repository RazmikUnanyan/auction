import { prisma } from "@/lib/prisma";

// Facebook accounts for the proxy section on /admin. An account row appears as
// soon as the user opens the Facebook page, so its proxy can be set before the
// user connects.
export type AdminFbAccountRow = {
    userId: string;
    email: string;
    status: string;
    connection: string | null; // proxy label; null = no proxy
    lastVerifiedAt: string | null;
};

export async function getAdminFbAccounts(): Promise<AdminFbAccountRow[]> {
    const rows = await prisma.fbAccount.findMany({
        orderBy: { createdAt: "desc" },
        select: { userId: true, status: true, proxyEnc: true, proxyLabel: true, lastVerifiedAt: true, user: { select: { email: true } } },
    });
    return rows.map((r) => ({
        userId: r.userId,
        email: r.user.email,
        status: r.status,
        connection: r.proxyEnc ? r.proxyLabel ?? "" : null,
        lastVerifiedAt: r.lastVerifiedAt?.toISOString() ?? null,
    }));
}
