"use client";

import { useState } from "react";
import Lightbox from "yet-another-react-lightbox";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import "yet-another-react-lightbox/styles.css";

// Сетка фото машины на /cars/[id] — клик по превью открывает полноэкранный
// просмотр с зумом (колесо/пинч/кнопки +/-, см. плагин Zoom), стрелками
// между фото и закрытием по Esc/клику вне фото — всё это уже умеет
// yet-another-react-lightbox из коробки.
export default function PhotoGallery({ images }: { images: string[] }) {
    const [index, setIndex] = useState(-1);

    if (images.length === 0) return null;

    return (
        <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 8, marginBottom: 20 }}>
                {images.map((src, i) => (
                    // eslint-disable-next-line @next/next/no-img-element -- превью произвольных источников (CDN аукциона), next/image тут не подходит
                    <img
                        key={i}
                        src={src}
                        alt=""
                        onClick={() => setIndex(i)}
                        style={{ width: "100%", height: 100, objectFit: "cover", borderRadius: 8, cursor: "zoom-in" }}
                    />
                ))}
            </div>
            <Lightbox
                open={index >= 0}
                close={() => setIndex(-1)}
                index={index}
                slides={images.map((src) => ({ src }))}
                plugins={[Zoom]}
            />
        </>
    );
}
