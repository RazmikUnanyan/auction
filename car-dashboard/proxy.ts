import { NextRequest, NextResponse } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";
import { SESSION_COOKIE, verifySessionValue } from "./lib/auth/session";

const intlMiddleware = createMiddleware(routing);

// Единственный публичный путь (без учёта локали) — страница входа.
const PUBLIC_PATH = "/login";

function stripLocale(pathname: string) {
    for (const locale of routing.locales) {
        if (pathname === `/${locale}`) return "/";
        if (pathname.startsWith(`/${locale}/`)) return pathname.slice(locale.length + 1);
    }
    return pathname;
}

function withLocale(pathname: string, target: string) {
    for (const locale of routing.locales) {
        if (pathname === `/${locale}` || pathname.startsWith(`/${locale}/`)) {
            return target === "/" ? `/${locale}` : `/${locale}${target}`;
        }
    }
    return target;
}

export default async function middleware(req: NextRequest) {
    const pathWithoutLocale = stripLocale(req.nextUrl.pathname);
    const session = await verifySessionValue(req.cookies.get(SESSION_COOKIE)?.value);
    const isPublicPath = pathWithoutLocale === PUBLIC_PATH;

    if (!session && !isPublicPath) {
        const url = req.nextUrl.clone();
        url.pathname = withLocale(req.nextUrl.pathname, PUBLIC_PATH);
        return NextResponse.redirect(url);
    }

    if (session && isPublicPath) {
        const url = req.nextUrl.clone();
        url.pathname = withLocale(req.nextUrl.pathname, "/");
        return NextResponse.redirect(url);
    }

    return intlMiddleware(req);
}

export const config = {
    // Пропускаем /api, файлы Next.js (_next) и любые пути с точкой в имени
    // (favicon.ico и т.п.) — им локаль не нужна.
    matcher: ["/((?!api|_next|.*\\..*).*)"],
};
