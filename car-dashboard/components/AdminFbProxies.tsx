"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import type { AdminFbAccountRow } from "@/lib/admin-fb-accounts";
import { SectionTitle } from "@/components/ui/Kpi";

type Check = { label: string; org: string | null; timezone: string | null; looksHosting: boolean };
type Result = { ok: boolean; text: string; check?: Check };

// Admin: give each Facebook account its own static ISP proxy. "Check" only
// tests it (where the IP is, whose network); "Save" stores it. The bot doesn't
// work for an account on the server until it has one.
function Row({ row }: { row: AdminFbAccountRow }) {
    const t = useTranslations("admin.fbProxy");
    const router = useRouter();
    const [url, setUrl] = useState("");
    const [busy, setBusy] = useState<string | null>(null);
    const [result, setResult] = useState<Result | null>(null);

    async function call(action: "proxy-check" | "proxy-set" | "proxy-clear") {
        let force = false;
        if (action === "proxy-set" && row.connection !== null) {
            if (!window.confirm(t("confirmReplace"))) return;
            force = true;
        }
        if (action === "proxy-clear") {
            if (!window.confirm(t("confirmRemove"))) return;
            force = true;
        }
        setBusy(action);
        setResult(null);
        try {
            const res = await fetch("/api/admin/fb-proxy", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action, userId: row.userId, url: url.trim() || undefined, force }),
            });
            const json = (await res.json().catch(() => ({}))) as { error?: string; check?: Check; removed?: boolean };
            if (!res.ok) return setResult({ ok: false, text: json.error ?? t("failed") });
            if (action === "proxy-clear") setResult({ ok: true, text: t("removed") });
            else setResult({ ok: true, text: action === "proxy-set" ? t("saved") : t("checked"), check: json.check });
            if (action !== "proxy-check") {
                setUrl("");
                router.refresh();
            }
        } catch {
            setResult({ ok: false, text: t("failed") });
        } finally {
            setBusy(null);
        }
    }

    const hasUrl = url.trim().length > 0;
    return (
        <tr>
            <td>{row.email}</td>
            <td style={{ whiteSpace: "nowrap" }}>{t(`status.${row.status}` as "status.connected")}</td>
            <td>{row.connection === null ? <span style={{ color: "var(--danger-text, #b42318)" }}>{t("none")}</span> : row.connection || t("set")}</td>
            <td style={{ minWidth: 380 }}>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <input
                        className="input"
                        style={{ flex: "1 1 220px", minWidth: 200 }}
                        placeholder="http://login:password@host:port"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                    />
                    <button type="button" className="btn btn-outline btn-sm" disabled={!hasUrl || busy !== null} onClick={() => call("proxy-check")}>
                        {busy === "proxy-check" ? t("checking") : t("check")}
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" disabled={!hasUrl || busy !== null} onClick={() => call("proxy-set")}>
                        {busy === "proxy-set" ? t("saving") : row.connection === null ? t("save") : t("replace")}
                    </button>
                    {row.connection !== null && (
                        <button type="button" className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => call("proxy-clear")}>
                            {t("remove")}
                        </button>
                    )}
                </div>
                {result && (
                    <div style={{ fontSize: 12.5, marginTop: 6, color: result.ok ? "var(--text)" : "var(--danger-text, #b42318)" }}>
                        {result.text}
                        {result.check && (
                            <>
                                {" "}<strong>{result.check.label}</strong> · {result.check.org ?? t("unknownNetwork")} · {result.check.timezone ?? "?"}
                                {result.check.looksHosting && <div style={{ color: "var(--danger-text, #b42318)", fontWeight: 600 }}>{t("hostingWarning")}</div>}
                            </>
                        )}
                    </div>
                )}
            </td>
        </tr>
    );
}

export default function AdminFbProxies({ accounts }: { accounts: AdminFbAccountRow[] }) {
    const t = useTranslations("admin.fbProxy");
    const missing = accounts.filter((a) => a.connection === null).length;
    return (
        <div className="card" style={{ padding: 20, marginBottom: 16 }}>
            <SectionTitle title={t("title")} subtitle={t("subtitle", { count: accounts.length, missing })} />
            <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 12px" }}>{t("hint")}</p>
            {accounts.length === 0 ? (
                <div style={{ fontSize: 13.5, color: "var(--text-muted)" }}>{t("empty")}</div>
            ) : (
                <div className="table-wrap">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th style={{ cursor: "default" }}>{t("headers.email")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.status")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.connection")}</th>
                                <th style={{ cursor: "default" }}>{t("headers.proxy")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {accounts.map((a) => <Row key={a.userId} row={a} />)}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
