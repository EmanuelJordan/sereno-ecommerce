# Frete — Melhor Envio (leia antes de mexer em `src/server/shipping/`)

Referência da integração de frete do Sereno. O carrier real é o **Melhor Envio**
(agregador: cota vários transportadores — Correios, Jadlog, Loggi… — com desconto
de contrato e, na Fase 2, gera etiqueta + rastreio). A abstração `ShippingProvider`
isola tudo isso do checkout: trocar de provider é `SHIPPING_PROVIDER` no env.

## Estado atual

- **Fase 1 — cotação (feito, 2026-08-10).** Preço e prazo reais no checkout.
- **Fase 2 — etiqueta + rastreio (pendente).** O botão "Postar" do painel de
  logística gera a etiqueta e grava o rastreio sozinho (gasta crédito). Ver o fim
  deste doc.

## Arquitetura

```
checkout / carrinho / /api/shipping/quote
        │  (falam só com a interface — nunca com o carrier)
        ▼
src/server/shipping/service.ts   quoteShipping() + resolveShippingOption()
        │  provider ativo (registry por SHIPPING_PROVIDER)
        ▼                              ╲ falha/timeout/vazio
melhorenvio/provider.ts                 ╲── fallback ──▶ mock/provider.ts (tabela)
        │  monta o corpo, cura em 2 métodos
        ▼
melhorenvio/client.ts  →  POST {API}/api/v2/me/shipment/calculate
```

- **`types.ts`** — interface `ShippingProvider`/`ShippingOption` (imutável).
- **`registry.ts`** — `mock` (tabela + fallback) e `melhorenvio` (carrier real).
- **`service.ts`** — valida CEP, cota pelo provider ativo e, com carrier real,
  **cai na tabela** em qualquer tropeço. Só o mock ativo pode dar "sem frete".
- **`rules.ts`** — `FREE_ECONOMY_OVER_CENTS` (R$ 300): frete econômico grátis
  acima disso. Regra compartilhada mock↔carrier e espelhada na copy do site.
- **`package.ts`** — `PACKAGE_SPEC` (dimensões + peso da caixa). Ajuste aqui.
- **`melhorenvio/`** — `client.ts` (HTTP), `provider.ts` (curadoria), `types.ts`.

## Cotação (Fase 1)

`POST /api/v2/me/shipment/calculate` — **somente leitura, não gasta crédito**.

Corpo enviado:

```jsonc
{
  "from": { "postal_code": "<SHIPPING_ORIGIN_CEP>" },
  "to":   { "postal_code": "<CEP do cliente>" },
  "package": { "height": 7, "width": 20, "length": 16, "weight": 0.5 },
  "options": { "insurance_value": <subtotal em reais>, "receipt": false, "own_hand": false }
}
```

- O `insurance_value` = subtotal do pedido → **valor declarado** (protege contra
  extravio; ver o status `EXTRAVIADO` na logística).
- ⚠ **v1 cota UM pacote** independentemente da quantidade: a interface de cotação
  só conhece CEP + subtotal, não o nº de itens (igual ao comportamento da tabela).
  Refinar passando a quantidade quando pedidos com muitas unidades importarem.

**Curadoria.** A API devolve N serviços; reduzimos a **dois** para não poluir o
checkout: `economico` (menor preço) e `expresso` (menor prazo, só se for outro
serviço). Serviços com `error` (rota não atendida) são descartados. O preço vem
como string em reais ("24.50") → centavos inteiros. O `carrier` real fica no
campo `carrier`/`label` (ex.: "Econômico (Correios)"); o slug do método é estável.

**Resiliência.** Timeout de 5 s; qualquer falha (rede, timeout, status ≠ 2xx,
resposta vazia) → **fallback para a tabela** (`mock`). O funil de compra nunca
trava por frete. Cada fallback é logado (`logger.error`/`warn`, sem PII). Há um
cache em memória de 15 min por (CEP, subtotal) para não repetir chamadas na mesma
sessão (quote → parcelas → checkout).

## Configuração (env)

| Var | Papel | Default |
|-----|-------|---------|
| `SHIPPING_PROVIDER` | `mock` ou `melhorenvio` | `mock` |
| `MELHOR_ENVIO_TOKEN` | **segredo**: token pessoal do painel (Bearer) | — |
| `MELHOR_ENVIO_API_URL` | base da API | `https://sandbox.melhorenvio.com.br` |
| `SHIPPING_ORIGIN_CEP` | CEP de origem (de onde se posta) | `01001000` |

**Preflight fail-closed** (`src/env.ts`): com `SHIPPING_PROVIDER=melhorenvio` o
token é obrigatório no boot (qualquer ambiente) e, em **produção**, a URL não pode
apontar para o sandbox. Produção usa `https://www.melhorenvio.com.br`.

### Gerar o token

Painel do Melhor Envio → **Configurações → Tokens** (app/OAuth). Escopos mínimos
da Fase 1: cotação (`shipping-calculate`). Para dev, gere um token no **sandbox**
(`sandbox.melhorenvio.com.br`, cadastro separado). O token é **segredo**: nunca
vai para o git — entra no `.env` (local) e no mapa de senhas.

O Melhor Envio **exige um `User-Agent`** identificando a aplicação + um e-mail de
contato (derivamos de `EMAIL_FROM`); sem ele a API recusa a requisição.

## Verificação manual (dev, sandbox)

1. `.env`: `SHIPPING_PROVIDER=melhorenvio` + `MELHOR_ENVIO_TOKEN=<token sandbox>`.
2. `pnpm dev` → no checkout, digite um CEP → veja **Econômico + Expresso** reais.
3. Derrube o Melhor Envio de propósito (token inválido) → a cotação cai na tabela
   (o pedido segue). Confira o `logger.error` de fallback.

## Fase 2 — etiqueta + rastreio (pendente)

Do painel `/admin/logistics`, "Postar" deixaria de pedir digitação: adiciona ao
carrinho do Melhor Envio → paga com crédito (`checkout`) → gera a etiqueta
(`generate`/`print`) → grava `trackingCode`/`shippingCarrier` no pedido. Gasta
crédito e tem mais partes (por isso veio depois). Persistir o **serviço escolhido**
(id do Melhor Envio) no pedido é pré-requisito — hoje só guardamos o slug do
método (`economico`/`expresso`) e o carrier é setado na postagem.
