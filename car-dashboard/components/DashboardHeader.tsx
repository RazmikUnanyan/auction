"use client";

import { useState } from "react";
import ExtensionStatusBar from "@/components/ExtensionStatusBar";
import FbSyncButton from "@/components/FbSyncButton";

// Шапка дашборда "My Cars": слева заголовок с числом машин и под ним итог
// последней синхронизации с Facebook, справа статус расширения и кнопка
// синхронизации. Итог приходит из FbSyncButton (onMessage) — поэтому шапка
// клиентская, а данные (заголовок, число машин, email) передаёт страница.
export default function DashboardHeader({ title, count, email, showFbSync = false }: { title: string; count: number; email: string; showFbSync?: boolean }) {
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  return (
    <div className="inv-header">
      <div className="inv-header-main">
        <h1 className="inv-title">
          {title} <span className="inv-count">{count}</span>
        </h1>
        {syncMessage && <div className="inv-sync-msg">{syncMessage}</div>}
      </div>
      <div className="inv-header-side">
        <ExtensionStatusBar email={email} />
        {/* Кнопка просит расширение открыть в фоне страницу Listings на
            Facebook и прочитать оттуда цену, Clicks, Saves и Messages по
            каждому объявлению (см. FbSyncButton.tsx и
            auction-to-marketplace/content-scripts/fb-selling.js).
            Пока только для админов. */}
        {showFbSync && <FbSyncButton onMessage={setSyncMessage} />}
      </div>
    </div>
  );
}
