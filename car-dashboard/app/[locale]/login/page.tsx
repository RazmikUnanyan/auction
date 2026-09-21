import { getTranslations } from "next-intl/server";
import LoginForm from "@/components/LoginForm";

export default async function LoginPage() {
    const t = await getTranslations("auth");

    return (
        <div className="auth-screen">
            <div className="card auth-card">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/logo-mark.png" alt="Auction Flip" width={48} height={48} className="brand-logo" style={{ marginBottom: 12 }} />
                <div className="auth-title">{t("title")}</div>
                <div className="auth-subtitle">{t("subtitle")}</div>
                <LoginForm />
            </div>
        </div>
    );
}
