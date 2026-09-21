"use client";

import { useEffect, useRef, useState } from "react";

// Скриншот для инструкции из public/extension-guide/. Пока файла нет, показывает
// пунктирную заглушку с именем файла — положи картинку в public, и она появится сама.
export default function GuideImage({ file, alt, hint }: { file: string; alt: string; hint: string }) {
    const [missing, setMissing] = useState(false);
    const ref = useRef<HTMLImageElement>(null);

    // Картинка могла не загрузиться ещё до гидрации — onError тогда не сработает.
    useEffect(() => {
        const img = ref.current;
        if (img && img.complete && img.naturalWidth === 0) setMissing(true);
    }, []);

    if (missing) {
        return (
            <div
                style={{
                    marginTop: 12,
                    border: "2px dashed var(--border, #cbd5e1)",
                    borderRadius: 10,
                    padding: "28px 16px",
                    textAlign: "center",
                    fontSize: 13,
                    color: "var(--text-muted)",
                    background: "var(--surface-2, transparent)",
                }}
            >
                <div style={{ fontWeight: 600, marginBottom: 4 }}>{hint}</div>
                <code>public/extension-guide/{file}</code>
            </div>
        );
    }

    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            ref={ref}
            src={`/extension-guide/${file}`}
            alt={alt}
            onError={() => setMissing(true)}
            style={{ display: "block", marginTop: 12, maxWidth: "100%", borderRadius: 10, border: "1px solid var(--border, #e2e8f0)" }}
        />
    );
}
