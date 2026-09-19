import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendLoginCodeEmail } from "@/lib/mail";
import { isAllowedEmail } from "@/lib/auth/allowlist";
import {
  generateOtp,
  hashOtp,
  isValidEmail,
  normalizeEmail,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
} from "@/lib/auth/otp";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? normalizeEmail(body.email) : "";

  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "invalidEmail" }, { status: 400 });
  }
  if (!isAllowedEmail(email)) {
    return NextResponse.json({ error: "notAllowed" }, { status: 403 });
  }

  const lastCode = await prisma.loginCode.findFirst({
    where: { email },
    orderBy: { createdAt: "desc" },
  });
  if (lastCode && Date.now() - lastCode.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
    return NextResponse.json({ error: "tooSoon" }, { status: 429 });
  }

  const code = generateOtp();
  await prisma.loginCode.create({
    data: {
      email,
      codeHash: hashOtp(code, email),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    },
  });

  try {
    await sendLoginCodeEmail(email, code);
  } catch (e) {
    if (process.env.NODE_ENV === "production") {
      console.error("[auth] не удалось отправить код на", email, e);
      return NextResponse.json({ error: "generic" }, { status: 500 });
    }
    // Локальный dev / тестовый аккаунт Resend без подтверждённого домена
    // шлёт письма только на email владельца аккаунта — чтобы это не блокировало
    // тестирование входа под другими адресами, печатаем код в консоль сервера.
    console.warn(`[auth] письмо не отправлено (${e instanceof Error ? e.message : e}) — код для ${email}: ${code}`);
  }

  return NextResponse.json({ ok: true });
}
