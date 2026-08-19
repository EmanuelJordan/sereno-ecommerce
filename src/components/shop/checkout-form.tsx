"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { apiFetch, errorMessage } from "@/lib/api-client";
import { tokenizeCardAppmax, tokenizeCardMock } from "@/lib/card-tokenizer";
import { maskCEP, maskCPF, maskPhone } from "@/lib/masks";
import { formatBRL } from "@/lib/money";
import { isValidCPF, normalizeCEP, normalizeCPF } from "@/lib/validation/br";
import { cn } from "@/lib/utils";
import { ChevronDownIcon } from "@/components/site/icons";
import type { CepAddress } from "@/server/address/cep.service";
import type { CartView } from "@/server/cart/types";
import type { InstallmentOption } from "@/server/payments/types";
import type { PaymentUiConfig } from "@/server/payments/ui-config";
import type { CheckoutResult } from "@/server/services/checkout.service";
import type { ShippingOption } from "@/server/shipping/types";
import { CARD_INICIAL, CardFields, type CardState } from "./card-fields";

/**
 * Checkout em duas colunas (form à esquerda, resumo à direita — molde
 * Shopify, a pedido do usuário). O cliente só informa QUEM é, PARA ONDE vai e
 * COMO paga: nenhum valor monetário é enviado — subtotal, frete, desconto e
 * total são recalculados no servidor a partir do banco. O corpo do submit
 * espelha exatamente o checkoutSchema `.strict()` (campo extra = 422).
 *
 * Cartão (D7/PCI): com o gateway real, o PAN é tokenizado no BROWSER direto
 * contra a CDN da Appmax (`tokenizeCardAppmax`) — nunca toca o nosso servidor,
 * nem storage, nem logs. Com provider mock, tokenização local de dev. As
 * parcelas exibidas vêm de `/api/checkout/installments` (totais autoritativos
 * do servidor); o valor escolhido é revalidado no submit pelo backend.
 */

type PaymentMethod = "PIX" | "BOLETO" | "CREDIT_CARD";

interface SubmitError {
  scope: "payment" | "general";
  message: string;
  code: string;
}

const UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS",
  "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC",
  "SP", "SE", "TO",
];

const inputCls =
  "w-full rounded-lg border border-noite/20 bg-white px-3.5 py-3 text-sm text-noite placeholder:text-noite/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60";

function Field({
  id,
  label,
  optional = false,
  noMark = false,
  children,
}: {
  id: string;
  label: string;
  /** Campo opcional → sufixo "(opcional)". Senão, asterisco de obrigatório. */
  optional?: boolean;
  /** Sem marcador nenhum (ex.: País, que é fixo). */
  noMark?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm text-noite/70">
        {label}
        {!noMark &&
          (optional ? (
            <span className="text-noite/50"> (opcional)</span>
          ) : (
            <span aria-hidden className="text-lente"> *</span>
          ))}
      </label>
      {children}
    </div>
  );
}

/** Chips de bandeira fictícios (gateway em definição — sem logos de terceiros). */
function BandeiraChips() {
  return (
    <span aria-hidden className="flex items-center gap-1">
      {["VISA", "MASTER", "AMEX"].map((b) => (
        <span
          key={b}
          className="rounded border border-noite/20 bg-white px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-noite/70"
        >
          {b}
        </span>
      ))}
      <span className="rounded border border-noite/20 bg-white px-1.5 py-0.5 text-[9px] font-bold text-noite/50">
        +2
      </span>
    </span>
  );
}

export function CheckoutForm({
  cart: initialCart,
  account,
  paymentConfig,
}: {
  cart: CartView;
  account: { email: string; name: string } | null;
  paymentConfig: PaymentUiConfig;
}) {
  const router = useRouter();
  const cardUnavailable = paymentConfig.cardTokenization.mode === "unavailable";

  // O carrinho vive em estado local: o cupom aplicado aqui devolve a view
  // recalculada do banco e substitui tudo (nunca derivamos totais no cliente).
  const [cart, setCart] = useState(initialCart);

  // Contato
  const [email, setEmail] = useState(account?.email ?? "");
  const [nome, setNome] = useState(account?.name.split(" ")[0] ?? "");
  const [sobrenome, setSobrenome] = useState(
    account?.name.split(" ").slice(1).join(" ") ?? "",
  );
  const [cpf, setCpf] = useState("");
  const [cpfInvalido, setCpfInvalido] = useState(false);

  // Entrega
  const [phone, setPhone] = useState("");
  const [phoneInvalido, setPhoneInvalido] = useState(false);
  const [cep, setCep] = useState("");
  const [street, setStreet] = useState("");
  const [numero, setNumero] = useState("");
  const [complement, setComplement] = useState("");
  const [district, setDistrict] = useState("");
  const [city, setCity] = useState("");
  const [uf, setUf] = useState("");
  // Autopreenchimento do endereço pelo CEP (ViaCEP via /api/cep).
  const [cepPending, setCepPending] = useState(false);
  const ultimoCepRef = useRef<string | null>(null);

  // Frete
  const [quote, setQuote] = useState<ShippingOption[] | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [shippingMethod, setShippingMethod] = useState<string | null>(null);

  // Pagamento — cartão indisponível (instalação do gateway ausente) abre em PIX.
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    cardUnavailable ? "PIX" : "CREDIT_CARD",
  );
  const [card, setCard] = useState<CardState>(CARD_INICIAL);

  // Parcelas reais (rota pública com recompute server-side). O resultado é
  // guardado JUNTO da chave que o gerou — dado de outra chave (total/frete
  // antigos) simplesmente não é usado, sem precisar de "clear" imperativo.
  const [installmentsFetch, setInstallmentsFetch] = useState<{
    key: string;
    status: "ready" | "error";
    options?: InstallmentOption[];
    message?: string;
  } | null>(null);
  const [installmentsRetry, setInstallmentsRetry] = useState(0);

  // Cupom
  const [couponCode, setCouponCode] = useState("");
  const [couponPending, setCouponPending] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);

  const freteSelecionado = quote?.find((o) => o.method === shippingMethod) ?? null;
  const totalEstimado = cart.totalCents + (freteSelecionado?.priceCents ?? 0);
  const cepCompleto = normalizeCEP(cep).length === 8;

  // Chave do fetch de parcelas: só existe com cartão + frete definidos, e muda
  // quando qualquer entrada do cálculo muda (CEP, frete, total/cupom, retry).
  const installmentsKey =
    paymentMethod === "CREDIT_CARD" && shippingMethod && cepCompleto
      ? `${normalizeCEP(cep)}|${shippingMethod}|${cart.totalCents}|${installmentsRetry}`
      : null;

  // Busca as opções quando a chave muda. Stale-guard por flag: só a resposta
  // da última requisição toca o estado (todas as escritas ocorrem no .then).
  useEffect(() => {
    if (!installmentsKey) return;
    let stale = false;
    void apiFetch<{ options: InstallmentOption[] }>(
      "/api/checkout/installments",
      { method: "POST", body: { cep: normalizeCEP(cep), shippingMethod } },
    ).then((result) => {
      if (stale) return;
      if (result.ok) {
        const options = result.data.options;
        setInstallmentsFetch({ key: installmentsKey, status: "ready", options });
        // A opção escolhida sumiu (ex.: guarda D6 devolveu só 1x)? Volta a 1x.
        setCard((prev) =>
          options.some((o) => o.installments === prev.installments)
            ? prev
            : { ...prev, installments: 1 },
        );
      } else {
        setInstallmentsFetch({
          key: installmentsKey,
          status: "error",
          message: errorMessage(result.code),
        });
      }
    });
    return () => {
      stale = true;
    };
  }, [installmentsKey, cep, shippingMethod]);

  // Derivados: resultado só vale se pertence à chave ATUAL.
  const installmentsCurrent =
    installmentsKey && installmentsFetch?.key === installmentsKey
      ? installmentsFetch
      : null;
  const installmentOptions =
    installmentsCurrent?.status === "ready"
      ? (installmentsCurrent.options ?? null)
      : null;
  const installmentsError =
    installmentsCurrent?.status === "error"
      ? (installmentsCurrent.message ?? null)
      : null;
  const installmentsLoading = Boolean(installmentsKey) && !installmentsCurrent;

  async function cotarFrete() {
    if (!cepCompleto || quoting) return;
    setQuoting(true);
    setQuoteError(null);
    const result = await apiFetch<{ cep: string; options: ShippingOption[] }>(
      "/api/shipping/quote",
      { method: "POST", body: { cep: normalizeCEP(cep) } },
    );
    setQuoting(false);
    if (result.ok) {
      setQuote(result.data.options);
      setShippingMethod(result.data.options[0]?.method ?? null);
    } else {
      setQuote(null);
      setShippingMethod(null);
      setQuoteError(errorMessage(result.code));
    }
  }

  // Autopreenchimento do endereço a partir do CEP (best-effort: falha ⇒ o
  // cliente digita à mão). Não sobrescreve logradouro/bairro quando o ViaCEP
  // não os traz (CEP de cidade inteira) — só cidade/UF, que são autoritativos.
  async function buscarEndereco(cep8: string) {
    setCepPending(true);
    const result = await apiFetch<CepAddress>(`/api/cep/${cep8}`, {
      method: "GET",
    });
    setCepPending(false);
    if (!result.ok) return;
    const a = result.data;
    if (a.street) setStreet(a.street);
    if (a.district) setDistrict(a.district);
    setCity(a.city);
    setUf(a.uf);
  }

  function onCepChange(valor: string) {
    const masked = maskCEP(valor);
    setCep(masked);
    // CEP mudou ⇒ a cotação anterior não vale mais (o servidor re-cota no
    // checkout e devolveria 409 se o método sumisse — evitamos o beco aqui).
    setQuote(null);
    setShippingMethod(null);
    setQuoteError(null);
    // Ao completar 8 dígitos, busca o endereço uma vez por CEP (dedupe por ref).
    const digits = normalizeCEP(masked);
    if (digits.length === 8) {
      if (digits !== ultimoCepRef.current) {
        ultimoCepRef.current = digits;
        void buscarEndereco(digits);
      }
    } else {
      ultimoCepRef.current = null;
    }
  }

  async function aplicarCupom() {
    const code = couponCode.trim();
    if (!code || couponPending) return;
    setCouponPending(true);
    setCouponError(null);
    const result = await apiFetch<CartView>("/api/cart/coupon", {
      method: "POST",
      body: { code },
    });
    setCouponPending(false);
    if (result.ok) {
      setCart(result.data);
      setCouponCode("");
    } else {
      setCouponError(errorMessage(result.code));
    }
  }

  async function removerCupom() {
    setCouponPending(true);
    setCouponError(null);
    const result = await apiFetch<CartView>("/api/cart/coupon", { method: "DELETE" });
    setCouponPending(false);
    if (result.ok) setCart(result.data);
    else setCouponError(errorMessage(result.code));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitError(null);

    // CPF e telefone com DDD são obrigatórios em todo pedido (o servidor também
    // barra — guard cedo com 422; aqui é só o feedback imediato).
    if (!isValidCPF(cpf)) {
      setCpfInvalido(true);
      return;
    }
    if (phone.replace(/\D/g, "").length < 10) {
      setPhoneInvalido(true);
      return;
    }
    if (!shippingMethod) {
      setSubmitError({
        scope: "general",
        code: "shipping_missing",
        message: "Informe o CEP e escolha uma forma de frete.",
      });
      return;
    }

    // Tokenização do cartão ANTES de montar o corpo: o PAN nunca entra no
    // payload do nosso servidor — só o token opaco resultante.
    let cardToken: string | null = null;
    if (paymentMethod === "CREDIT_CARD") {
      const tokenization = paymentConfig.cardTokenization;
      if (tokenization.mode === "unavailable") {
        setSubmitError({
          scope: "payment",
          code: "card_tokenization_failed",
          message: "Cartão temporariamente indisponível — use PIX ou boleto.",
        });
        return;
      }
      // Validação leve pré-tokenize (evita ida inútil à CDN com validade quebrada).
      const [mm] = card.expiry.split("/");
      const mesValido =
        card.expiry.length === 5 && Number(mm) >= 1 && Number(mm) <= 12;
      if (!mesValido) {
        setSubmitError({
          scope: "payment",
          code: "card_tokenization_failed",
          message: "Confira a validade do cartão (MM/AA).",
        });
        return;
      }
      if (tokenization.mode === "appmax") {
        setSubmitting(true);
        try {
          cardToken = await tokenizeCardAppmax(
            {
              number: card.number,
              cvv: card.cvv,
              expiry: card.expiry,
              holder: card.holder,
            },
            tokenization,
          );
        } catch {
          setSubmitting(false);
          setSubmitError({
            scope: "payment",
            code: "card_tokenization_failed",
            message: errorMessage("card_tokenization_failed"),
          });
          return;
        }
      } else {
        cardToken = tokenizeCardMock(card.number);
      }
    }

    // Fail-safe do parcelamento: só envia um nº que está nas opções vigentes
    // do servidor; qualquer dúvida vira 1x (o backend revalida de todo jeito).
    const installmentsSeguras =
      paymentMethod === "CREDIT_CARD" &&
      installmentOptions?.some((o) => o.installments === card.installments)
        ? card.installments
        : 1;

    // Nome/Sobrenome são cosméticos (molde da referência) — o schema recebe um
    // nome completo. Corpo EXATAMENTE no shape do checkoutSchema .strict();
    // campos opcionais vazios são omitidos, nunca enviados como string vazia.
    const nomeCompleto = [nome, sobrenome]
      .map((p) => p.trim())
      .filter(Boolean)
      .join(" ");
    const body: Record<string, unknown> = {
      email,
      customerName: nomeCompleto,
      shippingAddress: {
        recipientName: nomeCompleto,
        cep: normalizeCEP(cep),
        street,
        number: numero,
        district,
        city,
        state: uf,
        ...(phone ? { phone } : {}),
        ...(complement ? { complement } : {}),
      },
      shippingMethod,
      paymentMethod,
      installments: installmentsSeguras,
      ...(cpf ? { cpf: normalizeCPF(cpf) } : {}),
      ...(cardToken ? { cardToken } : {}),
    };

    setSubmitting(true);
    const result = await apiFetch<CheckoutResult>("/api/checkout", {
      method: "POST",
      body,
    });

    if (result.ok) {
      // Convidado precisa do e-mail para reconsultar o pedido (anti-IDOR);
      // sessionStorage morre com a aba — não persiste PII além da sessão.
      try {
        sessionStorage.setItem(`sereno:pedido:${result.data.orderNumber}`, email);
      } catch {
        // storage indisponível (modo privado etc.) — a página pede o e-mail.
      }
      router.push(`/pedido/${result.data.orderNumber}`);
      return;
    }

    setSubmitting(false);
    if (result.code === "shipping_method_unavailable") {
      setQuote(null);
      setShippingMethod(null);
      setQuoteError(errorMessage(result.code));
      return;
    }
    setSubmitError({
      scope:
        result.code === "payment_declined" || result.code === "charge_invalid"
          ? "payment"
          : "general",
      code: result.code,
      message: errorMessage(result.code),
    });
  }

  const resumo = (
    <Resumo
      cart={cart}
      frete={freteSelecionado}
      totalEstimado={totalEstimado}
      couponCode={couponCode}
      couponPending={couponPending}
      couponError={couponError}
      onCouponCode={(v) => {
        setCouponCode(v.toUpperCase());
        setCouponError(null);
      }}
      onAplicar={() => void aplicarCupom()}
      onRemover={() => void removerCupom()}
    />
  );

  return (
    <div className="mx-auto max-w-6xl lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      {/* Resumo mobile: colapsável acima do formulário (sem JS — details nativo). */}
      <details className="group border-b border-noite/10 bg-areia/60 lg:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between px-6 py-4 text-sm text-noite [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-1.5 font-medium">
            Resumo do pedido
            <ChevronDownIcon
              size={16}
              className="transition-transform duration-200 group-open:rotate-180"
            />
          </span>
          <span className="font-semibold tabular-nums">{formatBRL(totalEstimado)}</span>
        </summary>
        <div className="border-t border-noite/10 px-6 py-5">{resumo}</div>
      </details>

      {/* Coluna do formulário */}
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="px-6 py-8 sm:py-10 lg:pr-12"
      >
        {/* Contato */}
        <section aria-labelledby="sec-contato">
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="sec-contato"
              className="font-sans text-xl font-semibold tracking-tight text-noite"
            >
              Contato
            </h2>
            {!account && (
              <Link
                href="/login?redirect=/checkout"
                className="rounded text-sm text-noite underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
              >
                Fazer login
              </Link>
            )}
          </div>
          <div className="mt-4">
            <Field id="email" label="E-mail">
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                readOnly={account !== null}
                onChange={(e) => setEmail(e.target.value)}
                className={cn(inputCls, account && "bg-noite/5 text-noite/70")}
              />
            </Field>
            {account && (
              <p className="mt-1.5 text-xs text-noite/60">
                Pedido vinculado à sua conta.
              </p>
            )}
          </div>
        </section>

        {/* Entrega */}
        <section aria-labelledby="sec-entrega" className="mt-10">
          <h2
            id="sec-entrega"
            className="font-sans text-xl font-semibold tracking-tight text-noite"
          >
            Entrega
          </h2>
          <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field id="pais" label="País/Região" noMark>
                <select id="pais" disabled className={cn(inputCls, "text-noite/70")}>
                  <option>Brasil</option>
                </select>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field id="cep" label="CEP">
                <input
                  id="cep"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  placeholder="00000-000"
                  required
                  value={cep}
                  onChange={(e) => onCepChange(e.target.value)}
                  onBlur={() => void cotarFrete()}
                  className={inputCls}
                />
              </Field>
              {cepPending && (
                <p className="mt-1 text-xs text-noite/50" aria-live="polite">
                  Buscando endereço…
                </p>
              )}
            </div>
            <div className="sm:col-span-2">
              <Field id="street" label="Endereço">
                <input
                  id="street"
                  autoComplete="address-line1"
                  required
                  maxLength={160}
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>
            <Field id="numero" label="Número">
              <input
                id="numero"
                required
                maxLength={20}
                value={numero}
                onChange={(e) => setNumero(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field id="complement" label="Apartamento, bloco etc." optional>
              <input
                id="complement"
                autoComplete="address-line2"
                maxLength={80}
                value={complement}
                onChange={(e) => setComplement(e.target.value)}
                className={inputCls}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field id="district" label="Bairro">
                <input
                  id="district"
                  required
                  maxLength={120}
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>
            <Field id="city" label="Cidade">
              <input
                id="city"
                autoComplete="address-level2"
                required
                maxLength={120}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field id="uf" label="Estado">
              <select
                id="uf"
                required
                value={uf}
                onChange={(e) => setUf(e.target.value)}
                className={inputCls}
              >
                <option value="" disabled>
                  UF
                </option>
                {UFS.map((sigla) => (
                  <option key={sigla} value={sigla}>
                    {sigla}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="nome" label="Nome">
              <input
                id="nome"
                autoComplete="given-name"
                required
                maxLength={60}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field id="sobrenome" label="Sobrenome">
              <input
                id="sobrenome"
                autoComplete="family-name"
                required
                maxLength={58}
                value={sobrenome}
                onChange={(e) => setSobrenome(e.target.value)}
                className={inputCls}
              />
            </Field>
            <div>
              <Field id="phone" label="Telefone">
                <input
                  id="phone"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  placeholder="(00) 00000-0000"
                  required
                  value={phone}
                  aria-invalid={phoneInvalido}
                  onChange={(e) => {
                    setPhone(maskPhone(e.target.value));
                    setPhoneInvalido(false);
                  }}
                  className={cn(inputCls, phoneInvalido && "border-lente")}
                />
              </Field>
              {phoneInvalido && (
                <p className="mt-1 text-xs text-lente">
                  Informe um telefone com DDD.
                </p>
              )}
            </div>
            <div>
              <Field id="cpf" label="CPF">
                <input
                  id="cpf"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="000.000.000-00"
                  required
                  value={cpf}
                  aria-invalid={cpfInvalido}
                  onChange={(e) => {
                    setCpf(maskCPF(e.target.value));
                    setCpfInvalido(false);
                  }}
                  onBlur={() => setCpfInvalido(Boolean(cpf) && !isValidCPF(cpf))}
                  className={cn(inputCls, cpfInvalido && "border-lente")}
                />
              </Field>
              <p
                className={cn(
                  "mt-1 text-xs",
                  cpfInvalido ? "text-lente" : "text-noite/60",
                )}
              >
                {cpfInvalido
                  ? "CPF inválido — confira os dígitos."
                  : "Obrigatório para a nota fiscal."}
              </p>
            </div>
          </div>
        </section>

        {/* Forma de frete */}
        <section aria-labelledby="sec-frete" className="mt-10">
          <h2
            id="sec-frete"
            className="font-sans text-xl font-semibold tracking-tight text-noite"
          >
            Forma de frete
          </h2>

          {quoteError && (
            <p aria-live="polite" className="mt-4 text-sm text-lente">
              {quoteError}
            </p>
          )}
          {!quote && !quoteError && (
            <p className="mt-4 rounded-lg bg-noite/5 px-4 py-3.5 text-sm text-noite/60">
              {quoting
                ? "Calculando as formas de frete…"
                : "Insira o CEP de entrega para ver as formas de frete disponíveis."}
            </p>
          )}
          {quote && quote.length === 0 && (
            <p className="mt-4 rounded-lg bg-noite/5 px-4 py-3.5 text-sm text-lente">
              Não entregamos neste CEP no momento.
            </p>
          )}
          {quote && quote.length > 0 && (
            <div
              role="radiogroup"
              aria-label="Formas de frete"
              className="mt-4 divide-y divide-noite/20 overflow-hidden rounded-lg border border-noite/20 bg-white"
            >
              {quote.map((opt) => (
                <label
                  key={opt.method}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-sm transition-colors duration-150",
                    shippingMethod === opt.method && "bg-noite/[0.04]",
                  )}
                >
                  <span className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="frete"
                      value={opt.method}
                      checked={shippingMethod === opt.method}
                      onChange={() => setShippingMethod(opt.method)}
                      className="accent-lente"
                    />
                    <span>
                      <span className="font-medium text-noite">{opt.label}</span>{" "}
                      <span className="text-noite/60">
                        · {opt.estimatedDaysMin}–{opt.estimatedDaysMax} dias úteis
                      </span>
                    </span>
                  </span>
                  <span className="font-medium tabular-nums text-noite">
                    {opt.priceCents === 0 ? "Grátis" : formatBRL(opt.priceCents)}
                  </span>
                </label>
              ))}
            </div>
          )}
        </section>

        {/* Pagamento */}
        <section aria-labelledby="sec-pagamento" className="mt-10">
          <h2
            id="sec-pagamento"
            className="font-sans text-xl font-semibold tracking-tight text-noite"
          >
            Pagamento
          </h2>
          <p className="mt-1 text-sm text-noite/60">
            Todas as transações são seguras e criptografadas.
          </p>

          <div
            role="radiogroup"
            aria-label="Forma de pagamento"
            className="mt-4 divide-y divide-noite/20 overflow-hidden rounded-lg border border-noite/20 bg-white"
          >
            {/* Cartão */}
            <div>
              <label
                className={cn(
                  "flex items-center justify-between gap-3 px-4 py-3.5 text-sm transition-colors duration-150",
                  cardUnavailable ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                  paymentMethod === "CREDIT_CARD" && "bg-noite/[0.04]",
                )}
              >
                <span className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="pagamento"
                    value="CREDIT_CARD"
                    checked={paymentMethod === "CREDIT_CARD"}
                    disabled={cardUnavailable}
                    onChange={() => {
                      setPaymentMethod("CREDIT_CARD");
                      setSubmitError(null);
                    }}
                    className="accent-lente"
                  />
                  <span className="font-medium text-noite">Cartão de crédito</span>
                </span>
                <BandeiraChips />
              </label>
              {cardUnavailable && (
                <p className="border-t border-noite/10 px-4 py-2.5 text-xs text-noite/60">
                  Temporariamente indisponível — use PIX ou boleto.
                </p>
              )}
              {paymentMethod === "CREDIT_CARD" && !cardUnavailable && (
                <div className="border-t border-noite/10 bg-areia/40 p-4">
                  <CardFields
                    card={card}
                    onChange={setCard}
                    options={installmentOptions}
                    optionsLoading={installmentsLoading}
                    optionsError={installmentsError}
                    onRetryOptions={() => setInstallmentsRetry((t) => t + 1)}
                    disabled={submitting}
                  />
                </div>
              )}
            </div>

            {/* PIX */}
            <div>
              <label
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-sm transition-colors duration-150",
                  paymentMethod === "PIX" && "bg-noite/[0.04]",
                )}
              >
                <span className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="pagamento"
                    value="PIX"
                    checked={paymentMethod === "PIX"}
                    onChange={() => {
                      setPaymentMethod("PIX");
                      setSubmitError(null);
                    }}
                    className="accent-lente"
                  />
                  <span className="font-medium text-noite">PIX</span>
                </span>
                <span className="rounded border border-noite/20 bg-white px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-noite/70">
                  PIX
                </span>
              </label>
              {paymentMethod === "PIX" && (
                <p className="border-t border-noite/10 bg-areia/40 px-4 py-3.5 text-sm text-noite/70">
                  Você verá o código copia-e-cola após confirmar o pedido.
                  Aprovação em minutos.
                </p>
              )}
            </div>

            {/* Boleto */}
            <div>
              <label
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-sm transition-colors duration-150",
                  paymentMethod === "BOLETO" && "bg-noite/[0.04]",
                )}
              >
                <span className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="pagamento"
                    value="BOLETO"
                    checked={paymentMethod === "BOLETO"}
                    onChange={() => {
                      setPaymentMethod("BOLETO");
                      setSubmitError(null);
                    }}
                    className="accent-lente"
                  />
                  <span className="font-medium text-noite">Boleto</span>
                </span>
              </label>
              {paymentMethod === "BOLETO" && (
                <p className="border-t border-noite/10 bg-areia/40 px-4 py-3.5 text-sm text-noite/70">
                  A linha digitável sai após confirmar o pedido. Compensa em até
                  3 dias úteis.
                </p>
              )}
            </div>
          </div>

          {submitError?.scope === "payment" && (
            <p
              aria-live="polite"
              className="mt-4 rounded-lg bg-lente/10 px-4 py-3 text-sm text-lente"
            >
              {submitError.message}
            </p>
          )}
        </section>

        {submitError?.scope === "general" && (
          <p
            aria-live="polite"
            className="mt-6 rounded-lg bg-lente/10 px-4 py-3 text-sm text-lente"
          >
            {submitError.message}
            {submitError.code === "item_unavailable" && (
              <>
                {" "}
                <Link href="/carrinho" className="font-medium underline underline-offset-4">
                  Revisar carrinho
                </Link>
              </>
            )}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="mt-6 w-full rounded-lg bg-lente px-6 py-4 text-base font-semibold text-offwhite transition-colors duration-200 hover:bg-lente/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-noite/60 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-60"
        >
          {submitting ? "Processando…" : "Pagar agora"}
        </button>

        <div className="mt-8 flex flex-wrap gap-x-5 gap-y-1 border-t border-noite/10 pt-5 text-xs text-noite/60">
          <Link href="/termos" className="underline underline-offset-4 hover:text-noite">
            Termos de uso
          </Link>
          <Link
            href="/privacidade"
            className="underline underline-offset-4 hover:text-noite"
          >
            Política de privacidade
          </Link>
        </div>
      </form>

      {/* Resumo desktop */}
      <aside className="hidden border-l border-noite/10 bg-areia/60 px-8 py-10 lg:block">
        <div className="sticky top-8">{resumo}</div>
      </aside>
    </div>
  );
}

/** Resumo do pedido (desktop sticky + colapsável mobile — mesmo estado). */
function Resumo({
  cart,
  frete,
  totalEstimado,
  couponCode,
  couponPending,
  couponError,
  onCouponCode,
  onAplicar,
  onRemover,
}: {
  cart: CartView;
  frete: ShippingOption | null;
  totalEstimado: number;
  couponCode: string;
  couponPending: boolean;
  couponError: string | null;
  onCouponCode: (v: string) => void;
  onAplicar: () => void;
  onRemover: () => void;
}) {
  // O resumo renderiza duas vezes (details mobile + aside desktop) — o id do
  // input de cupom precisa ser único por instância.
  const cupomId = useId();
  return (
    <div>
      <ul className="space-y-4">
        {cart.items.map((item) => (
          <li key={item.variantId} className="flex items-center gap-3">
            <div className="relative size-16 shrink-0 rounded-lg bg-white ring-1 ring-noite/10">
              {item.image && (
                <Image
                  src={item.image}
                  alt=""
                  fill
                  sizes="64px"
                  className="object-contain p-1"
                />
              )}
              <span className="absolute -right-2 -top-2 grid size-5 place-items-center rounded-full bg-noite text-[11px] font-semibold text-offwhite">
                {item.quantity}
              </span>
            </div>
            <p className="min-w-0 flex-1 text-sm leading-snug text-noite">
              {item.productName}
              {item.variantName && (
                <span className="block text-xs text-noite/60">{item.variantName}</span>
              )}
            </p>
            <p className="shrink-0 text-sm font-medium tabular-nums text-noite">
              {formatBRL(item.lineTotalCents)}
            </p>
          </li>
        ))}
      </ul>

      {/* Cupom */}
      <div className="mt-5">
        {cart.coupon ? (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-noite/5 px-3.5 py-2.5 text-sm">
            <span className="text-noite">
              Cupom <span className="font-medium">{cart.coupon.code}</span>
            </span>
            <button
              type="button"
              disabled={couponPending}
              onClick={onRemover}
              className="rounded text-noite/70 underline underline-offset-4 hover:text-noite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 disabled:opacity-50"
            >
              Remover
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <label htmlFor={cupomId} className="sr-only">
              Código de desconto
            </label>
            <input
              id={cupomId}
              placeholder="Código de desconto"
              maxLength={40}
              autoComplete="off"
              value={couponCode}
              onChange={(e) => onCouponCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onAplicar();
                }
              }}
              className="min-w-0 flex-1 rounded-lg border border-noite/20 bg-white px-3.5 py-2.5 text-sm uppercase text-noite placeholder:normal-case placeholder:text-noite/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60"
            />
            <button
              type="button"
              disabled={couponPending || !couponCode.trim()}
              onClick={onAplicar}
              className="rounded-lg border border-noite/20 px-4 py-2.5 text-sm text-noite transition-colors duration-200 hover:border-noite/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lente/60 disabled:opacity-50"
            >
              {couponPending ? "…" : "Aplicar"}
            </button>
          </div>
        )}
        {couponError && (
          <p aria-live="polite" className="mt-2 text-sm text-lente">
            {couponError}
          </p>
        )}
      </div>

      <dl className="mt-5 space-y-2 border-t border-noite/10 pt-4 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-noite/70">
            Subtotal · {cart.itemCount} {cart.itemCount === 1 ? "item" : "itens"}
          </dt>
          <dd className="tabular-nums text-noite">{formatBRL(cart.subtotalCents)}</dd>
        </div>
        {cart.discountCents > 0 && (
          <div className="flex justify-between gap-4">
            <dt className="text-noite/70">
              Desconto{cart.coupon ? ` (${cart.coupon.code})` : ""}
            </dt>
            <dd className="tabular-nums text-noite">−{formatBRL(cart.discountCents)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-4">
          <dt className="text-noite/70">Frete</dt>
          <dd className={cn("tabular-nums", frete ? "text-noite" : "text-noite/50")}>
            {frete
              ? frete.priceCents === 0
                ? "Grátis"
                : formatBRL(frete.priceCents)
              : "Inserir endereço de entrega"}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 pt-2">
          <dt className="text-base font-semibold text-noite">Total</dt>
          <dd className="text-base font-semibold tabular-nums text-noite">
            <span className="mr-1.5 text-xs font-normal text-noite/50">BRL</span>
            {formatBRL(totalEstimado)}
          </dd>
        </div>
      </dl>
    </div>
  );
}
