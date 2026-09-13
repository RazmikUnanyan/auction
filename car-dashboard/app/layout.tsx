import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Car Dashboard",
  description: "Дашборд для отслеживания машин с аукционов",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
