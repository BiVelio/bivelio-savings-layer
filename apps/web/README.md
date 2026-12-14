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

**Card required, renews automatically** (CEO decision, 2026-12-12, replacing
plan D5): the company adds a debit or credit card at activation to verify
itself (card only: `payment_method_types=["card"]`, so no SEPA debit); €0
today. On the same date next year the Team yearly plan renews at its published
price (the Team yearly Price: fixed fee for the included seats, each extra seat
on top) unless the company cancels before, from “Manage plan” (cancel at period
end = the last day of the trial, so nothing is charged; the account page then
says it won't renew). **Cancelling is free up to the day before the charge;
once charged, the second year isn't refunded** (CEO decision A, 2026-12-13):
the activation card, the plan note, the back-from-Stripe banner, the
portal-to-support message and the public form say so before anyone pays.
The app tells them we remind them 30 and 7 days before
(`STARTUPS.diasDeAviso`); those reminders are ours, not Stripe's account-level
setting. A €0.50 refunded test charge is pending the CEO and NOT implemented:
its only seam is `lineasDelCargoDePrueba()`.

> ⛔ **Before switching `BVSALA_STARTUPS` on in production:** the 30- and 7-day
> reminder emails are **built but OFF** (see «Renewal reminders» below). They
> have to be **on** first: the CEO's OK to the email (it shares template and
> sender with other products) and `BVSALA_STARTUPS_AVISOS=1`. The daily cron
> entry is already in `vercel.json` (CEO's OK, 2026-12-12). At the latest 11
> months after the first activation.

- **Issue** a link at `/<locale>/dashboard/startups` (or `POST /api/startups/vale`),
  only for the addresses in `BVSALA_STARTUPS_EMISORES` with a verified email (the
  issuer reaches it from the rail section «UnTwice for Startups», which nobody
  else gets; see the console below). The link is
  `/<locale>/dashboard/account?vale=…`; it carries an HMAC of the email (never
  the email), an opaque program code (`p01`…), the company domain, a `vale_id`,
  the issuer's user id and a 14-day expiry. The email has to be on the company
  domain (or a subdomain of it) unless the issuer explicitly confirms otherwise.
  Program names never go in this public repo.
- **Activate**: the company's org owner signs in with that email and clicks the
  button. The checkout route checks the signature, expiry, session email,
  revocation list, disposable email, owner role, live subscription (409) and
  single use (Stripe Search by `vale_id`, by domain and by org within the
  program, any status). A card already saved on the org's Stripe customer no
  longer sends the company to support: the card is collected anyway. Then: Team
  yearly × 10, `payment_method_collection=always`, `payment_method_types=["card"]`, `trial_end` on the same date
  next year, `missing_payment_method=cancel` as a safety net (a removed card
  cancels instead of leaving an unpaid invoice), no discounts, no Adaptive
  Pricing, metadata `programa=startups` and `renovacion=automatica`. The Checkout
  idempotency key is the company domain only, so a domain never has two open
  sessions (a second, different request within 24 h gets 409
  `activacion_en_curso`).
- **Revoke** one link by adding its `vale_id` (or every link of an issuer by
  adding the issuer's user id) to `BVSALA_STARTUPS_VALES_ANULADOS`; rotating
  `BVSALA_STARTUPS_SECRETO` revokes every outstanding link.
- **Portal**: during the free year it opens `STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS`
  (card, invoices, details and cancel at period end; no seat or price changes);
  without it, support (which also cancels). The webhook is unchanged: the
  renewal is the trial turning `active`.

Variables (names only; values live in Vercel): `BVSALA_STARTUPS` (`1` = on),
`BVSALA_STARTUPS_SECRETO` (secret, never displayed), `BVSALA_STARTUPS_EMISORES`,
`STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS` (created by `scripts/provision-portal.mjs`,
run by the owner), `BVSALA_STARTUPS_VALES_ANULADOS` (optional, not secret). With the switch off nothing changes; free years already
active keep running and keep their portal while the portal variable is set.

### The startup console (second switch, OFF by default)

An issuer-only console that runs the program by itself: partner communities
with a private application link, an applications queue, invitations (one or a
pasted batch) that **email the personal activation link automatically**, the opening
guard and an activity log. Rules in `lib/startups/*`; the vale is still the one
from `lib/billing/startups.ts` (community code = `socio`, issuer = `emisor`).

- **Who**: only with `BVSALA_STARTUPS_CONSOLA=1` **and** `BVSALA_STARTUPS=1`, for
  the addresses in `BVSALA_STARTUPS_EMISORES` with a verified email. Anyone else
  gets no rail section (it is not in the HTML or the RSC payload, its labels live
  in `app.sidebar`, which no client message branch carries, and the console texts
  travel in their own branch, `consola`) and a 404 on every page and route (all
  methods, `OPTIONS` and `HEAD` included). Off: every console page and route is a
  404 and the issuer's rail section keeps only the manual link item; nothing
  changes for anyone else.
- **Pages**: `/<l>/dashboard/startups/consola/{invitaciones,solicitudes,comunidades,actividad}`
  (issuer-only rail section «UnTwice for Startups»: the four console pages plus
  the manual link page). The rail is decided on the server by
  `startupsEnElRail(user)` (`lib/startups/consola.ts`) with the same gates as the
  pages: the four console items need `puedeUsarLaConsola`, the manual link item
  needs `puedeUsarLosEnlacesAMano` (issuer, verified email, `BVSALA_STARTUPS=1`)
  and **stays when the console is off**. The manual link page
  `/<l>/dashboard/startups` stays; it now says that it sends no email and links
  to the console, and below its form it keeps the program history read from
  Stripe (#689).
- **Routes** (POST with `{ accion, … }`, every other method 404):
  `/api/startups/consola/comunidades` (crear, editar, pausar, reanudar,
  enlace_nuevo, enlace_retirar), `/api/startups/consola/invitaciones` (invitar,
  lote, reenviar, revocar, enviar_programadas), `/api/startups/consola/solicitudes`
  (aprobar, rechazar) and `GET /api/startups/consola/exportar` (CSV, every row,
  paged). The POST routes also require `Content-Type: application/json` and
  `Sec-Fetch-Site: same-origin` (or a same-origin `Origin`); anything else is a
  404 (the session cookie is SameSite=Lax, which other subdomains could ride).
- **Community codes** are typed by the issuer, always (the code from the
  private partner registry; the console never hands one out in order). A code can
  be corrected while the community has no invitations; after that it is fixed,
  because it already travelled in a vale and in Stripe.
- **Public form**: `/<l>/startups/solicitar/<token>` → `POST /api/startups/solicitar`.
  No login; it names no community or partner. Before anyone applies it says
  what activating means, the same facts as the email and the Account page
  (#688): a debit or credit card, €0 today (formatted from Team yearly's
  currency, no Stripe call), automatic renewal at the published price after 12
  months unless cancelled, the reminders `STARTUPS.diasDeAviso` (30 and 7)
  days before, and that cancelling is free up to the day before the charge
  while a charged second year isn't refunded. A hidden trap field with a name no
  browser autofills (filled = stored but flagged, never auto-approved, shown in
  the queue), rate limits (5 per IP per 10 min before anything; 3 per email and
  per domain per day, counted only once the link and the data are valid; per
  instance), disposable and free-mail rejection, email on the website's domain
  (D9). The applicant's address is **not** verified at this point, so an
  application never locks a company out: the same address can't apply twice for
  the same domain, but another address of the same company can, and the queue
  shows them together («N more applications from this company», «already has an
  invitation»). The link is derived from `BVSALA_STARTUPS_SECRETO` (own derived
  key) and only its SHA-256 is stored; rotating gives a new version, an old one
  never comes back.
- **One per company** looks at the whole family of the domain (the domain, its
  parents and its subdomains): `eu.acme.com` is `acme.com`. Automatic approval
  needs the **exact** domain in the community's list, no trap, and no other live
  invitation or open application of the same company.
- **Opening**: the programme opened on 2026-12-14 00:00 UTC (`CONSOLA.aperturaMs`;
  it replaces D8, which held real companies until 2027-01-01). Every invitation
  is emailed when it is issued, to any company. Invitations stored as
  `programada` before the opening do **not** go out on their own (no cron): the
  issuer presses «Send scheduled now» (50 per press).
- **Vales and races**: a console vale has a `vale_id` of the form `consola_…`
  (manual links keep the old 22-character ids). It only activates while it is
  the **current** `vale_id` of an invitation in `enviando`, `enviada` or
  `activada`; resend makes a new one current, revoke flips the state. Every write
  to an invitation is a compare-and-set on its `version`, and a send first
  **reserves** the row (`enviando`, new vale current) and only then emails: two
  tabs, a retry or «Send scheduled now» pressed twice cannot send two emails or
  leave two live links. Checkout and the Account page look a console vale up in
  `bvsala.startups_invitaciones` **whether the console switch is on or off**
  (turning the console off revives nothing); a manual vale never touches the
  database. Fail closed: if the database does not answer, no activation.
- **Activated** is read lazily from Stripe on the invitations page
  (`metadata['programa']:'startups'`, read-only, by current vale or by domain);
  the webhook is unchanged.
- **Email**: one template only, «Your free year of UnTwice Cloud Team», through
  the app's Resend account (`RESEND_API_KEY`, sender `remitenteDe("savings")`,
  replies to support), in the UnTwice shell and **in English only** (CEO
  decision, 2026-12-12: to everyone, whatever the recipient's or the console's
  language). The invitation's language only goes in the link
  (`/<l>/dashboard/account?vale=…`), so the app opens in theirs; the console's
  language field sets just that. With numbered steps
  (sign in with this address and confirm it, activate as the owner, card on
  Stripe, €0 today) and what happens at month 12 (automatic renewal at the
  published price unless cancelled; reminders 30 and 7 days before, from
  `STARTUPS.diasDeAviso`; how to cancel: `ANO_GRATIS.fin` in
  `lib/correo/textos-startups.ts`), the same facts as
  the Account page since #688. An `Idempotency-Key` per vale. The reminders
  themselves are a separate email and cron, OFF by default (see «Renewal
  reminders» below): the console email promises them exactly as the Account
  page does.
  Rejecting an application sends nothing; the reason is only for the issuer.
- **Never in logs**: email addresses. The audit table refuses any `@` (a CHECK).

Variables (names only): `BVSALA_STARTUPS_CONSOLA` (`1` = on),
`BVSALA_STARTUPS_DOMINIOS_PRUEBA` (comma-separated, not secret), plus the program's
`BVSALA_STARTUPS`, `BVSALA_STARTUPS_SECRETO`, `BVSALA_STARTUPS_EMISORES`,
`BVSALA_STARTUPS_VALES_ANULADOS`, `STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS`, and
the app's existing `RESEND_API_KEY`, `STRIPE_SECRET_KEY` and Supabase keys.

**Database — `db/migrations/0038_startups_consola.sql` (written, NOT applied).**
Exactly the four tables of the CEO's OK of 12-12-2026, in `bvsala`
(`startups_comunidades`, `startups_solicitudes`, `startups_invitaciones`,
`startups_eventos`); no voucher table. RLS on with no policies, nothing for
`anon`/`authenticated`, the audit log append-only. It touches no existing table
and no RPC and only requires the base schema, so it can go in before 0036/0037
(an explicit exception to rule 2 that the owner decides). The owner applies it,
after noting the time (PITR), with the Management API loop of
`docs/RUNBOOK-MIGRACIONES-PROD.md` (`PENDIENTES="0038"`); diagnosis:
`select to_regclass('bvsala.startups_comunidades') is not null and to_regclass('bvsala.startups_solicitudes') is not null and to_regclass('bvsala.startups_invitaciones') is not null and to_regclass('bvsala.startups_eventos') is not null;`.
Order: apply 0038 → deploy → set `BVSALA_STARTUPS_CONSOLA=1` → redeploy.

**Rollback**: set `BVSALA_STARTUPS_CONSOLA` empty and redeploy (every console
page and route goes back to 404; checkout keeps reading the tables for console
vales, so a revoked link stays revoked). Dropping the tables is optional and is
written, in reverse order, in the header of 0038; after a drop, a console link
that has not expired yet (14 days at most) fails closed until it does. Free
years already activated live in Stripe and do not depend on these tables.

**Personal data, retention and erasure (proposal, pending the CEO).** The
tables hold the applicant's company name, website, work email and note, and the
invitee's email, because the console needs them to send and resend; the audit
log holds no email. The public form promises nothing beyond the general privacy
policy, which does not yet describe the program. Proposed rule, for the CEO to
approve together with any privacy-policy text: delete rejected applications and
never-activated invitations 12 months after their last change. Erasure on
request (owner only, SQL editor; the service role has no DELETE): find the rows
by address, then
`delete from bvsala.startups_invitaciones where email = '<address>' and estado <> 'activada';`
and `delete from bvsala.startups_solicitudes where email = '<address>';`
(audit rows keep only ids and domains; their links are set to null). An
activated company's data lives in Stripe and in its UnTwice account.

### Renewal reminders (third switch, OFF by default)

The reminders the app already promises (Account page, plan card, console
email: «we remind you 30 and 7 days before»). Rules in `lib/startups/avisos.ts`,
email in `lib/correo/aviso-renovacion.ts` (texts: `textos-aviso-renovacion.ts`,
English only), route `GET /api/startups/avisos`, called by Vercel Cron once a
day.

- **What it does, once a day**: reads Stripe, **read-only**
  (`subscriptions.search` with `metadata['programa']:'startups' AND
  status:'trialing'`, `expand: ["data.customer"]`, every page; and
  `prices.retrieve(…, { expand: ["tiers"] })` once per Price), keeps the free
  years whose `trial_end` falls exactly **30 or 7 UTC calendar days** from today
  (`STARTUPS.diasDeAviso`) and that **will be charged** (`alAcabarLaPrueba`, the
  same reading as the issuer's history): not cancelled
  (`cancel_at_period_end`, or `cancel_at` on or before the end, are skipped),
  with a card (subscription or customer default) and one yearly line of a
  **Team yearly Price** (`STRIPE_PRICE_ID_TEAM_YEARLY` or a previous Team id;
  `metadata.plan`, if present, must be `equipo`: the Stripe account is shared)
  with no discount or tax that would change the amount (those are skipped and
  raise a warning alert, so nobody gets a wrong figure; the program sets none).
  Without a card: `missing_payment_method=cancel` (what the vale's checkout
  sets) or `pause` means nothing is charged, so no reminder; anything else
  (`create_invoice`, or no `trial_settings`, e.g. a manual subscription without
  «Cancel immediately») means Stripe **will invoice** the year: no reminder (it
  says «charged to your card») and a **critical** alert with the subscription
  id so support writes to the company. Same critical alert for the ones that
  will be charged but have no customer or no valid email. Each one in the
  window is **read again live** (`subscriptions.retrieve`, `expand:
  ["customer"]`) right before sending, because Stripe Search lags: a
  cancellation a minute ago must not get «renews automatically». Each gets one email to the Stripe customer's address: «Your free
  year of UnTwice Cloud Team ends on <date>. On <date> the Team yearly plan
  renews automatically at <price> a year for <seats> seats, charged to your
  card, unless you cancel before.», then how to cancel
  (`AVISO_RENOVACION.cancelar` in `lib/correo/textos-aviso-renovacion.ts`),
  button to `/<l>/dashboard/account` on
  app.untwice.com. The price is computed from **that subscription's own
  Price** and quantity (what Stripe will charge), the date is the trial end's
  UTC day, both formatted in English.
- **Language**: the email is **always in English** (CEO decision, 2026-12-12,
  same as the console email). The recipient's locale only goes in the button's
  link (`/<l>/dashboard/account`), so the app opens in theirs: `metadata.idioma`
  of the subscription (the checkout of the vale now stores the activation
  locale there; the session itself is unchanged), else the first app locale in
  the customer's `preferred_locales`, else English.
- **Idempotent without writing to Stripe**: the window is one exact UTC day,
  so tomorrow never repeats today's reminder; within the day each email carries
  Resend's `Idempotency-Key` (`bvsala-startups-aviso-v1-<sub>-d<30|7>-<trial_end>`),
  kept 24 h by Resend, so a retry or a second run the same day sends nothing new
  (a 409 from Resend counts as already sent). Trade-off: if the cron does not
  run at all on a window day, that reminder is lost (the other one remains);
  every failure raises a critical alert and the fix is to re-run it **the same
  UTC day**. Storing «reminder sent» in subscription metadata would remove that
  gap, but it writes to Stripe and needs the CEO's OK (not given).
- **Time budget**: 210 s counted from the start of the request (the Stripe
  read included), checked before each live re-read and again before each send;
  whatever is left is reported as pending (207 + critical alert) for a same-day
  re-run. `maxDuration` is 300 s: after the budget there is room for at most
  one slow re-read and Price read (or one send) plus the route's alerts.
- **Who can call it**: only with `BVSALA_STARTUPS_AVISOS=1` **and**
  `Authorization: Bearer $CRON_SECRET` (what Vercel Cron sends; compared in
  constant time). Anything else, and every other method, is a 404. Switched on
  without `CRON_SECRET`: 404 plus one critical alert per instance. With the
  header: 501 without `STRIPE_SECRET_KEY`/`RESEND_API_KEY` (alert), 502 if Stripe
  does not answer (alert, nothing sent), 207 if some email failed (alert with
  subscription ids), 200 otherwise. `?seco=1` decides and composes but sends
  nothing (a dry run; it needs no `RESEND_API_KEY`). It does **not** depend on
  `BVSALA_STARTUPS`: switching the program off does not end free years already
  running, and their reminders must still go out.
- **Never in logs or alerts**: email addresses. The response and the log line
  carry counts only; alerts carry subscription ids and reasons.
- **Sender**: the console email's (`enviarCorreoDeStartups`: `remitenteDe("savings")`,
  replies to support, the app's Resend account).

**The cron entry IS in `vercel.json`** (CEO's OK, 2026-12-12): daily at
09:00 UTC, next to the other crons, with the same
`Authorization: Bearer $CRON_SECRET` that Vercel sends to `/api/cron/*`. It is
scheduled even while the reminders are OFF: with `BVSALA_STARTUPS_AVISOS`
unset the daily call gets a 404 and reads and sends nothing, so the switch is
still the only gate. The test `app/api/startups-avisos.test.ts` requires
exactly this entry (plus, optionally, the second daily run below); any other
path or schedule for this route fails it:

```json
{ "path": "/api/startups/avisos", "schedule": "0 9 * * *" }
```

Optional safety net, not added: a second daily run (for example
`"0 15 * * *"`) re-sends only what failed in the morning; the idempotency keys
make it a no-op otherwise.

Variables (names only): `BVSALA_STARTUPS_AVISOS` (`1` = on; anything else =
off), plus the app's existing `CRON_SECRET`, `STRIPE_SECRET_KEY` and
`RESEND_API_KEY`. Order: CEO's OK to the email → `BVSALA_STARTUPS_AVISOS=1` →
redeploy (the cron entry is already deployed) → optionally call it once by
hand with `?seco=1` and read the counts. **Rollback**: set
`BVSALA_STARTUPS_AVISOS` empty and redeploy (the route goes back to 404; the
cron entry stays, it then gets a 404).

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
