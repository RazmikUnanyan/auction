"use client";

import { useState, type CSSProperties } from "react";

// Превью машины для списков — грузится отдельным HTTP-запросом на
// /api/cars/[id]/thumbnail, а не через пропсы (см. lib/car.ts,
// CAR_LIST_SELECT). На 404 (у машины нет фото) показываем тот же серый
// плейсхолдер, что был раньше при car.images.length === 0.
export default function CarThumb({
    carId,
    className = "thumb",
    style,
}: {
    carId: string;
    className?: string;
    style?: CSSProperties;
}) {
    const [errored, setErrored] = useState(false);

    if (errored) {
        return <div className={className} style={{ background: "var(--neutral-bg)", ...style }} />;
    }

    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={`/api/cars/${carId}/thumbnail`}
            alt=""
            className={className}
            style={style}
            loading="lazy"
            onError={() => setErrored(true)}
        />
    );
}
