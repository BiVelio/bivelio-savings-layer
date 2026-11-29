import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolverOrgSiExiste } from "@/lib/org/resolver";
import { getStripe } from "@/lib/stripe/client";
import { billingFullyConfigured } from "@/lib/stripe/env";
import { portalSinCambioDePrecio } from "@/lib/billing/oferta";
import { puede, NO_AUTORIZADO } from "@/lib/org/permisos";

/**
 * Open the Stripe Billing Portal so the customer can change seats, update the
 * card or cancel — self-serve, off the org's stored Stripe customer.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<NextResponse> {
  if (!billingFullyConfigured) {
    return NextResponse.json({ error: "Billing isn't configured yet." }, { status: 501 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  let locale = "es";
  try {
    const body = (await req.json()) as { locale?: string };
    if (typeof body.locale === "string" && body.locale.length <= 5) locale = body.locale;
  } catch {
    /* no body — default locale */
  }

  const admin = createAdminClient();
  // El cliente de Stripe cuelga de la ORGANIZACIÓN, no del usuario. Con `user.id`
  // aquí, cualquier miembro que no sea el fundador recibía un 409 «no hay nada que
  // gestionar» mientras el 409 del checkout le decía que usara «Gestionar plan»:
  // sin poder comprar y sin poder gestionar.
  const org = await resolverOrgSiExiste(admin, user.id);
  if (!org) return NextResponse.json({ error: "No subscription to manage yet." }, { status: 409 });
  // El portal de Stripe cancela la suscripción, cambia la tarjeta y mueve los
  // asientos. No es una pantalla de consulta.
  if (!puede(org.role, "gestionar_facturacion")) {
    return NextResponse.json({ error: NO_AUTORIZADO }, { status: 403 });
  }
  const { data } = await admin
    .from("organizations")
    .select("stripe_customer_id")
    .eq("id", org.orgId)
    .maybeSingle();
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
    if (configuracionOferta) {
      try {
        const subs = await getStripe().subscriptions.list({ customer, status: "all", limit: 10 });
        if (subs.data.some((sub) => portalSinCambioDePrecio(sub, Date.now()))) configuration = configuracionOferta;
      } catch (err) {
        // Si no se puede mirar, la restringida: deja la tarjeta, las facturas,
        // cancelar y los asientos —lo que de verdad hace falta aquí— y solo
        // quita, por esta vez, el cambio de precio.
        console.error("[stripe/portal] subscription lookup failed, using the offer configuration:", err);
        configuration = configuracionOferta;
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
    return NextResponse.json({ error: "Could not open the billing portal." }, { status: 502 });
  }
}
