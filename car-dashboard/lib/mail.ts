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
  const { error } = await getClient().emails.send({
    from,
    to: email,
    subject: `${code} — код для входа в Auction Flip`,
    text: `Твой код для входа: ${code}\n\nОн действует 10 минут. Если ты не запрашивал вход — просто игнорируй это письмо.`,
    html: `
      <div style="font-family: -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif; max-width: 420px; margin: 0 auto; padding: 24px;">
        <p style="font-size: 14px; color: #475569; margin: 0 0 16px;">Код для входа в Auction Flip:</p>
        <div style="font-size: 32px; font-weight: 700; letter-spacing: 0.08em; color: #0f172a; margin-bottom: 16px;">${code}</div>
        <p style="font-size: 13px; color: #64748b; margin: 0;">Код действует 10 минут. Если ты не запрашивал вход — просто игнорируй это письмо.</p>
      </div>
    `,
  });

  if (error) {
    throw new Error(error.message ?? "Resend send failed");
  }
}
