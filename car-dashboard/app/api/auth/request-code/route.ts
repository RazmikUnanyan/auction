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

  await sendLoginCodeEmail(email, code);

  return NextResponse.json({ ok: true });
}
