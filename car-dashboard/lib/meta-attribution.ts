import type { NextRequest, NextResponse } from "next/server";

// Атрибуция рекламных переходов: при первом заходе с utm_*/fbclid сохраняем
// их в куки на 30 дней (вызывается из proxy.ts), а при регистрации
// verify-code переносит их в User. Без Node-зависимостей — proxy.ts
// выполняется в Edge Runtime.

export const UTM_COOKIES = {
  utmSource: "utm_source",
  utmCampaign: "utm_campaign",
  utmTerm: "utm_term",
  utmContent: "utm_content",
} as const;
export const FBCLID_COOKIE = "fbclid";
// Куки самого пикселя Meta: _fbp ставит fbevents.js, _fbc — он же или мы
// (если пришли с fbclid, а пиксель ещё не успел/заблокирован).
export const FBP_COOKIE = "_fbp";
export const FBC_COOKIE = "_fbc";

const ATTRIBUTION_MAX_AGE = 30 * 24 * 60 * 60; // 30 дней, в секундах
const FBC_MAX_AGE = 90 * 24 * 60 * 60; // как у самого пикселя
const MAX_VALUE_LENGTH = 200;

const TRACKED_PARAMS = [...Object.values(UTM_COOKIES), FBCLID_COOKIE];

// Новый заход с параметрами перезаписывает куку (последнее касание);
// заход без параметров существующие куки не трогает.
export function captureAttribution(req: NextRequest, res: NextResponse) {
  const params = req.nextUrl.searchParams;
  const secure = process.env.NODE_ENV === "production";

  for (const name of TRACKED_PARAMS) {
    const value = params.get(name)?.trim().slice(0, MAX_VALUE_LENGTH);
    if (!value) continue;
    res.cookies.set(name, value, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: ATTRIBUTION_MAX_AGE,
    });
  }

  const fbclid = params.get(FBCLID_COOKIE)?.trim();
  if (fbclid && !req.cookies.get(FBC_COOKIE)?.value) {
    // Формат Meta: fb.<subdomainIndex>.<creationTime ms>.<fbclid>.
    // Не httpOnly — пиксель в браузере читает эту куку сам.
    res.cookies.set(FBC_COOKIE, `fb.1.${Date.now()}.${fbclid}`, {
      httpOnly: false,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: FBC_MAX_AGE,
    });
  }
}
