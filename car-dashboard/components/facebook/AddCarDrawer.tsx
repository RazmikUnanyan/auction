"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CircleAlert, CircleCheck, Loader2, X } from "lucide-react";
import { checkVin } from "@/lib/facebook/vin";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";
import type { FbCarDto, FbPhotoDto } from "@/lib/facebook/cars";
import type { DecodedVin } from "@/lib/facebook/vpic";
import CarFields from "@/components/facebook/CarFields";
import PhotoManager from "@/components/facebook/PhotoManager";
import { formFromDecoded, toPayload, type CarFormValues } from "@/components/facebook/carForm";
import { useFbToast } from "@/components/facebook/FbToast";

// Add car in two steps, aiming for < 30 s:
// 1) VIN: instant client validation, decode via /api/facebook/vin (cached);
//    an existing VIN opens that car instead of creating a duplicate.
// 2) The draft is created right away (photos need its id); fields are
//    prefilled from the decode + remembered defaults; photos upload in place.

type Defaults = { zip: string; city: string; condition: string };
type VinResponse = { vin: string; decoded: DecodedVin | null; existingCarId: string | null; warning?: string };

export default function AddCarDrawer({
    defaults,
    onClose,
    onCreated,
    onOpenCar,
    onRemoved,
}: {
    defaults: Defaults;
    onClose: () => void;
    onCreated: (car: FbCarDto) => void;
    onOpenCar: (id: string) => void;
    onRemoved: (id: string) => void;
}) {
    const t = useTranslations("facebook.addCar");
    const toast = useFbToast();
    const [vinInput, setVinInput] = useState("");
    const [decoding, setDecoding] = useState(false);
    const [car, setCar] = useState<FbCarDto | null>(null);
    const [values, setValues] = useState<CarFormValues | null>(null);
    const [decodedKeys, setDecodedKeys] = useState<ReadonlySet<string>>(new Set());
    const [photos, setPhotos] = useState<FbPhotoDto[]>([]);
    const [saving, setSaving] = useState(false);
    const [warning, setWarning] = useState<string | null>(null);
    const vinRef = useRef<HTMLInputElement>(null);
    const lastDecoded = useRef<string | null>(null);

    const check = useMemo(() => checkVin(vinInput), [vinInput]);

    useEffect(() => {
        vinRef.current?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    async function decodeAndCreate(vin: string) {
        if (decoding || lastDecoded.current === vin) return;
        lastDecoded.current = vin;
        setDecoding(true);
        setWarning(null);
        try {
            const res = await fbApi<VinResponse>(`/vin/${vin}`);
            if (res.existingCarId) {
                toast.show(t("alreadyExists"), "info");
                onOpenCar(res.existingCarId);
                return;
            }
            const form = formFromDecoded(res.decoded, defaults);
            const created = await fbApi<{ car: FbCarDto; existed: boolean }>("/cars", { body: { vin, ...toPayload(form) } });
            if (created.existed) {
                onOpenCar(created.car.id);
                return;
            }
            setCar(created.car);
            setValues(form);
            setDecodedKeys(new Set(res.decoded ? Object.entries(res.decoded).filter(([, v]) => v !== null).map(([k]) => k) : []));
            if (res.warning) setWarning(res.warning);
            else if (!res.decoded?.make) setWarning(t("notDecoded"));
            onCreated(created.car);
        } catch (e) {
            lastDecoded.current = null;
            toast.show(e instanceof FbApiError ? e.message : t("failed"), "error");
        } finally {
            setDecoding(false);
        }
    }

    // Auto-continue as soon as a valid VIN with a correct check digit is typed or pasted.
    function onVinChange(raw: string) {
        const value = raw.toUpperCase();
        setVinInput(value);
        const next = checkVin(value);
        if (next.ok && next.checkDigitOk && !car) void decodeAndCreate(next.vin);
    }

    async function save(next: "open" | "another") {
        if (!car || !values) return;
        setSaving(true);
        try {
            const res = await fbApi<{ car: FbCarDto }>(`/cars/${car.id}`, { method: "PATCH", body: toPayload(values) });
            onCreated({ ...res.car, photos });
            if (next === "open") {
                onOpenCar(car.id);
            } else {
                toast.show(t("saved"));
                setCar(null);
                setValues(null);
                setPhotos([]);
                setVinInput("");
                lastDecoded.current = null;
                setTimeout(() => vinRef.current?.focus(), 0);
            }
        } catch (e) {
            toast.show(e instanceof FbApiError ? e.message : t("failed"), "error");
        } finally {
            setSaving(false);
        }
    }

    async function discard() {
        if (car) {
            await fbApi(`/cars/${car.id}`, { method: "DELETE" }).catch(() => undefined);
            onRemoved(car.id);
        }
        onClose();
    }

    const vinMessage = !vinInput
        ? t("vinHint")
        : !check.ok
          ? check.reason === "length"
              ? t("vinLength", { count: check.vin.length })
              : t("vinChars")
          : check.checkDigitOk
            ? t("vinValid")
            : t("vinCheckDigit");

    return (
        <div className="fbx-drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && !car && onClose()}>
            <aside className="fbx-drawer" role="dialog" aria-modal="true" aria-labelledby="fbx-add-title">
                <header className="fbx-drawer-head">
                    <h2 id="fbx-add-title" className="fbx-h2">{car ? t("detailsTitle", { vin: car.vin }) : t("title")}</h2>
                    <button type="button" className="btn btn-ghost btn-icon" onClick={car ? discard : onClose} aria-label={t("close")}>
                        <X size={18} />
                    </button>
                </header>

                <div className="fbx-drawer-body">
                    {!car ? (
                        <div className="fbx-vin-step">
                            <label className="fbx-field">
                                <span className="field-label">VIN</span>
                                <input
                                    ref={vinRef}
                                    className={"input fbx-vin-input" + (vinInput && !check.ok ? " is-invalid" : "")}
                                    value={vinInput}
                                    onChange={(e) => onVinChange(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && check.ok) void decodeAndCreate(check.vin);
                                    }}
                                    placeholder="1HGCM82633A004352"
                                    maxLength={24}
                                    spellCheck={false}
                                    autoComplete="off"
                                    aria-invalid={Boolean(vinInput) && !check.ok}
                                    aria-describedby="fbx-vin-msg"
                                />
                            </label>
                            <p id="fbx-vin-msg" className={"fbx-vin-msg" + (check.ok ? (check.checkDigitOk ? " is-ok" : " is-warn") : vinInput ? " is-error" : "")}>
                                {check.ok && check.checkDigitOk ? <CircleCheck size={14} /> : vinInput ? <CircleAlert size={14} /> : null}
                                {vinMessage}
                            </p>
                            <button type="button" className="btn btn-primary" disabled={!check.ok || decoding} onClick={() => check.ok && decodeAndCreate(check.vin)}>
                                {decoding ? <><Loader2 size={15} className="fbx-spin" /> {t("decoding")}</> : t("continue")}
                            </button>
                        </div>
                    ) : (
                        values && (
                            <>
                                {warning && <p className="fbx-banner fbx-banner--warn">{warning}</p>}
                                <PhotoManager carId={car.id} photos={photos} onChange={setPhotos} />
                                <CarFields values={values} onChange={setValues} decodedKeys={decodedKeys} disabled={saving} />
                                <p className="fbx-muted">{t("descriptionLater")}</p>
                            </>
                        )
                    )}
                </div>

                {car && (
                    <footer className="fbx-drawer-foot">
                        <button type="button" className="btn btn-ghost" onClick={discard} disabled={saving}>{t("discard")}</button>
                        <div className="fbx-spacer" />
                        <button type="button" className="btn btn-outline" onClick={() => save("another")} disabled={saving}>{t("saveAnother")}</button>
                        <button type="button" className="btn btn-primary" onClick={() => save("open")} disabled={saving}>{saving ? t("saving") : t("saveOpen")}</button>
                    </footer>
                )}
            </aside>
        </div>
    );
}
