import type { CSSProperties } from "react";

// Общие презентационные кусочки для страниц с аналитикой (/market, /admin) —
// карточка с одним числом и подпись секции с подзаголовком.
export function KpiCard({
    label,
    value,
    accent,
}: {
    label: string;
    value: string;
    accent?: "success" | "danger";
}) {
    return (
        <div
            style={{
                border: "1px solid var(--border-strong, var(--border))",
                borderRadius: 10,
                padding: "12px 14px",
                background: "var(--surface-muted, transparent)",
            }}
        >
            <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600, marginBottom: 4 }}>{label}</div>
            <div
                style={{
                    fontSize: 22,
                    fontWeight: 800,
                    letterSpacing: "-0.01em",
                    color: accent === "success" ? "var(--success-text)" : accent === "danger" ? "var(--danger-text)" : "var(--text)",
                }}
            >
                {value}
            </div>
        </div>
    );
}

export function SectionTitle({
    title,
    subtitle,
    style,
}: {
    title: string;
    subtitle: string;
    style?: CSSProperties;
}) {
    return (
        <div style={{ marginBottom: 10, ...style }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{title}</div>
            <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{subtitle}</div>
        </div>
    );
}
