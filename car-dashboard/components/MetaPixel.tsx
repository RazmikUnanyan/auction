"use client";

import { Suspense, useEffect } from "react";
import Script from "next/script";
// Именно next/navigation, а не @/i18n/navigation: нужен полный путь с
// префиксом локали, чтобы смена языка тоже считалась переходом.
import { usePathname, useSearchParams } from "next/navigation";
import { META_PIXEL_ID, trackPixel } from "@/lib/meta-pixel";

// Последний отправленный URL — на уровне модуля, а не ref: StrictMode в dev
// перемонтирует компонент и вызывает эффект дважды, PageView не должен дублироваться.
let lastTrackedUrl: string | null = null;

function PageViewTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();

  useEffect(() => {
    const url = search ? `${pathname}?${search}` : pathname;
    if (url === lastTrackedUrl) return;
    lastTrackedUrl = url;
    trackPixel("PageView");
  }, [pathname, search]);

  return null;
}

// Базовый сниппет без fbq('track','PageView') — PageView шлёт только
// PageViewTracker (включая первый заход). init делает lib/meta-pixel.ts.
// Гостевой лендинг (public/auction-flip.html) — статичный HTML вне этого
// layout, у него свой сниппет с PageView.
export default function MetaPixel() {
  if (!META_PIXEL_ID) return null;

  return (
    <>
      <Script id="meta-pixel" src="https://connect.facebook.net/en_US/fbevents.js" strategy="afterInteractive" />
      <Suspense fallback={null}>
        <PageViewTracker />
      </Suspense>
    </>
  );
}
