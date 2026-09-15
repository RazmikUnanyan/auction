import { getTranslations } from "next-intl/server";
import LoginForm from "@/components/LoginForm";

export default async function LoginPage() {
    const t = await getTranslations("auth");

    return (
        <div className="auth-screen">
            <div className="card auth-card">
                <div className="auth-title">{t("title")}</div>
                <div className="auth-subtitle">{t("subtitle")}</div>
                <LoginForm />
            </div>
        </div>
    );
}
