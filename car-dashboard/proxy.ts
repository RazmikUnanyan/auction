import { NextRequest, NextResponse } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";
import { SESSION_COOKIE, verifySessionValue } from "./lib/auth/session";
import { captureAttribution } from "./lib/meta-attribution";

const intlMiddleware = createMiddleware(routing);

// Публичные пути (без учёта локали): страница входа, условия использования и политика конфиденциальности
// (ссылка на неё нужна Chrome Web Store и открывается без входа).
const LOGIN_PATH = "/login";
// Лендинг (public/auction-flip.html) временно скрыт: гостей с "/" сразу ведём
// на вход. Чтобы вернуть — снова переписывать "/" на LANDING_FILE для гостей.
// const LANDING_FILE = "/auction-flip.html";
const PUBLIC_PATHS = [LOGIN_PATH, "/privacy", "/terms"];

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
    // utm_*/fbclid из рекламного перехода — в куки, на любом ответе (лендинг,
    // редирект на /login и т.п.), см. lib/meta-attribution.ts.
    const res = await route(req);
    captureAttribution(req, res);
    return res;
}

async function route(req: NextRequest): Promise<NextResponse> {
    const pathWithoutLocale = stripLocale(req.nextUrl.pathname);
    const session = await verifySessionValue(req.cookies.get(SESSION_COOKIE)?.value);
    const isPublicPath = PUBLIC_PATHS.includes(pathWithoutLocale);

    if (!session && !isPublicPath) {
        const url = req.nextUrl.clone();
        url.pathname = withLocale(req.nextUrl.pathname, LOGIN_PATH);
        return NextResponse.redirect(url);
    }

    // Залогиненного уводим со страницы входа; политика конфиденциальности открыта всем.
    if (session && pathWithoutLocale === LOGIN_PATH) {
        const url = req.nextUrl.clone();
        url.pathname = withLocale(req.nextUrl.pathname, "/");
        return NextResponse.redirect(url);
    }

    // Модуль /facebook — изолированный, со своим root layout вне [locale]
    // (app/(facebook)): next-intl его не трогает, иначе переписал бы путь в /en/facebook.
    const { pathname } = req.nextUrl;
    if (pathname === "/facebook" || pathname.startsWith("/facebook/")) {
        return NextResponse.next();
    }

    return intlMiddleware(req);
}

export const config = {
    // Пропускаем /api, файлы Next.js (_next) и любые пути с точкой в имени
    // (favicon.ico и т.п.) — им локаль не нужна.
    matcher: ["/((?!api|_next|.*\\..*).*)"],
};
