import type { Metadata } from "next";
import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { getFbLocale } from "@/lib/facebook/locale";
import "../globals.css";
import "@/components/facebook/facebook.css";

// Separate root layout of the isolated /facebook module: no app sidebar, no
// extension pairing, no Meta Pixel. Navigating between the module and the rest
// of the app is a full page load (different root layouts).
export const metadata: Metadata = {
    title: "Facebook · Auction Flip",
    robots: { index: false, follow: false },
};

export default async function FacebookRootLayout({ children }: { children: ReactNode }) {
    const locale = await getFbLocale();
    const messages = await getMessages({ locale });
    return (
        <html lang={locale}>
            <body className="fbm-body">
                <NextIntlClientProvider locale={locale} messages={messages}>
                    {children}
                </NextIntlClientProvider>
            </body>
        </html>
    );
}
