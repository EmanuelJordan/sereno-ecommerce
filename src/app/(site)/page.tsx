import { ComparatorSection } from "@/components/site/comparator-section";
import { Hero } from "@/components/site/hero";
import { InstagramPanel } from "@/components/site/instagram-panel";
import { ProductCarousel } from "@/components/site/product-carousel";
import { StorySection } from "@/components/site/story-section";
import { listProducts } from "@/server/services/catalog.service";

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

/**
 * Homepage da loja: composição das seções, dados direto do service. Entre o
 * catálogo e o comparador vive a história da marca (story-section.tsx). A página termina no painel estático do
 * Instagram; o rodapé vem do layout do grupo (site). O marquee de reels que
 * ocupava esse lugar está guardado em `instagram-reels.tsx` para voltar
 * depois (ver o cabeçalho do arquivo).
 */
export default async function Home() {
  const products = await listProducts();

  return (
    <>
      <Hero />
      <ProductCarousel products={products} />
      <StorySection />
      <ComparatorSection />
      <InstagramPanel />
    </>
  );
}
