import type { Metadata } from "next";

import { GuestOrder } from "@/components/shop/guest-order";
import { OrderConfirmation } from "@/components/shop/order-confirmation";
import { getCurrentUser } from "@/server/auth/current-user";
import type { OrderView } from "@/server/services/order.dto";
import { getOrderForView } from "@/server/services/order.service";

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Seu pedido — Sereno",
  robots: { index: false },
};

/**
 * Confirmação/consulta de pedido. Logado e dono ⇒ SSR direto (sem e-mail).
 * Qualquer outro caso cai no fluxo de convidado (GuestOrder), que exige o
 * e-mail exato — a página nunca revela se o pedido existe (anti-IDOR).
 */
export default async function PedidoPage(props: PageProps<"/pedido/[orderNumber]">) {
  const { orderNumber } = await props.params;
  const user = await getCurrentUser();

  let order: OrderView | null = null;
  if (user) {
    try {
      order = await getOrderForView({ orderNumber, userId: user.id });
    } catch {
      // Não é o dono logado (ou não existe) — segue o fluxo de convidado.
    }
  }

  const conteudo = order ? (
    <OrderConfirmation order={order} />
  ) : (
    <GuestOrder orderNumber={orderNumber} />
  );

  return (
    <>
      <section className="bg-noite px-6 pb-14 pt-32 sm:pb-16 sm:pt-36">
        <div className="mx-auto max-w-3xl">
          <h1 className="font-sans text-3xl font-semibold tracking-tight text-offwhite sm:text-4xl">
            Seu pedido
          </h1>
        </div>
      </section>

      <section className="px-6 py-12 sm:py-16">
        <div className="mx-auto max-w-3xl">{conteudo}</div>
      </section>
    </>
  );
}
