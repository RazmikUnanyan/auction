"use client";

import { useCallback, useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { CarFront, ExternalLink, Flame, LineChart, Loader2, Search, ScanSearch, Share2, Users } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import type { CarWithParsed } from "@/lib/car";
import type { Heat } from "@/lib/fb-heat";
import { toNumber } from "@/lib/car-line";
import { searchOnFacebookMarketplace } from "@/lib/facebook";
import CarThumb from "@/components/ui/CarThumb";
import { fbListingHref } from "@/components/VehicleCard";
import PublishToFacebookModal from "@/components/PublishToFacebookModal";
import FbDemandModal from "@/components/FbDemandModal";
import CarShareModal from "@/components/facebook/CarShareModal";
import type { FbGroupDto } from "@/lib/facebook/groups";
import type { ShareSummary } from "@/lib/facebook/share";
import { SHAREABLE_STATUSES, isPublished, listingUrl } from "@/lib/facebook/shareRules";
import type { JobDto } from "@/lib/facebook/account";
import { useJobPolling } from "@/components/facebook/useJobPolling";
import { useFbToast } from "@/components/facebook/FbToast";

// "Cars" tab of the Facebook page: the cars of My Cars, with only what matters
// for Facebook — price on Facebook, status, demand (messages / saves / clicks
// synced by the extension), "Group posts" (opens the car's group posting,
// disabled until the car is published) and the actions: "Publish to Facebook"
// (the same button + modal as My Cars had) or the listing link, "See similar".

const STATUS_ORDER = ["new", "bought", "listed", "testing", "sold"];

function carName(c: CarWithParsed) {
    return [c.year, c.make, c.model].filter(Boolean).join(" ") || c.vin || "—";
}

// Hot / Warm / Cold from lib/fb-heat.ts; the numbers themselves are in the demand modal.
function DemandIndicator({ heat, messages }: { heat: Heat | null; messages: number }) {
    const t = useTranslations("facebook.cars");
    const tCard = useTranslations("vehicleCard");
    if (!heat) {
        return messages > 0 ? <span className="vc-heat is-cold">{t("heatCold")}</span> : <span className="fbv-muted-cell">{t("noDemand")}</span>;
    }
    const hint = tCard("heatHint", { messages: heat.messages, saves: heat.saves, clicks: heat.clicks, days: heat.days, perDay: heat.perDay });
    return (
        <span className={"vc-heat is-" + heat.level} title={hint}>
            {heat.level !== "cold" && <Flame size={13} />} {heat.level === "hot" ? tCard("heatHot") : heat.level === "warm" ? tCard("heatWarm") : t("heatCold")}
        </span>
    );
}

// A published car (listed / testing) whose listing link isn't known yet: the
// bot reads Your listings on Marketplace and saves the link itself.
function FindListingButton({ finding, disabled, onFind }: { finding: boolean; disabled: boolean; onFind: () => void }) {
    const t = useTranslations("facebook.share");
    return (
        <button type="button" className="fbv-share-btn is-find" onClick={onFind} disabled={finding || disabled} title={disabled ? t("findNeedsBot") : t("findHint")}>
            {finding ? <Loader2 size={14} className="fbv-spin" /> : <ScanSearch size={14} />}
            {finding ? t("finding") : t("find")}
        </button>
    );
}

// "Group posts" button: disabled until the car is published on Marketplace;
// once set up it shows how many groups and whether sharing is on.
function ShareButton({ summary, published, onOpen }: { summary: ShareSummary | undefined; published: boolean; onOpen: () => void }) {
    const t = useTranslations("facebook.share");
    const active = Boolean(summary && summary.groups > 0);
    return (
        <button
            type="button"
            className={"fbv-share-btn" + (active && summary?.enabled ? " is-on" : "")}
            onClick={onOpen}
            disabled={!published}
            title={published ? undefined : t("notPublished")}
        >
            {active ? <span className={"fbv-share-dot" + (summary?.enabled ? "" : " is-off")} aria-hidden /> : <Users size={14} />}
            {active ? (summary?.enabled ? t("buttonCount", { count: summary.groups }) : t("buttonOff")) : t("button")}
        </button>
    );
}

export default function FbCarsTable({
    cars,
    fbPrices,
    inquiryCounts,
    heat,
    isAdmin,
    shares: initialShares,
    groups: initialGroups,
    timezone,
    connected,
}: {
    cars: CarWithParsed[];
    fbPrices: Record<string, number>;
    inquiryCounts: Record<string, number>;
    heat: Record<string, Heat>;
    isAdmin: boolean;
    shares: Record<string, ShareSummary>;
    groups: FbGroupDto[];
    timezone: string;
    connected: boolean;
}) {
    const tShare = useTranslations("facebook.share");
    const [shares, setShares] = useState(initialShares);
    const [groups, setGroups] = useState(initialGroups);
    const [shareId, setShareId] = useState<string | null>(null);
    const router = useRouter();
    const toast = useFbToast();
    const [findJob, setFindJob] = useState<JobDto | null>(null);
    const findCurrent = useJobPolling(findJob, (job) => {
        toast.show(job.userMessage ?? (job.status === "succeeded" ? tShare("findDone") : tShare("findFailed")), job.status === "succeeded" ? "success" : "error");
        router.refresh();
    });
    const finding = findCurrent?.status === "queued" || findCurrent?.status === "running";
    const findListing = async () => {
        try {
            const resp = await fetch("/api/facebook/listings/find", { method: "POST" });
            const body = (await resp.json().catch(() => null)) as { job?: JobDto; error?: string } | null;
            if (!resp.ok || !body?.job) throw new Error(body?.error ?? tShare("findFailed"));
            setFindJob(body.job);
        } catch (e) {
            toast.show(e instanceof Error ? e.message : tShare("findFailed"), "error");
        }
    };
    const t = useTranslations("facebook.cars");
    const tStatus = useTranslations("statuses");
    const tAnalysis = useTranslations("analysis");
    const tCard = useTranslations("vehicleCard");
    const format = useFormatter();
    const [query, setQuery] = useState("");
    const [status, setStatus] = useState<string>("all");
    const [publishId, setPublishId] = useState<string | null>(null);
    const [demandId, setDemandId] = useState<string | null>(null);

    const counts = useMemo(() => {
        const m: Record<string, number> = { all: cars.length };
        for (const c of cars) m[c.status] = (m[c.status] ?? 0) + 1;
        return m;
    }, [cars]);

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        return cars.filter((c) => {
            if (status !== "all" && c.status !== status) return false;
            return !q || [c.vin, c.year, c.make, c.model, c.trim].filter(Boolean).join(" ").toLowerCase().includes(q);
        });
    }, [cars, query, status]);

    const price = (c: CarWithParsed) => fbPrices[c.id] ?? c.aiTargetPrice ?? (toNumber(c.price) || null);
    const money = (n: number) => format.number(n, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
    const demandCar = demandId ? cars.find((c) => c.id === demandId) : null;
    const shareCar = shareId ? cars.find((c) => c.id === shareId) : null;
    const closeShare = useCallback(() => setShareId(null), []);

    return (
        <section className="fbv-panel" aria-label={t("panelLabel")}>
            <div className="fbv-toolbar">
                <div className="seg" role="group" aria-label={t("statusFilter")}>
                    {["all", ...STATUS_ORDER].filter((s) => s === "all" || counts[s]).map((s) => (
                        <button key={s} type="button" className={"seg-btn" + (status === s ? " is-active" : "")} aria-pressed={status === s} onClick={() => setStatus(s)}>
                            {s === "all" ? t("all") : tStatus(s)} <span className="seg-count">{counts[s] ?? 0}</span>
                        </button>
                    ))}
                </div>
                <div className="inv-spacer" />
                <div className="inv-search fbv-inv-search">
                    <Search size={15} className="inv-search-icon" aria-hidden />
                    <input className="inv-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
                </div>
            </div>

            {cars.length === 0 ? (
                <div className="fbv-empty">
                    <CarFront size={28} aria-hidden />
                    <strong>{t("emptyTitle")}</strong>
                    <span>{t("emptyText")}</span>
                </div>
            ) : (
                <div className="fbv-table-wrap">
                    <table className="fbv-table fbv-table--fbcars">
                        <colgroup>
                            <col />
                            <col style={{ width: 120 }} />
                            <col style={{ width: 120 }} />
                            <col style={{ width: 220 }} />
                            <col style={{ width: 160 }} />
                            <col style={{ width: 130 }} />
                        </colgroup>
                        <thead>
                            <tr>
                                <th scope="col">{t("col.car")}</th>
                                <th scope="col" className="num">{t("col.price")}</th>
                                <th scope="col">{t("col.status")}</th>
                                <th scope="col">{t("col.demand")}</th>
                                <th scope="col">{tShare("col")}</th>
                                <th scope="col"><span className="sr-only">{t("col.actions")}</span></th>
                            </tr>
                        </thead>
                        <tbody>
                            {visible.map((c) => {
                                const href = fbListingHref(c);
                                const p = price(c);
                                return (
                                    <tr key={c.id} className="fbv-row">
                                        <td>
                                            <div className="fbv-car">
                                                <CarThumb carId={c.id} className="fbv-thumb" />
                                                <div className="fbv-car-text">
                                                    <Link href={`/cars/${c.id}`} className="fbv-car-title">{carName(c)}{c.trim ? ` ${c.trim}` : ""}</Link>
                                                    <div className="fbv-vin">{c.vin}</div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="num fbv-td-price">{p ? <strong>{money(p)}</strong> : <span className="fbv-muted-cell">—</span>}</td>
                                        <td className="fbv-td-status">
                                            <span className="fbv-status"><span className={`vr-status-dot is-${c.status}`} aria-hidden />{tStatus(c.status)}</span>
                                        </td>
                                        <td>
                                            <div className="fbv-demand">
                                                <DemandIndicator heat={heat[c.id] ?? null} messages={inquiryCounts[c.id] ?? 0} />
                                                <button type="button" className="btn btn-sm btn-outline" onClick={() => setDemandId(c.id)}>
                                                    <LineChart size={14} /> {t("demandOpen")}
                                                </button>
                                            </div>
                                        </td>
                                        <td>
                                            {(SHAREABLE_STATUSES as readonly string[]).includes(c.status) && !c.fbListingId ? (
                                                <FindListingButton finding={finding} disabled={!connected} onFind={findListing} />
                                            ) : (
                                                <ShareButton summary={shares[c.id]} published={isPublished(c)} onOpen={() => setShareId(c.id)} />
                                            )}
                                        </td>
                                        <td>
                                            <div className="fbv-row-actions">
                                                {href && isPublished(c) && (
                                                    <button type="button" className="vr-icon" onClick={findListing} disabled={finding || !connected} title={tShare("checkHint")} aria-label={tShare("check")}>
                                                        {finding ? <Loader2 size={15} className="fbv-spin" /> : <ScanSearch size={15} />}
                                                    </button>
                                                )}
                                                {href ? (
                                                    <a className="vr-icon vr-icon--accent" href={href} target="_blank" rel="noreferrer" title={tCard("openFbListing")} aria-label={tCard("openFbListing")}>
                                                        <ExternalLink size={15} />
                                                    </a>
                                                ) : (
                                                    <button type="button" className="vr-icon vr-icon--accent" onClick={() => setPublishId(c.id)} title={tAnalysis("publishToFacebook")} aria-label={tAnalysis("publishToFacebook")}>
                                                        <Share2 size={15} />
                                                    </button>
                                                )}
                                                <button type="button" className="vr-icon" onClick={() => searchOnFacebookMarketplace(c)} title={tAnalysis("marketSearch")} aria-label={tAnalysis("marketSearch")}>
                                                    <Search size={15} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                            {visible.length === 0 && (
                                <tr><td colSpan={6} className="fbv-muted-cell">{t("noMatches")}</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {publishId && <PublishToFacebookModal carId={publishId} isAdmin={isAdmin} onClose={() => setPublishId(null)} />}
            {shareCar && (
                <CarShareModal
                    carId={shareCar.id}
                    carTitle={`${carName(shareCar)}${shareCar.trim ? ` ${shareCar.trim}` : ""}`}
                    listingHref={shareCar.fbListingId ? listingUrl(shareCar.fbListingId) : null}
                    timezone={timezone}
                    connected={connected}
                    groups={groups}
                    onGroupsChange={setGroups}
                    onClose={closeShare}
                    onSaved={(summary) => setShares((m) => ({ ...m, [shareCar.id]: summary }))}
                />
            )}
            {demandCar && <FbDemandModal carId={demandCar.id} title={carName(demandCar)} heat={heat[demandCar.id] ?? null} onClose={() => setDemandId(null)} />}
        </section>
    );
}
