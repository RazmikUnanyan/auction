import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { JetBrains_Mono, Manrope } from "next/font/google";
import { getFbUser } from "@/lib/facebook/auth";
import { FbToastProvider } from "@/components/facebook/FbToast";
import "@/components/facebook/facebook.css";
import "@/components/facebook/redesign.css";

export const dynamic = "force-dynamic";

// Same shell and fonts as the My Cars page (app/[locale]/page.tsx, .inv styles in globals.css).
const manrope = Manrope({ subsets: ["latin", "cyrillic"], weight: ["400", "500", "600", "700"], variable: "--font-manrope", display: "swap" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin", "cyrillic"], weight: ["400", "500"], variable: "--font-jbmono", display: "swap" });

// Only users with the FB role see the module (see lib/facebook/auth.ts);
// everyone else gets a 404, like any unknown page. Guests are sent to /login
// by proxy.ts before this runs.
export default async function FacebookLayout({ children }: { children: ReactNode }) {
    const user = await getFbUser();
    if (!user) notFound();
    return (
        <FbToastProvider>
            <main className={`page inv fbx ${manrope.variable} ${jetbrainsMono.variable}`} style={{ maxWidth: 1500 }}>{children}</main>
        </FbToastProvider>
    );
}
