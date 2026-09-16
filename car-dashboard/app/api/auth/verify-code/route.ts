import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { isAllowedEmail } from "@/lib/auth/allowlist";
import { hashOtp, isValidEmail, normalizeEmail, OTP_MAX_ATTEMPTS } from "@/lib/auth/otp";
import { createSessionValue, SESSION_COOKIE } from "@/lib/auth/session";
import { touchUserActivity } from "@/lib/auth/activity";

const CODE_RE = /^\d{6}$/;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? normalizeEmail(body.email) : "";
  const code = typeof body?.code === "string" ? body.code.trim() : "";

  if (!isValidEmail(email) || !CODE_RE.test(code)) {
    return NextResponse.json({ error: "invalidInput" }, { status: 400 });
  }
  if (!isAllowedEmail(email)) {
    return NextResponse.json({ error: "notAllowed" }, { status: 403 });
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

  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email },
  });
  await touchUserActivity(user.id);

  const { value, expiresAt } = await createSessionValue(user.id);
  const store = await cookies();
  store.set(SESSION_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  return NextResponse.json({ ok: true });
}
