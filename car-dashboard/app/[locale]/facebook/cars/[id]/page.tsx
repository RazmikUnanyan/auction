import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

// Cars open in a drawer on /facebook.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    redirect({ href: { pathname: "/facebook", query: { car: id } }, locale: await getLocale() });
}
