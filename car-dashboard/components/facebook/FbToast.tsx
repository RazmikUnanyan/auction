"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, X } from "lucide-react";

// Minimal toasts for the /facebook module (the app has none). Auto-dismiss
// after 5 s; errors stay 8 s.
type Toast = { id: number; kind: "success" | "error" | "info"; text: string };
type ToastApi = { show: (text: string, kind?: Toast["kind"]) => void };

const ToastContext = createContext<ToastApi>({ show: () => undefined });

export function useFbToast(): ToastApi {
    return useContext(ToastContext);
}

export function FbToastProvider({ children }: { children: ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
    const show = useCallback(
        (text: string, kind: Toast["kind"] = "success") => {
            const id = Date.now() + Math.random();
            setToasts((t) => [...t.slice(-3), { id, kind, text }]);
            setTimeout(() => dismiss(id), kind === "error" ? 8000 : 5000);
        },
        [dismiss]
    );
    const api = useMemo(() => ({ show }), [show]);

    return (
        <ToastContext.Provider value={api}>
            {children}
            <div className="fbm-toasts" aria-live="polite">
                {toasts.map((t) => (
                    <div key={t.id} className={`fbm-toast fbm-toast--${t.kind}`} role={t.kind === "error" ? "alert" : "status"}>
                        {t.kind === "error" ? <CircleAlert size={16} /> : <CheckCircle2 size={16} />}
                        <span>{t.text}</span>
                        <button type="button" className="fbm-toast-x" onClick={() => dismiss(t.id)} aria-label="Dismiss">
                            <X size={14} />
                        </button>
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    );
}
