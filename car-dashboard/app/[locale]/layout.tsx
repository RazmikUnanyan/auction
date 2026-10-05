import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { routing } from "@/i18n/routing";
import "../globals.css";
import Sidebar from "@/components/Sidebar";
import ExtensionPairing from "@/components/ExtensionPairing";
import MetaPixel from "@/components/MetaPixel";
import { getCurrentUser } from "@/lib/auth/current-user";
import { touchUserActivity } from "@/lib/auth/activity";
import { isAdminEmail } from "@/lib/auth/admin";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    title: t("title"),
    description: t("description"),
    // Подтверждение домена в Meta Business Manager. Гостевая главная — статичный
    // public/auction-flip.html, там этот тег продублирован.
    other: {
      "facebook-domain-verification": "aq6y468hdgud62mucoxliiejodn3kr",
    },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);
  const messages = await getMessages();

  // Залогиненный юзер — отмечаем сегодняшнюю активность для /admin-аналитики
  // и решаем, показывать ли пункт "Admin" в сайдбаре. На /login юзера нет —
  // getCurrentUser() вернёт null, ничего не делаем.
  const user = await getCurrentUser();
  if (user) await touchUserActivity(user.id);
  const isAdmin = isAdminEmail(user?.email);

  return (
      <html lang={locale}>
      <body>
      <MetaPixel />
      <NextIntlClientProvider messages={messages}>
        <div className="app-shell">
          <Sidebar isAdmin={isAdmin} />
          {user && <ExtensionPairing email={user.email} />}
          <div className="app-content">{children}</div>
        </div>
      </NextIntlClientProvider>
      </body>
      </html>
  );
}
