import type { Metadata } from "next";
import { Inter, Marcellus } from "next/font/google";
import "./globals.css";

// Fontes da marca: Marcellus nos títulos, Inter no corpo.
// Marcellus só existe em 400 normal — itálicos viram oblíquo sintético.
const marcellus = Marcellus({
  variable: "--font-marcellus",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sereno — o mundo na luz certa",
  description:
    "Óculos bloqueadores de luz azul com lente vermelha. Devolvemos ao corpo o ritmo que a vida moderna roubou.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${marcellus.variable} ${inter.variable} h-full`}
      // Next 16: preserva o smooth scroll das âncoras na navegação SPA.
      data-scroll-behavior="smooth"
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
