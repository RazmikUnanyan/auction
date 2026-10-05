import { after, NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { hashOtp, isValidEmail, normalizeEmail, OTP_MAX_ATTEMPTS } from "@/lib/auth/otp";
import { createSessionValue, SESSION_COOKIE } from "@/lib/auth/session";
import { touchUserActivity } from "@/lib/auth/activity";
import { getClientIp, sendCapiEvent } from "@/lib/meta-capi";
import { FBC_COOKIE, FBP_COOKIE, UTM_COOKIES } from "@/lib/meta-attribution";

const CODE_RE = /^\d{6}$/;
// eventId для дедупликации CompleteRegistration с браузерным пикселем (crypto.randomUUID() в LoginForm).
const EVENT_ID_RE = /^[\w-]{8,100}$/;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? normalizeEmail(body.email) : "";
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  const eventId = typeof body?.eventId === "string" && EVENT_ID_RE.test(body.eventId) ? body.eventId : crypto.randomUUID();

  if (!isValidEmail(email) || !CODE_RE.test(code)) {
    return NextResponse.json({ error: "invalidInput" }, { status: 400 });
  }

  const record = await prisma.loginCode.findFirst({
    where: { email, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });

  if (!record || record.expiresAt < new Date()) {
    return NextResponse.json({ error: "expired" }, { status: 400 });
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    return NextResponse.json({ error: "tooManyAttempts" }, { status: 429 });
  }

  if (hashOtp(code, email) !== record.codeHash) {
    await prisma.loginCode.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    return NextResponse.json({ error: "wrongCode" }, { status: 400 });
  }

  await prisma.loginCode.update({
    where: { id: record.id },
    data: { consumedAt: new Date() },
  });

  // Вход и регистрация — один и тот же эндпоинт: новый ли это юзер, узнаём
  // заранее, чтобы CompleteRegistration уходил только при реальном создании.
  const isNewUser = !(await prisma.user.findUnique({ where: { email }, select: { id: true } }));
  const store = await cookies();
  const cookie = (name: string) => store.get(name)?.value || null;
  const attribution = {
    fbp: cookie(FBP_COOKIE),
    fbc: cookie(FBC_COOKIE),
    signupIp: getClientIp(req.headers),
    signupUa: req.headers.get("user-agent"),
    utmSource: cookie(UTM_COOKIES.utmSource),
    utmCampaign: cookie(UTM_COOKIES.utmCampaign),
    utmTerm: cookie(UTM_COOKIES.utmTerm),
    utmContent: cookie(UTM_COOKIES.utmContent),
  };

  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, ...attribution },
  });
  await touchUserActivity(user.id);

  if (isNewUser) {
    // После ответа: ошибка/таймаут Meta не должны задерживать или ломать вход.
    after(() =>
      sendCapiEvent({
        eventName: "CompleteRegistration",
        eventId,
        sourceUrl: req.headers.get("referer"),
        email: user.email,
        externalId: user.id,
        fbp: attribution.fbp,
        fbc: attribution.fbc,
        ip: attribution.signupIp,
        userAgent: attribution.signupUa,
      })
    );
  }

  const { value, expiresAt } = await createSessionValue(user.id);
  store.set(SESSION_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  return NextResponse.json({ ok: true, isNewUser });
}
