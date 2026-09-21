import { Resend } from "resend";

let client: Resend | null = null;

function getClient() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("RESEND_API_KEY не настроен на сервере (добавь в .env и в переменные окружения Vercel).");
  }
  client ??= new Resend(apiKey);
  return client;
}

export async function sendLoginCodeEmail(email: string, code: string) {
  const from = process.env.EMAIL_FROM ?? "Auction Flip <onboarding@resend.dev>";

  // Resend SDK не кидает исключение при ошибке — возвращает { data, error }.
  // Раньше это игнорировалось, и роут отвечал 200, даже если письмо не ушло
  // (например, тестовый аккаунт Resend без подтверждённого домена шлёт
  // только на email владельца аккаунта — см. request-code/route.ts).
  // Письмо всегда на английском (основной язык продукта).
  const { error } = await getClient().emails.send({
    from,
    to: email,
    subject: `${code} is your Auction Flip sign-in code`,
    text: `Your sign-in code: ${code}\n\nIt is valid for 10 minutes. If you did not request it, just ignore this email.`,
    html: `
      <div style="font-family: -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif; max-width: 420px; margin: 0 auto; padding: 24px;">
        <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">Your Auction Flip sign-in code:</p>
        <div style="font-size: 32px; font-weight: 700; letter-spacing: 0.08em; color: #0f172a; margin-bottom: 16px;">${code}</div>
        <p style="font-size: 13px; color: #64748b; margin: 0;">The code is valid for 10 minutes. If you did not request it, just ignore this email.</p>
      </div>
    `,
  });

  if (error) {
    throw new Error(error.message ?? "Resend send failed");
  }
}
