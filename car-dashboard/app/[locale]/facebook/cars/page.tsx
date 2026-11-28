import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

// Everything lives on /facebook now.
export default async function Page({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
    await searchParams;
    redirect({ href: "/facebook", locale: await getLocale() });
}
