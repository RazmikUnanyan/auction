"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2 } from "lucide-react";
import { ensurePaired } from "@/lib/extension-bridge";

// Автоподключение расширения: при открытии дашборда (залогиненным) проверяет,
// привязано ли расширение к этому аккаунту, и если нет — само выпускает ключ и
// передаёт его расширению. Пользователю ничего вводить не нужно — достаточно
// установить и включить расширение. Показывает короткое уведомление только в
// момент первого подключения.
export default function ExtensionPairing({ email }: { email: string }) {
  const t = useTranslations("extension");
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ensurePaired(email).then((result) => {
      if (cancelled || result !== "connected") return;
      setConnected(true);
      setTimeout(() => setConnected(false), 6000);
    });
    return () => { cancelled = true; };
  }, [email]);

  if (!connected) return null;
  return (
    <div
      role="status"
      style={{
        position: "fixed", right: 20, bottom: 20, zIndex: 200, display: "flex", alignItems: "center", gap: 10,
        padding: "12px 16px", borderRadius: 12, background: "var(--success-bg)", color: "var(--success-text)",
        boxShadow: "var(--shadow-md)", fontSize: 14, fontWeight: 600,
      }}
    >
      <CheckCircle2 size={18} /> {t("justConnected")}
    </div>
  );
}
