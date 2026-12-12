import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/client";
import { billingFullyConfigured, priceIdForPlan, type BillingPeriod } from "@/lib/stripe/env";
import { preciosReconocidos, productosReconocidos } from "@/lib/stripe/atribucion";
import {
  OFERTA_BLACK_FRIDAY,
  codigoPropioGanaALaOferta,
  esLaPromocionDeLaOferta,
  promocionDeLaOferta,
} from "@/lib/billing/oferta";
import {
  ASIENTOS_INCLUIDOS_EQUIPO,
  PLANES_DE_PAGO,
  PLANES_EN_VENTA,
  PLAN_POR_DEFECTO,
  type PlanDePago,
} from "@/lib/billing/planes";
import type Stripe from "stripe";
import { MAX_ASIENTOS, normalizarAsientos } from "@/lib/billing/asientos";
import {
  STARTUPS,
  busquedasDeUnSoloUso,
  choqueDeIdempotencia,
  claveDeIdempotencia,
  configuracionDelPortalStartups,
  finDelAnoGratis,
  parametrosDeLaSesion,
  secretoDeStartups,
  startupsEncendido,
  tieneMetodoDePagoGuardado,
  valeAnulado,
  verificarVale,
  type ContenidoDelVale,
} from "@/lib/billing/startups";
import { locales } from "@/i18n/config";
import { esCorreoDesechable } from "@/lib/license/medir";
import { resolverOrgDelUsuario } from "@/lib/org/resolver";
import { puede, NO_AUTORIZADO } from "@/lib/org/permisos";
import { alertar } from "@/lib/observabilidad/alerta";
import { valeAnuladoEnLaConsola } from "@/lib/startups/anulacion";

/**
 * Start a Stripe Checkout for a plan on sale — Pro (per seat) or Team — monthly
 * or yearly. The commission plan is closed to new customers (2026-09-29). Auth'd
 * by the cookie session. La organización se RESUELVE (creándola si hace falta) y
 * su id viaja en la metadata de la sesión y de la suscripción junto al `user_id`
 * de quien compra — dos datos distintos que hasta ahora eran el mismo. Returns the
 * hosted Checkout URL; the client redirects.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Estados de suscripción con los que NO se abre otro checkout. La MISMA lista
 * para nuestra tabla y para Stripe: si un día divergen, una de las dos guardias
 * deja pasar lo que la otra bloquea. (`unpaid` fuera a propósito: ver abajo.)
 */
const ESTADOS_QUE_BLOQUEAN: ReadonlySet<string> = new Set(["active", "trialing", "past_due", "incomplete"]);
const MENSAJE_PAGO_EN_CURSO =
  "Your payment is still being processed — bank debits can take a few days to clear. You'll get access as soon as it settles. Please don't start a second subscription.";
const MENSAJE_YA_SUSCRITO =
  "This account already has an active subscription. Use “Manage plan” to change seats or billing.";

export async function POST(req: Request): Promise<NextResponse> {
  if (!billingFullyConfigured) {
    return NextResponse.json({ error: "Billing isn't configured yet." }, { status: 501 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  // Optional body: period (monthly|yearly), seats, locale. Empty body is fine.
  let period: BillingPeriod = "monthly";
  // EL PLAN (2026-09-29, lib/billing/planes.ts). Por defecto Pro, que es lo que
  // venden el panel y /pricing. La modalidad con comisión está CERRADA a
  // clientes nuevos: pedirla es un 400, no un checkout (quien ya la tiene no
  // pasa por aquí — la guardia de abajo lo manda a «Gestionar plan»). Un plan
  // que no existe también es un 400: nunca se cobra un importe que el
  // comprador no eligió.
  let plan: PlanDePago = PLAN_POR_DEFECTO;
  let planPedido: string | null = null;
  let seats = 1;
  let locale = "es";
  // Código de promoción PRE-APLICADO (enlace de los probadores, 2026-09-12).
  // Tecleado en la página de Stripe, un código puede rechazarse; puesto aquí,
  // el descuento ya viene en la sesión y el probador solo ve el total a 0 €.
  // `allow_promotion_codes` y `discounts` son excluyentes en Checkout.
  let codigo: string | null = null;
  // EL VALE DE UNTWICE FOR STARTUPS (lib/billing/startups.ts). Si viene, esta
  // petición es la activación del año gratis y nada de lo que pida el cuerpo
  // (plan, periodo, asientos, código) cuenta: Team anual con sus asientos
  // incluidos, sin descuentos.
  let valePedido: string | null = null;
  try {
    const body = (await req.json()) as {
      period?: string;
      plan?: string;
      seats?: number;
      locale?: string;
      codigo?: string;
      vale?: unknown;
    };
    if (body.vale !== undefined && body.vale !== null) valePedido = typeof body.vale === "string" ? body.vale : "";
    // Mismo alfabeto que account/page.tsx: un código con guion bajo pasaba la
    // página de cuenta y aquí se descartaba en silencio (sin 400).
    if (typeof body.codigo === "string" && /^[A-Za-z0-9_-]{2,40}$/.test(body.codigo)) codigo = body.codigo.toUpperCase();
    if (body.period === "yearly") period = "yearly";
    if (typeof body.plan === "string") planPedido = body.plan;
    // MISMA función que el campo del panel, no una copia del criterio. Y el tope
    // se aplica AQUÍ además de allí porque el cliente no es fuente de verdad:
    // este cuerpo lo puede mandar cualquiera con una sesión y un `curl`, y sin
    // tope un `seats: 1e9` crea una sesión de Checkout por un importe absurdo —
    // que si alguien completa, es un cobro REAL que hay que reembolsar a mano.
    if (body.seats != null) seats = normalizarAsientos(body.seats);
    if (typeof body.locale === "string" && body.locale.length <= 5) locale = body.locale;
  } catch {
    /* no body — use defaults */
  }

  // La rama del vale, comprobada ANTES de tocar nada (ni organización ni Stripe):
  // un vale falso, caducado o de otro correo no deja rastro.
  let vale: ContenidoDelVale | null = null;
  if (valePedido !== null) {
    const comprobado = await comprobarElVale(user, valePedido);
    if (comprobado instanceof NextResponse) return comprobado;
    vale = comprobado;
    plan = "equipo";
    period = "yearly";
    seats = STARTUPS.asientos;
    planPedido = null;
    codigo = null;
  }

  if (planPedido !== null) {
    if (!(PLANES_EN_VENTA as readonly string[]).includes(planPedido)) {
      const cerrado = (PLANES_DE_PAGO as readonly string[]).includes(planPedido);
      return NextResponse.json(
        cerrado
          ? { code: "plan_cerrado", error: "This plan is no longer offered to new customers. Choose Pro or Team." }
          : { code: "plan_desconocido", error: "Unknown plan. Choose Pro or Team." },
        { status: 400 },
      );
    }
    plan = planPedido as PlanDePago;
  }

  const price = priceIdForPlan(plan, period);
  if (!price) {
    return NextResponse.json({ error: `No Stripe price configured for ${plan} ${period}.` }, { status: 501 });
  }
  // Equipo: la cuota fija cubre ASIENTOS_INCLUIDOS_EQUIPO; comprar menos no la
  // abarata, así que la cantidad nunca baja de ahí (ni aquí ni en Stripe).
  const minimoDeAsientos = plan === "equipo" ? ASIENTOS_INCLUIDOS_EQUIPO : 1;
  seats = Math.max(seats, minimoDeAsientos);

  // GUARDIA ANTI-DOBLE-COBRO. No existía: nada impedía que quien ya paga abriera
  // una segunda suscripción real, y el panel EMPUJABA a hacerlo — sin la fila de
  // `org_members` que el webhook no creaba, la cuenta figuraba como "Sin plan
  // activo" y se le volvían a ofrecer los botones de compra.
  //
  // Falla CERRADA a propósito: si no se puede comprobar el estado, se rechaza. Un
  // cobro duplicado exige reembolso y quema la confianza; una compra bloqueada se
  // reintenta en diez segundos.
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: "Billing isn't configured yet." }, { status: 501 });
  }

  // LA ORGANIZACIÓN, ANTES DE LA GUARDIA. Y en este orden a propósito: la guardia
  // anti-doble-cobro pregunta «¿esta ORGANIZACIÓN ya paga?», así que con el id
  // equivocado no protege de nada. Se crea si no existe —el id tiene que quedar
  // fijado ANTES de mandar a nadie a Stripe, porque viaja en la metadata y es lo
  // que el webhook usará para casar el cobro— y así un carrito abandonado y
  // reintentado media hora después resuelve la MISMA organización, en vez de
  // acuñar una por intento.
  //
  // Falla CERRADA, igual que la guardia: sin organización no se abre checkout.
  let orgId: string;
  try {
    const org = await resolverOrgDelUsuario(admin, user.id, user.email ?? null);
    // EL AÑO GRATIS, SOLO EL PROPIETARIO. Con `billing` o `admin` (que sí
    // compran) bastaba con que otra organización te invitara para ponerle a ella
    // el año gratis de tu empresa. Quien aún no tenía organización la acaba de
    // crear y es su propietario.
    if (vale && org.role !== "owner") {
      return NextResponse.json(
        {
          code: "startups_solo_propietario",
          error: `Only the owner of your organization can activate the free year. ${MENSAJE_SOPORTE_STARTUPS}`,
        },
        { status: 403 },
      );
    }
    // Abrir un checkout mueve DINERO REAL de la empresa. Un `member` no compra.
    if (!puede(org.role, "comprar")) {
      return NextResponse.json({ error: NO_AUTORIZADO }, { status: 403 });
    }
    orgId = org.orgId;
  } catch (err) {
    console.error("[stripe/checkout] org resolve failed:", err);
    return NextResponse.json(
      { error: "Could not verify your current plan. Try again in a moment." },
      { status: 503 },
    );
  }

  // `incomplete` VA EN LA LISTA, y es el estado que faltaba. Es donde Stripe deja
  // una suscripción cuyo PRIMER cobro aún no ha liquidado. Con tarjeta dura
  // segundos, pero el checkout no fija `payment_method_types`, así que en euros
  // Stripe ofrece SEPA — y un adeudo SEPA tarda DÍAS en confirmarse.
  //
  // Durante esos días la suscripción existe, el dinero está en camino, y hasta
  // ahora esta guardia no la veía: el panel seguía mostrando "Sin plan activo"
  // (planForStatus manda `incomplete` a free) y el botón de comprar seguía vivo.
  // El comprador, que no ve nada de lo que pagó, vuelve a pulsar — y se abre una
  // SEGUNDA suscripción real. Cuando los dos adeudos liquidan, se le cobra dos
  // veces. No hace falta ninguna carrera ni concurrencia: es el camino normal de
  // la interfaz para cualquiera que pague por domiciliación.
  //
  // `unpaid` se deja FUERA a propósito: ahí Stripe ya agotó los reintentos y no
  // hay dinero en vuelo, así que bloquear una compra nueva dejaría al cliente sin
  // ninguna salida desde la web.
  const { data: activa, error: subErr } = await admin
    .from("subscriptions")
    .select("id, status")
    .eq("org_id", orgId)
    .in("status", [...ESTADOS_QUE_BLOQUEAN])
    .limit(1)
    .maybeSingle();
  if (subErr) {
    console.error("[stripe/checkout] subscription lookup failed:", subErr);
    return NextResponse.json(
      { error: "Could not verify your current plan. Try again in a moment." },
      { status: 503 },
    );
  }
  if (activa) {
    // El mensaje se separa por estado: mandar a "Manage plan" a quien tiene un
    // adeudo en vuelo no le sirve de nada — ahí no hay nada que gestionar
    // todavía. Lo que necesita es saber que su pago se está procesando y que NO
    // tiene que volver a comprar.
    const pendiente = (activa as { status?: string }).status === "incomplete";
    // `code` es lo que el panel traduce; `error` es el respaldo en inglés para
    // quien llame a la ruta a mano.
    return NextResponse.json(
      {
        code: pendiente ? "pago_en_curso" : "ya_suscrito",
        error: pendiente ? MENSAJE_PAGO_EN_CURSO : MENSAJE_YA_SUSCRITO,
      },
      { status: 409 },
    );
  }

  // Reuse the org's existing Stripe customer if we've recorded one (no duplicates).
  let customer: string | undefined;
  try {
    const { data } = await admin
      .from("organizations")
      .select("stripe_customer_id")
      .eq("id", orgId)
      .maybeSingle();
    customer = (data as { stripe_customer_id?: string | null } | null)?.stripe_customer_id ?? undefined;
  } catch {
    /* org row may not exist yet — Stripe creates the customer at checkout */
  }

  // GUARDIA CONTRA EL WEBHOOK MUERTO (2026-09-12). La guardia de arriba mira
  // NUESTRA tabla `subscriptions`, y esa tabla la escribe el webhook. Si el
  // webhook no llega —secreto rotado, endpoint caído, un 503 por una clave
  // ajena— el cliente ha pagado, Stripe lo sabe, y aquí figura «Sin plan
  // activo» con los botones de comprar delante. La cadena de cobro no se ha
  // ejercitado nunca en producción, así que este es exactamente el fallo que
  // más probable es el primer día con probadores.
  //
  // Así que se le pregunta también a Stripe, que es quien cobra: por el cliente
  // que tenemos apuntado (si lo tenemos) y por el correo del comprador (que es
  // lo único que sobrevive a un webhook muerto, porque `customer_email` viaja
  // en la sesión). Falla CERRADA como la otra: si Stripe no contesta, no se
  // abre checkout. Y avisa en crítico, porque «Stripe cobra y la tabla no lo
  // sabe» es la alerta más importante que puede dar esta ruta.
  try {
    const stripe = getStripe();
    const clientes = new Set<string>();
    if (customer) clientes.add(customer);
    if (user.email) {
      const porCorreo = await stripe.customers.list({ email: user.email, limit: 5 });
      for (const c of porCorreo.data) clientes.add(c.id);
    }
    // Solo cuentan las suscripciones de ESTE producto: la cuenta de Stripe se
    // comparte con otros productos de la casa, y una suscripción viva de otro
    // no es motivo para negarle a nadie la compra de este.
    // Todos los planes: una suscripción Pro viva bloquea comprar Equipo, y al revés.
    //
    // ⚠️ `metadata.org_id` A SECAS NO DICE DE QUIÉN ES (2026-11-19). Los dos
    // productos escriben esa MISMA clave, con uuids de esquemas distintos
    // (lib/stripe/atribucion.ts). Mientras bastó con «lleva org_id», cualquier
    // cliente del otro producto recibía aquí un 409 «escribe a soporte» y
    // disparaba una alerta crítica falsa: justo quien antes querría comprar no
    // podía pagar. Se atribuye por CATÁLOGO (precio o producto nuestro) y, como
    // segunda red contra el doble cobro, por un `org_id` que sea de verdad una
    // organización NUESTRA — eso cubre una suscripción nuestra sobre un precio
    // que este despliegue ya no conoce, y un uuid del otro producto no casa.
    //
    // EL CATÁLOGO ANTERIOR TAMBIÉN (30-11-2026): con las variables apuntando a
    // los productos nuevos, la suscripción viva de un precio o producto viejo
    // (lib/billing/precios-anteriores.ts) tiene que seguir bloqueando una
    // segunda compra. `preciosReconocidos` y `productosReconocidos` los suman.
    const nuestrosPrecios = new Set(
      [
        ...PLANES_DE_PAGO.flatMap((p) => [priceIdForPlan(p, "monthly"), priceIdForPlan(p, "yearly")]),
        ...preciosReconocidos(),
      ].filter(Boolean),
    );
    const nuestrosProductos = new Set(productosReconocidos());
    const orgEsNuestra = new Map<string, boolean>();
    const esNuestra = async (sub: Stripe.Subscription): Promise<boolean> => {
      const porCatalogo = sub.items.data.some((it) => {
        const producto = typeof it.price.product === "string" ? it.price.product : it.price.product?.id;
        return nuestrosPrecios.has(it.price.id) || (producto != null && nuestrosProductos.has(producto));
      });
      if (porCatalogo) return true;
      const ref = sub.metadata?.org_id;
      if (!ref) return false;
      if (ref === orgId) return true;
      const ya = orgEsNuestra.get(ref);
      if (ya !== undefined) return ya;
      // Lo que el otro producto guarde ahí puede no tener ni forma de uuid, y
      // `organizations.id` lo es: Postgres no contesta «no existe», FALLA
      // (22P02), y ese cliente se quedaría en un 503 cada vez que intentara
      // pagar. Sin forma de uuid no puede ser una organización nuestra.
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref)) {
        orgEsNuestra.set(ref, false);
        return false;
      }
      // Si la consulta FALLA se lanza: falla cerrada (503), como el resto de
      // esta guardia.
      const { data: org, error: orgErr } = await admin
        .from("organizations")
        .select("id")
        .eq("id", ref)
        .maybeSingle();
      if (orgErr) throw new Error(`organization lookup failed: ${orgErr.message}`);
      const es = Boolean(org);
      orgEsNuestra.set(ref, es);
      return es;
    };
    for (const id of clientes) {
      let subs: Stripe.ApiList<Stripe.Subscription>;
      try {
        subs = await stripe.subscriptions.list({ customer: id, status: "all", limit: 10 });
      } catch (err) {
        // Un `stripe_customer_id` apuntado en la organización que Stripe ya no
        // conoce (otra cuenta, otro modo, borrado) no puede dejar el checkout en
        // un 503 «temporal» para siempre: se salta ese id y se sigue por el correo.
        if ((err as { code?: string }).code === "resource_missing") continue;
        throw err;
      }
      let viva: Stripe.Subscription | undefined;
      for (const sub of subs.data) {
        if (ESTADOS_QUE_BLOQUEAN.has(sub.status) && (await esNuestra(sub))) {
          viva = sub;
          break;
        }
      }
      if (!viva) continue;
      // ¿Nuestra tabla ya la conoce (bajo otra organización, p. ej.)? Entonces no
      // es un webhook muerto: es «ya estás suscrito», sin alerta crítica.
      const { data: conocida } = await admin
        .from("subscriptions")
        .select("org_id")
        .eq("stripe_subscription_id", viva.id)
        .maybeSingle();
      const pendiente = viva.status === "incomplete";
      if (conocida) {
        return NextResponse.json(
          {
            code: pendiente ? "pago_en_curso" : "ya_suscrito",
            error: pendiente ? MENSAJE_PAGO_EN_CURSO : MENSAJE_YA_SUSCRITO,
          },
          { status: 409 },
        );
      }
      // `await`, no `void`: Vercel puede congelar la función en cuanto sale la
      // respuesta, y esta es la alerta más importante que puede dar esta ruta.
      // `alertar` nunca lanza y tiene sus propios cortes de tiempo.
      await alertar({
        nivel: "critico",
        asunto: "checkout: Stripe tiene una suscripción viva que nuestra tabla no conoce",
        detalle: { org_id: orgId, user_id: user.id, customer: id, subscription: viva.id, status: viva.status },
      });
      return NextResponse.json(
        {
          code: pendiente ? "pago_en_curso" : "suscripcion_en_stripe",
          error: pendiente
            ? MENSAJE_PAGO_EN_CURSO
            : "Stripe already has a subscription for this account, but it hasn't been activated here yet. Please don't buy again — write to support@bivelio.com and we'll activate it by hand.",
        },
        { status: 409 },
      );
    }
  } catch (err) {
    console.error("[stripe/checkout] stripe-side subscription lookup failed:", err);
    return NextResponse.json(
      { error: "Could not verify your current plan. Try again in a moment." },
      { status: 503 },
    );
  }

  // EL AÑO GRATIS SALE AQUÍ, antes de la oferta: con las guardias de siempre ya
  // pasadas (organización, rol, suscripción viva en la tabla y en Stripe), y
  // sin llegar nunca a `promocionDeLaOferta` ni a los códigos.
  if (vale) {
    return checkoutDelVale({
      vale,
      price,
      orgId,
      userId: user.id,
      email: user.email ?? "",
      customer,
      origin: new URL(req.url).origin,
      locale,
    });
  }

  // LA OFERTA BLACK FRIDAY (lib/billing/oferta.ts). Dentro de plazo y con
  // STRIPE_PROMO_BLACK_FRIDAY configurada, TODO checkout de Pro o Team —
  // mensual o anual, el único que se vende— lleva su código promocional, sin
  // que el comprador teclee nada. Fuera de plazo, o sin la variable, no se
  // añade y el checkout es exactamente el de antes.
  //
  // NO SE ACUMULA: Stripe aplica un solo `discounts` y, con él puesto, no
  // admite `allow_promotion_codes` (tampoco se puede teclear otro en su
  // página). Si el comprador trae su PROPIO código, gana el suyo solo si no le
  // deja peor: personal para su cuenta, o al menos el mismo porcentaje durante
  // al menos el mismo tiempo (`codigoPropioGanaALaOferta`; el de los probadores,
  // 100 % «para siempre», gana). Si no, la oferta. /pricing#oferta y el panel lo
  // dicen. Esta prioridad NO venía en el encargo: la fija esta ruta para no
  // romper lo pactado antes con probadores y socios.
  const promocionOferta = PLANES_EN_VENTA.includes(plan) ? promocionDeLaOferta(Date.now()) : null;

  // El código, resuelto ANTES de crear la sesión: uno inexistente o apagado es
  // un 400 con su propio `code`, no una sesión sin descuento que sorprenda al
  // probador con 4 € en la pantalla de pago. Con la oferta en plazo, un código
  // que no vale no es un 400: se aplica la oferta.
  let promotionCodeId: string | null = null;
  if (codigo) {
    try {
      const stripe = getStripe();
      // La cuenta de Stripe es compartida con otros productos de la casa: un
      // código de OTRO producto no puede descontar asientos de este. Solo vale
      // un código cuyo cupón esté acotado (`applies_to.products`) al producto
      // del precio que se va a comprar; y nunca uno restringido a otro cliente.
      const encontrados = await stripe.promotionCodes.list({ code: codigo, active: true, limit: 5 });
      const candidato = encontrados.data.find((pc) => {
        const dueno = typeof pc.customer === "string" ? pc.customer : pc.customer?.id ?? null;
        return dueno == null || dueno === customer;
      });
      if (candidato) {
        const cuponRef = candidato.promotion?.coupon ?? null;
        const cuponId = typeof cuponRef === "string" ? cuponRef : cuponRef?.id ?? null;
        const [cupon, precio] = await Promise.all([
          cuponId ? stripe.coupons.retrieve(cuponId) : Promise.resolve(null),
          stripe.prices.retrieve(price),
        ]);
        const producto = typeof precio.product === "string" ? precio.product : precio.product.id;
        const personal = candidato.customer != null;
        if (esLaPromocionDeLaOferta(candidato, cupon)) {
          // EL CÓDIGO DE LA OFERTA, A MANO (`?codigo=BLACKFRIDAY85`). En plazo es
          // la oferta misma. PASADO EL PLAZO NO VALE, aunque Stripe lo siga
          // dando por activo: su cupón cubre los productos nuevos y, sin esta
          // verja, el código legible que circula desde el lanzamiento seguiría
          // dando el −85 % durante 6 meses para siempre. (Tecleado en la página
          // de Stripe solo lo cierra Stripe: el `expires_at` del traspaso.)
          promotionCodeId = promocionOferta;
        } else if (cupon?.applies_to?.products?.includes(producto)) {
          if (!promocionOferta || codigoPropioGanaALaOferta(cupon, personal)) promotionCodeId = candidato.id;
        }
      }
    } catch (err) {
      console.error("[stripe/checkout] promotion code lookup failed:", err);
      return NextResponse.json(
        { error: "Could not verify the promotion code. Try again in a moment." },
        { status: 503 },
      );
    }
    if (!promotionCodeId && !promocionOferta) {
      return NextResponse.json(
        { code: "codigo_invalido", error: "That promotion code does not exist, is no longer active, or is not for this product." },
        { status: 400 },
      );
    }
  }
  if (!promotionCodeId) promotionCodeId = promocionOferta;
  // ¿Entra con la oferta? Solo si lo que se aplica es SU código: un código
  // propio que gana no deja la marca `oferta` en la suscripción.
  const conLaOferta = promocionOferta != null && promotionCodeId === promocionOferta;

  const origin = new URL(req.url).origin;
  try {
    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      // `maximum` explicito: por defecto Stripe lo deja en 99, asi que un cliente
      // con 150 maquinas veia el selector del panel aceptar 150 y la pantalla de
      // Stripe recortarlo a 99 sin decir nada. Los dos topes son ahora el mismo.
      line_items: [
        { price, quantity: seats, adjustable_quantity: { enabled: true, minimum: minimoDeAsientos, maximum: MAX_ASIENTOS } },
      ],
      ...(customer ? { customer } : { customer_email: user.email ?? undefined }),
      // LA FACTURA TIENE QUE SERVIRLE A SU CONTABLE, o no es una venta B2B: es un
      // cargo que el cliente no puede justificar. Sin estas dos líneas, la factura
      // que emite Stripe sale sin dirección fiscal y sin NIF-IVA del comprador, y
      // eso en España —y en media Europa— es una factura que no se puede deducir.
      // El coste es un campo más en la pantalla de pago; el beneficio es que el
      // primer cliente no tenga que escribirnos para pedir una factura correcta.
      billing_address_collection: "required",
      // Opcional para el comprador: un autónomo o una empresa sin NIF intracomunitario
      // puede seguir comprando. Quien lo ponga, lo verá impreso en su factura — y es
      // además el dato que hará falta el día que se encienda el cálculo de impuestos,
      // porque es lo que activa la inversión del sujeto pasivo en una venta B2B.
      tax_id_collection: { enabled: true },
      // ⚠️ IMPRESCINDIBLE CUANDO SE REUTILIZA UN `customer`. Sin esto Stripe pide los
      // datos, los enseña en la pantalla… y NO los guarda en el cliente existente:
      // se quedan solo en esa sesión. La segunda factura volvería a salir sin
      // dirección, y nadie entendería por qué. Con `customer_email` (cliente nuevo)
      // Stripe lo guarda solo, pero pasarlo siempre no molesta y evita que el día
      // que alguien reordene este objeto reaparezca el fallo.
      customer_update: customer ? { address: "auto", name: "auto" } : undefined,
      client_reference_id: user.id,
      // DOS IDS DISTINTOS, y hasta ahora eran el mismo. `org_id` es a quién se le
      // cobra; `user_id` es QUIÉN compra, y es el que va a la fila de pertenencia y
      // a `owner_user_id`. Escribir el org id donde va el user id revienta la clave
      // ajena contra `auth.users`, el webhook devuelve 503, Stripe reintenta 72 h y
      // se rinde: el cliente se queda pagando sin licencia, para siempre.
      //
      // `user_id` es el que el webhook prefiere (`webhook:281`) y `client_reference_id`
      // su respaldo, que cubre las sesiones creadas con el código viejo y todavía en
      // vuelo — un adeudo SEPA tarda días en liquidar.
      // `oferta` solo cuando se aplica: deja en la suscripción, para soporte y
      // para el informe, quién entró con la oferta Black Friday.
      metadata: {
        org_id: orgId,
        user_id: user.id,
        email: user.email ?? "",
        plan,
        ...(conLaOferta ? { oferta: OFERTA_BLACK_FRIDAY.id } : {}),
      },
      subscription_data: {
        metadata: { org_id: orgId, user_id: user.id, plan, ...(conLaOferta ? { oferta: OFERTA_BLACK_FRIDAY.id } : {}) },
      },
      ...(promotionCodeId ? { discounts: [{ promotion_code: promotionCodeId }] } : { allow_promotion_codes: true }),
      // SIN TARJETA CUANDO NO HACE FALTA. Con un código del 100 % (los
      // probadores, 2026-09-12) el total es 0 y Stripe, por defecto, sigue
      // pidiendo una tarjeta para una suscripción. `if_required` no la pide
      // cuando el total de la sesión es 0. Por eso el cupón de los probadores
      // es «para siempre»: con uno de un solo mes la suscripción quedaría sin
      // tarjeta y la factura del segundo mes fallaría.
      payment_method_collection: "if_required",
      success_url: `${origin}/${locale}/dashboard/account?checkout=success`,
      cancel_url: `${origin}/${locale}/dashboard/account?checkout=cancelled`,
    });
    if (!session.url) throw new Error("no session url returned");
    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error("[stripe/checkout] create session failed:", err);
    // Un cliente ha pulsado «comprar» y no ha podido pagar. Es la venta que se
    // pierde en silencio: hasta hoy, solo el log lo sabía.
    await alertar({
      nivel: "critico",
      asunto: "No se pudo crear la sesión de Checkout: un cliente no ha podido comprar",
      // `oferta`: si Stripe rechaza el código de la oferta (archivado, caducado,
      // otra cuenta), aquí se ve. El checkout falla CERRADO: no se cobra el
      // precio normal a quien la web le anunciaba el de la oferta.
      detalle: { orgId, seats, period, oferta: conLaOferta, motivo: err instanceof Error ? err.message : String(err) },
    });
    return NextResponse.json({ error: "Could not start checkout." }, { status: 502 });
  }
}

// ── UnTwice for Startups: la rama del vale ──────────────────────────────────

const MENSAJE_SOPORTE_STARTUPS = "Write to support@bivelio.com and we'll activate your free year with you.";

/**
 * Las alertas de configuración, UNA VEZ POR INSTANCIA. Las dispara una petición
 * de quien sea, y van por correo (nivel crítico): sin este tope, cualquier
 * cuenta con sesión mandaba un correo por petición mientras faltara algo. La
 * primera basta para saber que hay que arreglarlo.
 */
const avisadoPorInstancia = new Set<string>();
async function alertarUnaVez(motivo: "falta_secreto" | "falta_portal", detalle: Record<string, unknown>): Promise<void> {
  if (avisadoPorInstancia.has(motivo)) return;
  avisadoPorInstancia.add(motivo);
  await alertar({
    nivel: "critico",
    asunto: "UnTwice for Startups encendido sin configurar: una empresa no ha podido activar su año gratis",
    detalle: { motivo, ...detalle },
  });
}

const NO_CONFIGURADO = () =>
  NextResponse.json(
    { code: "startups_no_configurado", error: `Activation isn't available right now. ${MENSAJE_SOPORTE_STARTUPS}` },
    { status: 501 },
  );

/**
 * Las comprobaciones del vale que no necesitan ni organización ni Stripe, en
 * este orden: el interruptor (apagado = 404, como si la rama no existiera), el
 * correo verificado, el secreto (sin él no se puede verificar nada), el vale
 * (firma, caducidad y correo de la sesión), su anulación, el correo desechable
 * y, por último, el portal «startups». Devuelve el contenido del vale o la
 * respuesta de rechazo.
 *
 * La alerta por la configuración que falta sale DESPUÉS de lo que puede
 * comprobar cualquiera: un vale basura o una cuenta sin verificar no mandan
 * correos. Sin secreto no hay vale que verificar, así que esa alerta sale una
 * vez por instancia; sin portal, solo con un vale bueno, y también una vez.
 */
async function comprobarElVale(
  user: { id: string; email?: string | null; email_confirmed_at?: string | null },
  valePedido: string,
): Promise<ContenidoDelVale | NextResponse> {
  if (!startupsEncendido()) {
    return NextResponse.json({ code: "no_encontrado", error: "Not found." }, { status: 404 });
  }
  // Un correo sin verificar no prueba que el buzón sea suyo, y el vale va atado
  // al buzón. La misma regla que el alta de Measure.
  if (!user.email_confirmed_at) {
    return NextResponse.json({ code: "correo_sin_verificar", error: "Confirm your email address first." }, { status: 403 });
  }
  const secreto = secretoDeStartups();
  if (!secreto) {
    await alertarUnaVez("falta_secreto", {});
    return NO_CONFIGURADO();
  }
  const r = verificarVale(valePedido, user.email, { secreto, ahora: Date.now() });
  if (!r.ok) {
    const code = r.motivo === "caducado" ? "vale_caducado" : r.motivo === "otro_correo" ? "vale_otro_correo" : "vale_invalido";
    const error =
      r.motivo === "caducado"
        ? "This activation link has expired."
        : r.motivo === "otro_correo"
          ? "This activation link is for a different email address."
          : "This activation link isn't valid.";
    return NextResponse.json({ code, error }, { status: 400 });
  }
  // Anulado a mano (BVSALA_STARTUPS_VALES_ANULADOS): por su `vale_id` o por quien lo emitió.
  // O desde la consola: un vale de la consola (`consola_…`) solo vale si es el
  // VIGENTE de una invitación no revocada (bvsala.startups_invitaciones). Un
  // vale de los enlaces a mano no toca la base. Si la base no contesta, no se
  // activa (fallo cerrado; el panel lo enseña como «no disponible»).
  let anuladoEnLaConsola: boolean;
  try {
    anuladoEnLaConsola = await valeAnuladoEnLaConsola(r.vale.i);
  } catch {
    console.error("[stripe/checkout] no se pudo leer la anulación del vale en la consola", { vale_id: r.vale.i });
    return NextResponse.json(
      { code: "startups_no_configurado", error: `Activation isn't available right now. ${MENSAJE_SOPORTE_STARTUPS}` },
      { status: 503 },
    );
  }
  if (valeAnulado(r.vale) || anuladoEnLaConsola) {
    return NextResponse.json(
      { code: "vale_anulado", error: `This activation link has been withdrawn. ${MENSAJE_SOPORTE_STARTUPS}` },
      { status: 400 },
    );
  }
  if (esCorreoDesechable(user.email)) {
    return NextResponse.json({ code: "correo_desechable", error: "Temporary email addresses can't activate this offer." }, { status: 403 });
  }
  // SIN EL PORTAL «STARTUPS» NO SE ACTIVA NADA: es lo único que impide cambiar
  // asientos o precio durante el año gratis, y la ruta del portal no abre el de
  // por defecto a una suscripción del programa. Mejor no activar que prometer
  // un año que el portal no respeta.
  if (!configuracionDelPortalStartups()) {
    await alertarUnaVez("falta_portal", { vale_id: r.vale.i, socio: r.vale.p, dominio: r.vale.d });
    return NO_CONFIGURADO();
  }
  return r.vale;
}

/**
 * La sesión del año gratis, con las guardas propias del programa:
 *
 *  1. UN SOLO USO. Ninguna suscripción de Stripe, en ningún estado, con este
 *     `vale_id`, con este dominio o con esta organización dentro del programa.
 *     Hoy una cancelada no bloquea el checkout normal; aquí sí. Stripe Search
 *     tarda hasta un minuto en ver lo nuevo: la guarda de suscripción viva de
 *     arriba cubre ese hueco.
 *  2. NINGUNA TARJETA GUARDADA en el cliente de la organización. Stripe cobra al
 *     final de la prueba si el cliente tiene `invoice_settings.default_payment_method`
 *     o `default_source`, y la sesión reutiliza ese cliente: sin esta guarda, a
 *     un cliente antiguo con tarjeta se le cobraría el año entero el día 365.
 *     Tampoco con un método de pago adjunto que no sea el predeterminado (la
 *     tarjeta de una suscripción anterior): Checkout, con `customer`, rellena
 *     «la tarjeta guardada más reciente», y no está probado que una prueba de
 *     0 € no la deje como la de la suscripción nueva. No hay autoservicio: se le
 *     manda a soporte.
 *  3. UNA SESIÓN ABIERTA POR DOMINIO, con la clave de idempotencia
 *     (`claveDeIdempotencia`): lo que las dos de arriba no ven, porque una sesión
 *     abierta todavía no es una suscripción.
 *
 * Fallan CERRADAS: si Stripe no contesta, no se abre la sesión.
 */
async function checkoutDelVale(a: {
  vale: ContenidoDelVale;
  price: string;
  orgId: string;
  userId: string;
  email: string;
  customer: string | undefined;
  origin: string;
  locale: string;
}): Promise<NextResponse> {
  const stripe = getStripe();
  const rastro = { orgId: a.orgId, vale_id: a.vale.i, socio: a.vale.p, dominio: a.vale.d };

  try {
    for (const query of busquedasDeUnSoloUso(a.vale, a.orgId)) {
      const encontradas = await stripe.subscriptions.search({ query, limit: 1 });
      if (encontradas.data.length > 0) {
        await alertar({
          nivel: "aviso",
          asunto: "UnTwice for Startups: vale ya usado, dominio u organización repetidos, no se activa",
          detalle: { ...rastro, suscripcion: encontradas.data[0]!.id },
        });
        return NextResponse.json(
          {
            code: "vale_usado",
            error: "This activation link has already been used, or your company already has its free year.",
          },
          { status: 409 },
        );
      }
    }
  } catch (err) {
    console.error("[stripe/checkout] startups single-use search failed:", err);
    return NextResponse.json({ error: "Could not verify your activation link. Try again in a moment." }, { status: 503 });
  }

  if (a.customer) {
    const conTarjeta = () =>
      NextResponse.json(
        {
          code: "startups_tarjeta_guardada",
          error: `Your organization already has a saved payment method, so the free year can't be activated here. ${MENSAJE_SOPORTE_STARTUPS}`,
        },
        { status: 409 },
      );
    try {
      const cliente = await stripe.customers.retrieve(a.customer);
      let guardada = tieneMetodoDePagoGuardado(cliente);
      if (!guardada && !(cliente as Stripe.DeletedCustomer).deleted) {
        const metodos = await stripe.customers.listPaymentMethods(a.customer, { limit: 1 });
        guardada = metodos.data.length > 0;
      }
      if (guardada) {
        await alertar({
          nivel: "aviso",
          asunto: "UnTwice for Startups: el cliente tiene una tarjeta guardada, se manda a soporte",
          detalle: { ...rastro, customer: a.customer },
        });
        return conTarjeta();
      }
    } catch (err) {
      // Un cliente que Stripe ya no conoce no tiene tarjeta que cobrar: se
      // sigue, como la guarda de suscripción viva (y si la sesión no se puede
      // crear con él, el 502 y la alerta de abajo lo dicen).
      if ((err as { code?: string }).code !== "resource_missing") {
        console.error("[stripe/checkout] startups customer lookup failed:", err);
        return NextResponse.json({ error: "Could not verify your account. Try again in a moment." }, { status: 503 });
      }
    }
  }

  // El idioma, uno de la app: el cuerpo admite cualquier texto de hasta 5
  // caracteres, y aquí va en las URL de vuelta (y, con ellas, en los parámetros
  // que la clave de idempotencia compara).
  const idioma = (locales as readonly string[]).includes(a.locale) ? a.locale : "en";
  try {
    const params = parametrosDeLaSesion({
      vale: a.vale,
      price: a.price,
      orgId: a.orgId,
      userId: a.userId,
      email: a.email,
      customer: a.customer,
      trialEnd: finDelAnoGratis(Date.now()),
      // `programa=startups`: la vuelta dice «activando tu año gratis», no «confirmando tu pago».
      successUrl: `${a.origin}/${idioma}/dashboard/account?checkout=success&programa=${STARTUPS.programa}`,
      // Sin el vale (no se guarda en Stripe): la página de Cuenta dice que el año
      // aún no está activo y que se vuelva a abrir el enlace del correo.
      cancelUrl: `${a.origin}/${idioma}/dashboard/account?checkout=cancelled&programa=${STARTUPS.programa}`,
    });
    const session = await stripe.checkout.sessions.create(params, {
      idempotencyKey: claveDeIdempotencia(a.vale.d),
    });
    if (!session.url) throw new Error("no session url returned");
    return NextResponse.json({ url: session.url });
  } catch (err) {
    // Ya hay una sesión abierta para este dominio con otros parámetros (otra
    // organización, otro día, otro idioma u otro vale de la misma empresa), o
    // una petición igual que aún no ha terminado. No es una avería: un aviso
    // (registro, sin correo) y un 409 que lo explica.
    if (choqueDeIdempotencia(err)) {
      await alertar({
        nivel: "aviso",
        asunto: "UnTwice for Startups: ya hay una activación en curso para este dominio, no se abre otra sesión",
        detalle: rastro,
      });
      return NextResponse.json(
        {
          code: "activacion_en_curso",
          error:
            "An activation for your company was started less than 24 hours ago. Finish it on the Stripe page you opened, or try again in 24 hours. If you need help, write to support@bivelio.com.",
        },
        { status: 409 },
      );
    }
    console.error("[stripe/checkout] create startups session failed:", err);
    await alertar({
      nivel: "critico",
      asunto: "No se pudo crear la sesión de Checkout del año gratis: una empresa no ha podido activarlo",
      detalle: { ...rastro, motivo: err instanceof Error ? err.message : String(err) },
    });
    return NextResponse.json({ error: "Could not start checkout." }, { status: 502 });
  }
}
