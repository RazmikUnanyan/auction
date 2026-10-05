"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { trackPixel } from "@/lib/meta-pixel";

type Step = "email" | "code";

const RESEND_COOLDOWN_SECONDS = 60;
const KNOWN_ERRORS = ["invalidEmail", "tooSoon", "invalidInput", "expired", "tooManyAttempts", "wrongCode"];

function Consent() {
    const t = useTranslations("auth");
    const [before, rest] = t.raw("consent").split("{terms}");
    const [between, after] = rest.split("{privacy}");
    return (
        <p className="auth-consent">
            {before}
            <Link href="/terms" className="link" target="_blank">{t("termsLink")}</Link>
            {between}
            <Link href="/privacy" className="link" target="_blank">{t("privacyLink")}</Link>
            {after}
        </p>
    );
}

export default function LoginForm() {
    const t = useTranslations("auth");
    const router = useRouter();

    const [step, setStep] = useState<Step>("email");
    const [email, setEmail] = useState("");
    const [code, setCode] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [cooldown, setCooldown] = useState(0);
    const codeInputRef = useRef<HTMLInputElement>(null);

    function errorMessage(code: string | undefined) {
        if (code && KNOWN_ERRORS.includes(code)) return t(`errors.${code}`);
        return t("errors.generic");
    }

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setInterval(() => setCooldown((v) => Math.max(0, v - 1)), 1000);
        return () => clearInterval(timer);
    }, [cooldown]);

    useEffect(() => {
        if (step === "code") codeInputRef.current?.focus();
    }, [step]);

    async function requestCode(e?: React.FormEvent) {
        e?.preventDefault();
        setError(null);
        setLoading(true);
        try {
            const res = await fetch("/api/auth/request-code", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email }),
            });
            const data = await res.json();
            if (!res.ok) {
                setError(errorMessage(data.error));
                return;
            }
            setStep("code");
            setCode("");
            setCooldown(RESEND_COOLDOWN_SECONDS);
        } catch {
            setError(t("errors.generic"));
        } finally {
            setLoading(false);
        }
    }

    async function verifyCode(e: React.FormEvent) {
        e.preventDefault();
        setError(null);
        setLoading(true);
        // Общий eventId для браузерного пикселя и Conversions API — Meta
        // склеит два CompleteRegistration в одно (дедупликация).
        const eventId = crypto.randomUUID();
        try {
            const res = await fetch("/api/auth/verify-code", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, code, eventId }),
            });
            const data = await res.json();
            if (!res.ok) {
                setError(errorMessage(data.error));
                return;
            }
            // Только для нового аккаунта: обычный вход — не регистрация.
            if (data.isNewUser) trackPixel("CompleteRegistration", {}, eventId);
            router.push("/");
            router.refresh();
        } catch {
            setError(t("errors.generic"));
        } finally {
            setLoading(false);
        }
    }

    if (step === "email") {
        return (
            <form onSubmit={requestCode} className="auth-form">
                <label className="field-label" htmlFor="email">{t("emailLabel")}</label>
                <input
                    id="email"
                    type="email"
                    className="input"
                    placeholder={t("emailPlaceholder")}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoFocus
                    required
                />
                {error && <div className="auth-error">{error}</div>}
                <button type="submit" className="btn btn-primary auth-submit" disabled={loading || !email}>
                    {loading ? t("sending") : t("sendCode")}
                </button>
                <Consent />
            </form>
        );
    }

    return (
        <form onSubmit={verifyCode} className="auth-form">
            <div className="auth-sent-to">{t("codeSentTo", { email })}</div>
            <label className="field-label" htmlFor="code">{t("codeLabel")}</label>
            <input
                id="code"
                ref={codeInputRef}
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                className="input auth-code-input"
                placeholder={t("codePlaceholder")}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                required
            />
            {error && <div className="auth-error">{error}</div>}
            <button type="submit" className="btn btn-primary auth-submit" disabled={loading || code.length !== 6}>
                {loading ? t("verifying") : t("verify")}
            </button>
            <div className="auth-actions">
                <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                        setStep("email");
                        setError(null);
                    }}
                >
                    {t("changeEmail")}
                </button>
                <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={cooldown > 0 || loading}
                    onClick={() => requestCode()}
                >
                    {cooldown > 0 ? t("resendIn", { seconds: cooldown }) : t("resendCode")}
                </button>
            </div>
        </form>
    );
}
