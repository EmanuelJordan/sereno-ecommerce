import { SiteFooter } from "@/components/site/footer";
import { SiteHeader } from "@/components/site/header";

/**
 * Layout do site público (route group (site)): header pill flutuante + footer.
 * /login, /admin e (legal) ficam fora de propósito — não ganham a navbar.
 */
export default function SiteLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-offwhite focus:px-4 focus:py-2 focus:text-sm focus:text-noite focus:outline-none focus:ring-2 focus:ring-lente"
      >
        Pular para o conteúdo
      </a>

      <SiteHeader />

      <main id="conteudo" className="flex-1">
        {children}
      </main>

      <SiteFooter />
    </>
  );
}
