"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, Download, Loader2, Plug } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { checkPairing, pairExtension, pingExtension } from "@/lib/extension-bridge";
import { EXTENSION_STORE_URL } from "@/lib/extension-store";

// Состояние расширения на главной (дашборде) — одна строка: установлено ли и
// подключено ли к этому аккаунту. Само подключение происходит автоматически
// при открытии дашборда (ExtensionPairing в layout); здесь — кнопки на случай,
// если расширения нет ("Добавить в Chrome") или подключение не прошло
// ("Подключить заново"). Ответы на частые вопросы — на странице /faq.
type State = "checking" | "missing" | "unpaired" | "ok";

export default function ExtensionStatusBar({ email }: { email: string }) {
  const t = useTranslations("extension");
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);

  const check = useCallback(async (): Promise<State> => {
    if (!(await pingExtension(3000))) return "missing";
    return (await checkPairing(email)) === "paired" ? "ok" : "unpaired";
  }, [email]);

  useEffect(() => {
    let cancelled = false;
    check().then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [check]);

  async function reconnect() {
    setBusy(true);
    await pairExtension();
    setState(await check());
    setBusy(false);
  }

  const faqLink = (
    <Link href="/faq" className="ext-bar-faq">
      {t("faqLink")}
    </Link>
  );

  if (state === "checking") {
    return (
      <div className="ext-bar" role="status">
        <Loader2 size={15} className="spin" />
        <span>{t("statusChecking")}</span>
      </div>
    );
  }

  if (state === "ok") {
    return (
      <div className="ext-bar is-ok" role="status">
        <CheckCircle2 size={15} />
        <span>{t("statusOk")}</span>
        <span className="ext-bar-spacer" />
        {faqLink}
      </div>
    );
  }

  return (
    <div className="ext-bar is-warn" role="alert">
      {state === "missing" ? <AlertTriangle size={15} /> : <Plug size={15} />}
      <span className="ext-bar-text">{state === "missing" ? t("statusMissing") : t("statusUnpaired")}</span>
      <span className="ext-bar-spacer" />
      {faqLink}
      {state === "missing" ? (
        <a href={EXTENSION_STORE_URL} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm ext-bar-btn">
          <Download size={14} /> {t("storeBtn")}
        </a>
      ) : (
        <button type="button" className="btn btn-primary btn-sm ext-bar-btn" onClick={reconnect} disabled={busy}>
          {busy ? t("connecting") : t("connectAgain")}
        </button>
      )}
    </div>
  );
}
