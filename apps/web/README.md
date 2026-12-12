# apps/web — BV-SALA product web (app.untwice.com and savings.bivelio.com)

> PROPRIETARY AND CONFIDENTIAL — © 2026 BiVelio Inc. All Rights Reserved.

> **Hosts today (December 2026).** The same app answers on three hosts, and
> [`lib/hosts/reglas.ts`](lib/hosts/reglas.ts) decides what each one serves:
>
> - `app.untwice.com`: accounts (sign-in, sign-up, dashboard, keys and billing).
> - `savings.bivelio.com`: the license and metering API that installed clients
>   call, plus the webhooks and crons. Those paths are never redirected. From
>   phase 4 of the migration, its public pages lead to their twin on
>   [untwice.com](https://untwice.com).
> - `bivelio-savings-web.vercel.app`: the Vercel copy, with the rules of
>   `savings.bivelio.com`.
>
> The public website, untwice.com, is built and deployed separately: it is not
> in this repository. The sections below are the original plan, kept as history.

## ⚠️ Boundary — read this first

This is the **product web for BV-SALA** (marketing + savings verifier), served at
`savings.bivelio.com`. It lives **only** in this repo.

**It is NOT the official `bivelio.com` corporate website.** The corporate site is
a **separate repo and a separate Vercel project** and must never be edited,
redeployed, or have its domain reassigned from here. This app deploys to its
**own** Vercel project with the **`savings.` subdomain only** — the apex (`@`) and
`www` stay on the corporate project, untouched.

## What this is

A framework-free `index.html` that runs the **real BV-SALA optimizer** in the
visitor's browser — not a re-implementation. The page imports
`vendor/bv-sala.js`, a self-contained ESM bundle compiled from the exact same
TypeScript the SDK ships (`src/`, minified, no sourcemap). So:

- **Panel A (format verifier)** runs the product's real `FormatSelector` on
  whatever JSON you paste — same token counting, same activation thresholds.
- **Panel B (bill projector)** can run the whole execution pipeline
  (`createSavingsLayer`) over a representative workload and set its levers from a
  **measured** run — real cache hits, format compression, output budgets and
  provider-cached input — then applies **your** prices to project the bill.

The LLM is mocked (no keys, no network), but every optimization decision is the
product's real logic. Everything runs locally; **no data leaves the page**.

## Run it locally

```bash
pnpm web:build        # compile src/ → apps/web/vendor/bv-sala.js (part of `pnpm build`)
pnpm web:dev          # → http://localhost:4321  (zero-dependency static server)
```

`vendor/bv-sala.js` is committed so the static deploy needs no build step. Regenerate
it with `pnpm web:build` (or `pnpm build`) whenever `src/` changes, so the verifier
stays byte-identical to the shipped SDK.

## Deploy to Vercel (savings.bivelio.com)

Launch host is **Vercel** (least maintenance; same platform as the corporate
site). Steps:

1. **Create a NEW Vercel project** (do not reuse the corporate project). Set its
   **Root Directory to `apps/web`** — de ahí que `vercel.json` viva en esta
   carpeta y no en la raíz del repo: desde la raíz, Vercel no lo lee. Es una app
   Next.js con build; las cabeceras de seguridad están en `next.config.mjs`.
   `vercel.json` declara **los crons**.
2. **Da de alta `CRON_SECRET`** en las variables del proyecto. Vercel solo manda
   la cabecera `Authorization: Bearer $CRON_SECRET` **si la variable existe**;
   sin ella el cron se registra, se llama cada noche, `/api/cron/dunning`
   responde 501 y no hace nada. Es un fallo cerrado **y silencioso**: parece que
   funciona. Las demás variables, en `.env.local.example`.
3. In that project's **Domains**, add `savings.bivelio.com`.
4. In DNS for `bivelio.com`, add the record Vercel shows for the subdomain
   (a `CNAME` `savings` → Vercel). The apex and `www` are **not** touched.

That's it — no servers, TLS and scaling are automatic.

## UnTwice for Startups (switch OFF by default)

One free year of Cloud Team (10 seats) for verified startups, activated with a
personal, signed, single-use link. Rules in `lib/billing/startups.ts`.

- **Issue** a link at `/<locale>/dashboard/startups` (or `POST /api/startups/vale`),
  only for the addresses in `BVSALA_STARTUPS_EMISORES`. The link is
  `/<locale>/dashboard/account?vale=…`; it carries an HMAC of the email (never
  the email), an opaque program code (`p01`…), the company domain, a `vale_id`,
  the issuer's user id and a 14-day expiry. The email has to be on the company
  domain (or a subdomain of it) unless the issuer explicitly confirms otherwise.
  Program names never go in this public repo.
- **Activate**: the company's org owner signs in with that email and clicks the
  button. The checkout route checks the signature, expiry, session email,
  revocation list, disposable email, owner role, live subscription (409),
  single use (Stripe Search by `vale_id`, by domain and by org within the
  program, any status) and that the org's Stripe customer has no saved payment
  method, default or attached (otherwise: support). Then: Team yearly × 10,
  `trial_end` on the same date next year, `missing_payment_method=cancel`, no
  discounts, no Adaptive Pricing, metadata `programa=startups`. The Checkout
  idempotency key is the company domain only, so a domain never has two open
  sessions (a second, different request within 24 h gets 409
  `activacion_en_curso`).
- **Revoke** one link by adding its `vale_id` (or every link of an issuer by
  adding the issuer's user id) to `BVSALA_STARTUPS_VALES_ANULADOS`; rotating
  `BVSALA_STARTUPS_SECRETO` revokes every outstanding link.
- **Portal**: during the free year it opens `STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS`
  (no seat or price changes); without it, support. The webhook is unchanged.

Variables (names only; values live in Vercel): `BVSALA_STARTUPS` (`1` = on),
`BVSALA_STARTUPS_SECRETO` (secret, never displayed), `BVSALA_STARTUPS_EMISORES`,
`STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS` (created by `scripts/provision-portal.mjs`,
run by the owner), `BVSALA_STARTUPS_VALES_ANULADOS` (optional, not secret). With the switch off nothing changes; free years already
active keep running and keep their portal while the portal variable is set.

## The API surface (api.savings.bivelio.com)

The customer SDK phones home for **license validation** and **usage reporting**.
That machine-to-machine API is added in CP-1 as Vercel functions. Start simple
(`savings.bivelio.com/api/*`) or attach `api.savings.bivelio.com` to the same
project for a clean public API host — same code, same project family, no new
servers. See [`docs/DEPLOYMENT-TOPOLOGY.md`](../../docs/DEPLOYMENT-TOPOLOGY.md).

## Roadmap (CP-1)

This static page is the landing, and it **already imports the real
`@bivelio/savings-layer`** (browser-safe bundle) — so the marketing numbers are
guaranteed identical to the product's, no Next.js required. CP-1 next adds, in
the same `savings.bivelio.com` project, a surface for **user registration** and
the **dashboard + billing**, and exposes the SDK's licensing/metering endpoints
as Vercel functions.
