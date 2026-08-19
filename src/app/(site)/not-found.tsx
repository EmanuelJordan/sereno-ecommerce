import Link from "next/link";

/**
 * 404 do site público (ex.: produto inexistente na PDP). Faixa escura para a
 * navbar pill translúcida, tom sóbrio da marca.
 */
export default function NotFound() {
  return (
    <section className="flex min-h-[70svh] flex-col items-center justify-center bg-noite px-6 pb-20 pt-32 text-center">
      <p className="text-sm text-offwhite/60">404</p>
      <h1 className="mt-2 text-balance font-display text-4xl text-offwhite sm:text-5xl">
        Esta página não existe.
      </h1>
      <p className="mt-3 max-w-md text-offwhite/70">
        O endereço pode ter mudado — os óculos continuam no lugar de sempre.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          href="/produtos"
          className="rounded-full bg-lente px-7 py-3 text-sm font-medium text-offwhite transition-colors duration-200 hover:bg-lente/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offwhite/80"
        >
          Ver os óculos
        </Link>
        <Link
          href="/"
          className="rounded-full border border-offwhite/30 px-7 py-3 text-sm text-offwhite transition-colors duration-200 hover:border-offwhite/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offwhite/80"
        >
          Página inicial
        </Link>
      </div>
    </section>
  );
}
