import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getFbUser } from "@/lib/facebook/auth";
import { FbToastProvider } from "@/components/facebook/FbToast";
import "@/components/facebook/facebook.css";
import "@/components/facebook/redesign.css";

export const dynamic = "force-dynamic";

// Only users with the FB role see the module (see lib/facebook/auth.ts);
// everyone else gets a 404, like any unknown page. Guests are sent to /login
// by proxy.ts before this runs.
export default async function FacebookLayout({ children }: { children: ReactNode }) {
    const user = await getFbUser();
    if (!user) notFound();
    return (
        <FbToastProvider>
            <main className="page fbm" style={{ maxWidth: 1400 }}>{children}</main>
        </FbToastProvider>
    );
}
