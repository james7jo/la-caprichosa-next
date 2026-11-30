import type { Metadata, Viewport } from "next";
import { PwaRegister } from "@/components/PwaRegister";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sistema Restaurante",
  description: "Parrilla & Hamburguesas · Gestión y operación",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "La Caprichosa",
  },
  icons: {
    icon: "/icon.png",
    apple: "/icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#f97316",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className="antialiased bg-stone-950 text-stone-100">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
