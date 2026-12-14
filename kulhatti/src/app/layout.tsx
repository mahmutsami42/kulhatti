import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kül Hattı — Çevrimiçi Taktik FPS",
  description: "Varda Bölgesi’nde oda kodlu, 3D, çok oyunculu taktik nişancı oyunu.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
