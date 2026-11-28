import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Inter, JetBrains_Mono } from "next/font/google";
import { getFbUser } from "@/lib/facebook/auth";
import { FbToastProvider } from "@/components/facebook/FbToast";
import "@/components/facebook/facebook.css";
import "@/components/facebook/redesign.css";

export const dynamic = "force-dynamic";

// Module fonts (redesign v2): Inter for text, JetBrains Mono for VINs.
const inter = Inter({ subsets: ["latin", "cyrillic"], weight: ["400", "500", "600", "700"], variable: "--font-inter", display: "swap" });
const jbMono = JetBrains_Mono({ subsets: ["latin"], weight: ["500"], variable: "--font-jbmono", display: "swap" });

// Only users with the FB role see the module (see lib/facebook/auth.ts);
// everyone else gets a 404, like any unknown page. Guests are sent to /login
// by proxy.ts before this runs.
export default async function FacebookLayout({ children }: { children: ReactNode }) {
    const user = await getFbUser();
    if (!user) notFound();
    return (
        <FbToastProvider>
            <main className={`page fbm ${inter.variable} ${jbMono.variable}`}>{children}</main>
        </FbToastProvider>
    );
}
