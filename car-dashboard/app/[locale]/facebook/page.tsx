import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { CheckCircle2, Circle } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { getFbLocale } from "@/lib/facebook/locale";
import { getFbUser } from "@/lib/facebook/auth";
import { getOverview } from "@/lib/facebook/overview";

const STEPS = [
    { key: "connect", href: "/facebook/settings", ready: true },
    { key: "sync", href: "/facebook/groups", ready: true },
    { key: "pick", href: "/facebook/groups", ready: true },
    { key: "addCar", href: "/facebook/cars?add=1", ready: true },
    { key: "publish", href: "/facebook/cars", ready: false },
] as const;

export default async function FacebookOverviewPage() {
    const user = await getFbUser();
    if (!user) notFound();
    const locale = await getFbLocale();
    const t = await getTranslations({ locale, namespace: "facebook.overview" });
    const format = await getFormatter({ locale });
    const data = await getOverview(user.id);
    const doneCount = STEPS.filter((s) => data.steps[s.key]).length;
    const nextStep = STEPS.find((s) => !data.steps[s.key]);

    return (
        <div className="fbm-stack">
            {doneCount < STEPS.length && (
                <section className="card fbm-card" aria-labelledby="fbm-onboarding">
                    <div className="fbm-card-head">
                        <h2 id="fbm-onboarding" className="fbm-h2">{t("onboardingTitle")}</h2>
                        <span className="fbm-muted">{t("onboardingProgress", { done: doneCount, total: STEPS.length })}</span>
                    </div>
                    <ol className="fbm-steps">
                        {STEPS.map((step, i) => {
                            const done = data.steps[step.key];
                            const isNext = step === nextStep;
                            return (
                                <li key={step.key} className={"fbm-step" + (done ? " is-done" : "") + (isNext ? " is-next" : "")}>
                                    {done ? <CheckCircle2 size={20} className="fbm-step-icon" /> : <Circle size={20} className="fbm-step-icon" />}
                                    <div className="fbm-step-body">
                                        <div className="fbm-step-title">{i + 1}. {t(`steps.${step.key}.title`)}</div>
                                        <div className="fbm-muted">{t(`steps.${step.key}.hint`)}</div>
                                    </div>
                                    {!done && (step.ready ? (
                                        <Link href={step.href} className={"btn btn-sm " + (isNext ? "btn-primary" : "btn-outline")}>
                                            {t(`steps.${step.key}.action`)}
                                        </Link>
                                    ) : (
                                        <span className="badge badge-neutral" title={t("soonHint")}>{t("soon")}</span>
                                    ))}
                                </li>
                            );
                        })}
                    </ol>
                </section>
            )}

            <section className="fbm-kpis" aria-label={t("summary")}>
                <div className="card fbm-kpi">
                    <div className="fbm-kpi-label">{t("kpi.account")}</div>
                    <div className="fbm-kpi-value">{t(`accountStatus.${data.paused ? "paused" : (data.accountStatus ?? "none")}`)}</div>
                </div>
                <div className="card fbm-kpi">
                    <div className="fbm-kpi-label">{t("kpi.listings")}</div>
                    <div className="fbm-kpi-value">{data.listed}<span className="fbm-kpi-of"> / {data.cars}</span></div>
                </div>
                <div className="card fbm-kpi">
                    <div className="fbm-kpi-label">{t("kpi.postsToday")}</div>
                    <div className="fbm-kpi-value">{data.postsToday.published}</div>
                    <div className="fbm-muted">{t("kpi.pending", { count: data.postsToday.pending })}</div>
                </div>
            </section>

            <div className="fbm-grid-2">
                <section className="card fbm-card">
                    <h2 className="fbm-h2">{t("nextPosts")}</h2>
                    {data.nextPosts.length === 0 ? (
                        <p className="fbm-muted fbm-empty-line">{t("nextPostsEmpty")}</p>
                    ) : (
                        <ul className="fbm-list">
                            {data.nextPosts.map((p) => (
                                <li key={p.id}>
                                    <span className="fbm-mono">{format.dateTime(new Date(p.plannedAt), { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>
                                    <span>{p.carTitle}</span>
                                    <span className="fbm-muted">→ {p.groupName}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
                <section className="card fbm-card">
                    <h2 className="fbm-h2">{t("attention")}</h2>
                    {data.failedJobs.length === 0 ? (
                        <p className="fbm-muted fbm-empty-line">{t("attentionEmpty")}</p>
                    ) : (
                        <ul className="fbm-list">
                            {data.failedJobs.map((j) => (
                                <li key={j.id}>
                                    <span className="badge badge-danger">{t(`jobTypes.${j.type}`)}</span>
                                    <span>{j.userMessage ?? t("unknownFailure")}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>
        </div>
    );
}
