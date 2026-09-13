import type { Metadata } from "next";
import "./globals.css";
import Sidebar from "@/components/Sidebar";

export const metadata: Metadata = {
  title: "Car Dashboard",
  description: "Дашборд для отслеживания машин с аукционов",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
      <html lang="ru">
      <body>
      <div className="app-shell">
        <Sidebar />
        <div className="app-content">{children}</div>
      </div>
      </body>
      </html>
  );
}