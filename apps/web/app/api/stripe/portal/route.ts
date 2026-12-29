import { NextResponse } from "next/server";

import { defaultLocale, locales, type Locale } from "@/i18n/config";
import { rechazoSiEsDeOtraWeb } from "@/lib/api/origen";
import { rechazoEnPausa } from "@/lib/api/pausa";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolverOrgSiExiste } from "@/lib/org/resolver";
import { getStripe } from "@/lib/stripe/client";
import { billingFullyConfigured } from "@/lib/stripe/env";
import { portalSinCambioDePrecio } from "@/lib/billing/oferta";
import { configuracionDelPortalStartups, enElAnoGratis, programaAprovisionado } from "@/lib/billing/startups";
import { puede, NO_AUTORIZADO } from "@/lib/org/permisos";
import { alertar } from "@/lib/observabilidad/alerta";
import type Stripe from "stripe";

/**
 * LO QUE EL PANEL TRADUCE (15-12-2026). Un fallo pasajero —la base o Stripe no
 * contestan— lleva `code: "reintentar"`, y el panel enseña «Algo salió mal —
 * inténtalo de nuevo.» en su idioma (dashboard/components/errores-de-facturacion.ts).
 * Antes enseñaba `error` tal cual: inglés en los doce idiomas. El texto en
 * inglés se queda para quien llame a la ruta a mano.
 */
const REINTENTAR = "reintentar" as const;

/**
 * Open the Stripe Billing Portal so the customer can change seats, update the
 * card or cancel — self-serve, off the org's stored Stripe customer.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<NextResponse> {
  const ajena = rechazoSiEsDeOtraWeb(req);
  if (ajena) return ajena;
  const pausa = rechazoEnPausa();
  if (pausa) return pausa;

  if (!billingFullyConfigured) {
    return NextResponse.json({ error: "Billing isn't configured yet." }, { status: 501 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  let locale: Locale = "es";
  try {
    const body = (await req.json()) as { locale?: string };
    // Uno de la app o el de respaldo, como en el checkout: va en la URL de vuelta.
    if (typeof body.locale === "string") locale = locales.find((l) => l === body.locale) ?? defaultLocale;
  } catch {
    /* no body — default locale */
  }

  // LA BASE CAÍDA NO ES «NO HAY SUSCRIPCIÓN» (15-12-2026). La lectura de
  // `stripe_customer_id` miraba solo `data` (supabase-js no lanza), así que un
  // fallo de la base respondía 409 «No subscription to manage yet.» a quien SÍ
  // paga — justo cuando venía a arreglar la tarjeta. Y `resolverOrgSiExiste`
  // lanza, sin `catch`: un 500 sin alerta. Ahora: 503 «reintenta» y alerta.
  const baseCaida = async (motivo: string) => {
    console.error("[stripe/portal] la base no contestó:", motivo);
    await alertar({
      nivel: "critico",
      asunto: "Portal de facturación: la base no contesta, los clientes no pueden gestionar su plan ni su tarjeta",
      detalle: { ruta: "/api/stripe/portal", motivo },
      limite: { clave: "stripe-portal:base" },
    });
    return NextResponse.json({ error: "Could not open the billing portal. Try again in a moment.", code: REINTENTAR }, { status: 503 });
  };
  let admin: ReturnType<typeof createAdminClient>;
  let org: Awaited<ReturnType<typeof resolverOrgSiExiste>>;
  try {
    admin = createAdminClient();
    // El cliente de Stripe cuelga de la ORGANIZACIÓN, no del usuario. Con `user.id`
    // aquí, cualquier miembro que no sea el fundador recibía un 409 «no hay nada que
    // gestionar» mientras el 409 del checkout le decía que usara «Gestionar plan»:
    // sin poder comprar y sin poder gestionar.
    org = await resolverOrgSiExiste(admin, user.id);
  } catch (err) {
    return baseCaida(err instanceof Error ? err.message : String((err as { message?: unknown })?.message ?? err));
  }
  if (!org) return NextResponse.json({ error: "No subscription to manage yet." }, { status: 409 });
  // El portal de Stripe cancela la suscripción, cambia la tarjeta y mueve los
  // asientos. No es una pantalla de consulta.
  if (!puede(org.role, "gestionar_facturacion")) {
    return NextResponse.json({ error: NO_AUTORIZADO }, { status: 403 });
  }
  const { data, error } = await admin
    .from("organizations")
    .select("stripe_customer_id")
    .eq("id", org.orgId)
    .maybeSingle();
  if (error) return baseCaida(`organizations (${error.code ?? "sin código"}): ${error.message}`);
  const customer = (data as { stripe_customer_id?: string | null } | null)?.stripe_customer_id;
  if (!customer) {
    return NextResponse.json({ error: "No subscription to manage yet." }, { status: 409 });
  }

  const origin = new URL(req.url).origin;
  try {
    // La configuración se pasa EXPLÍCITAMENTE cuando está aprovisionada. Sin
    // ella, Stripe usa la de por defecto de la cuenta —un ajuste de panel que
    // nadie ha versionado y que nadie revisa—, y ahí `subscription_update` viene
    // DESACTIVADO: el cliente que crece no puede cambiar sus asientos, aunque el
    // 409 del checkout le diga que use «Gestionar plan». La crea
    // `scripts/provision-portal.mjs`.
    //
    // Si falta la variable NO se rompe la ruta: abrir el portal por defecto es
    // mucho mejor que no abrir ninguno —ahí es donde el cliente arregla su
    // tarjeta cuando le falla el cobro—, así que se avisa y se sigue.
    let configuration = process.env.STRIPE_PORTAL_CONFIGURATION_ID;
    // LA OFERTA BLACK FRIDAY (lib/billing/oferta.ts#portalSinCambioDePrecio). Su
    // cupón cuenta tiempo, no facturas, y el portal factura en el acto: un
    // mensual con la oferta que pasara a anual dentro de sus 6 meses se llevaría
    // el −85 % sobre un año entero. Mientras dura lo rebajado, quien entró con la
    // oferta abre la configuración SIN cambio de precio (solo asientos), que
    // crea el mismo script. Sin la variable, todo como antes.
    const configuracionOferta = process.env.STRIPE_PORTAL_CONFIGURATION_ID_OFERTA;
    // UNTWICE FOR STARTUPS (lib/billing/startups.ts). Durante el año gratis la
    // empresa no cambia ni asientos ni precio por su cuenta: su suscripción
    // (`trialing` con `programa=startups`) abre la configuración «startups»
    // (tarjeta, facturas, datos y cancelar al final; sin `subscription_update`).
    // CANCELAR AQUÍ ES COMO SE EVITA LA RENOVACIÓN (12-12-2026): el año gratis
    // pide tarjeta y se renueva solo al precio publicado, y «al final del
    // periodo» en una prueba es el último día de la prueba: Team sigue hasta
    // entonces y no se cobra nada. El panel lo dice (accountPlanStrip.freeYearNote).
    // Si esa configuración NO está puesta, no se abre la de por defecto —que deja
    // de 1 a 500 asientos y cambiar de precio—: se manda a soporte, que también
    // cancela (el texto lo dice: accountPlanStrip.errPortalStartups). Se mira
    // mientras el programa esté aprovisionado, también con el interruptor ya
    // apagado (los años gratis activos siguen). Sin programa, todo como antes.
    const configuracionStartups = configuracionDelPortalStartups();
    const mirarStartups = programaAprovisionado();
    if (configuracionOferta || mirarStartups) {
      let subs: Stripe.ApiList<Stripe.Subscription> | null = null;
      try {
        subs = await getStripe().subscriptions.list({ customer, status: "all", limit: 10 });
      } catch (err) {
        // Si no se puede mirar, la más restringida que haya: la de startups (sin
        // cambios de suscripción) o la de la oferta (sin cambio de precio). Las
        // dos dejan la tarjeta, las facturas y cancelar, que es lo que de verdad
        // hace falta aquí; solo quitan, por esta vez, lo demás.
        console.error("[stripe/portal] subscription lookup failed, using a restricted configuration:", err);
        // Con el programa aprovisionado y SIN la configuración «startups», la de
        // la oferta no sirve de respaldo: deja cambiar asientos, y la suscripción
        // que no se ha podido mirar podría ser un año gratis (un alta manual del
        // respaldo B). Sin saberlo, no se abre nada.
        if (configuracionStartups) configuration = configuracionStartups;
        else if (configuracionOferta && !mirarStartups) configuration = configuracionOferta;
        else {
          return NextResponse.json({ error: "Could not open the billing portal. Try again in a moment.", code: REINTENTAR }, { status: 503 });
        }
      }
      if (subs) {
        if (mirarStartups && subs.data.some((sub) => enElAnoGratis(sub))) {
          if (!configuracionStartups) {
            return NextResponse.json(
              {
                code: "portal_startups_soporte",
                error:
                  "During your free year, plan changes go through our team. To cancel, or for any other change, write to support@bivelio.com and we'll do it for you.",
              },
              { status: 409 },
            );
          }
          configuration = configuracionStartups;
        } else if (configuracionOferta && subs.data.some((sub) => portalSinCambioDePrecio(sub, Date.now()))) {
          configuration = configuracionOferta;
        }
      }
    }
    if (!configuration) {
      console.warn(
        "[stripe/portal] STRIPE_PORTAL_CONFIGURATION_ID sin definir: se usa la configuración por " +
          "defecto de la cuenta. Si en ella no está activado 'subscription_update', un cliente NO " +
          "podrá cambiar sus asientos. Aprovisiónala con scripts/provision-portal.mjs.",
      );
    }
    const session = await getStripe().billingPortal.sessions.create({
      customer,
      ...(configuration ? { configuration } : {}),
      return_url: `${origin}/${locale}/dashboard/account`,
    });
    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error("[stripe/portal] create session failed:", err);
    return NextResponse.json({ error: "Could not open the billing portal.", code: REINTENTAR }, { status: 502 });
  }
}
