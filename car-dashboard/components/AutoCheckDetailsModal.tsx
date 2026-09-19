"use client";

import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import {
    asAutoCheckProblems,
    asAutoCheckRecalls,
    asAutoCheckOdometerChecks,
    asAutoCheckHistoryEvents,
    getFlaggedProblems,
    getMileageDiscrepancy,
} from "@/lib/autocheck";

function Row({ label, value }: { label: string; value: string | number | null | undefined }) {
    if (value === null || value === undefined || value === "") return null;
    return (
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderBottom: "1px solid var(--border)", fontSize: 13.5 }}>
            <span style={{ color: "var(--text-muted)" }}>{label}</span>
            <span style={{ fontWeight: 600, textAlign: "right" }}>{value}</span>
        </div>
    );
}

export default function AutoCheckDetailsModal({ car, onClose }: { car: CarWithParsed; onClose: () => void }) {
    const t = useTranslations("autocheck");
    const tCommon = useTranslations("common");
    const problems = asAutoCheckProblems(car.autoCheckProblems);
    const flagged = new Set(getFlaggedProblems(car));
    const mileageDiff = getMileageDiscrepancy(car);
    const recalls = asAutoCheckRecalls(car.autoCheckRecalls);
    const odometerChecks = asAutoCheckOdometerChecks(car.autoCheckOdometerChecks);
    const historyEvents = asAutoCheckHistoryEvents(car.autoCheckHistoryEvents);
    const historyColumns = Array.from(new Set(historyEvents.flatMap((e) => Object.keys(e))));

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-panel" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{t("modalTitle")}</div>
                    <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label={tCommon("cancel")}>
                        <X size={16} />
                    </button>
                </div>

                <div className="modal-body">
                    <Row label={t("vin")} value={car.autoCheckVin} />
                    <Row label={t("vehicleClass")} value={car.autoCheckClass} />
                    <Row label={t("vehicleAge")} value={car.autoCheckAge} />
                    <Row label={t("lastState")} value={car.autoCheckLastState} />
                    <Row label={t("titleNumber")} value={car.autoCheckTitleNumber} />
                    <Row label={t("ownerStartDate")} value={car.autoCheckOwnerStartDate} />
                    <Row label={t("lastEventDate")} value={car.autoCheckLastEventDate} />
                    <Row label={t("odometer")} value={car.autoCheckOdometer !== null ? car.autoCheckOdometer.toLocaleString() : null} />
                    <Row label={t("odometerDate")} value={car.autoCheckOdometerDate} />
                    <Row label={t("recordCount")} value={car.autoCheckRecordCount} />
                    <Row label={t("fetchedAt")} value={car.autoCheckFetchedAt ? new Date(car.autoCheckFetchedAt).toLocaleString() : null} />

                    {mileageDiff !== null && (
                        <div style={{ marginTop: 10, padding: "8px 10px", borderRadius: 8, background: "var(--danger-bg)", color: "var(--danger-text)", fontSize: 12.5 }}>
                            {t("mileageDiscrepancy", { diff: mileageDiff.toLocaleString() })}
                        </div>
                    )}

                    <div style={{ fontSize: 13, fontWeight: 600, marginTop: 16, marginBottom: 8 }}>{t("problemsTitle")}</div>
                    {problems && Object.keys(problems).length > 0 ? (
                        <div>
                            {Object.entries(problems).map(([key, value]) => (
                                <div
                                    key={key}
                                    style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        gap: 12,
                                        padding: "6px 0",
                                        borderBottom: "1px solid var(--border)",
                                        fontSize: 13,
                                    }}
                                >
                                    <span>{key}</span>
                                    <span
                                        className={"badge " + (flagged.has(key) ? "badge-danger" : "badge-success")}
                                    >
                                        {value}
                                    </span>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p style={{ color: "var(--text-muted)", fontSize: 13 }}>{t("noProblems")}</p>
                    )}

                    {recalls.length > 0 && (
                        <>
                            <div style={{ fontSize: 13, fontWeight: 600, marginTop: 16, marginBottom: 8 }}>{t("recallsTitle")}</div>
                            <div style={{ overflowX: "auto" }}>
                                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                                    <thead>
                                        <tr style={{ textAlign: "left", color: "var(--text-muted)" }}>
                                            <th style={{ padding: "4px 8px 4px 0" }}>{t("recallDate")}</th>
                                            <th style={{ padding: "4px 8px" }}>{t("recallType")}</th>
                                            <th style={{ padding: "4px 8px" }}>{t("recallNumber")}</th>
                                            <th style={{ padding: "4px 0 4px 8px" }}>{t("recallDescription")}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {recalls.map((r, i) => (
                                            <tr key={i} style={{ borderTop: "1px solid var(--border)" }}>
                                                <td style={{ padding: "6px 8px 6px 0", whiteSpace: "nowrap" }}>{r.date}</td>
                                                <td style={{ padding: "6px 8px" }}>{r.type}</td>
                                                <td style={{ padding: "6px 8px" }}>{r.number}</td>
                                                <td style={{ padding: "6px 0 6px 8px" }}>{r.description}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}

                    {odometerChecks.length > 0 && (
                        <>
                            <div style={{ fontSize: 13, fontWeight: 600, marginTop: 16, marginBottom: 8 }}>{t("odometerChecksTitle")}</div>
                            <div>
                                {odometerChecks.map((c, i) => (
                                    <div
                                        key={i}
                                        style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderBottom: "1px solid var(--border)", fontSize: 13 }}
                                    >
                                        <span>{c.title}</span>
                                        <span style={{ fontWeight: 600, textAlign: "right" }}>{c.result}</span>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}

                    {historyEvents.length > 0 && (
                        <>
                            <div style={{ fontSize: 13, fontWeight: 600, marginTop: 16, marginBottom: 8 }}>
                                {t("historyEventsTitle", { count: historyEvents.length })}
                            </div>
                            <div style={{ overflowX: "auto", maxHeight: 260, overflowY: "auto" }}>
                                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                                    <thead>
                                        <tr style={{ textAlign: "left", color: "var(--text-muted)" }}>
                                            {historyColumns.map((col) => (
                                                <th key={col} style={{ padding: "4px 8px", whiteSpace: "nowrap" }}>{col}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {historyEvents.map((event, i) => (
                                            <tr key={i} style={{ borderTop: "1px solid var(--border)" }}>
                                                {historyColumns.map((col) => (
                                                    <td key={col} style={{ padding: "6px 8px" }}>{event[col] ?? ""}</td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
