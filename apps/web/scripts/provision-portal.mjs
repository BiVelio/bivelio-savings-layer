// Configuración del PORTAL DE FACTURACIÓN de Stripe, desde código.
//
// POR QUÉ NO EL INTERRUPTOR DEL PANEL. `subscription_update` viene DESACTIVADO
// por defecto, así que un cliente que crece no podía cambiar sus asientos: el
// checkout le devuelve 409 diciéndole que use «Gestionar plan», y esa puerta
// estaba cerrada. Se puede abrir con un clic en el panel de Stripe, pero este
// repositorio ya tiene la cicatriz de hacerlo así: en agosto los correos de Auth
// se rompieron porque alguien arregló la configuración VIVA y no el repositorio,
// y el fallo habría vuelto al siguiente repegado. Config viva y repo van juntos.
//
// A DIFERENCIA de `provision-stripe.mjs`, este script SÍ es idempotente: busca su
// propia configuración por metadata y la ACTUALIZA en vez de crear otra.
//
// QUÉ PRECIOS OFRECE: los de los planes EN VENTA, Pro y Team (los cuatro de
// `scripts/provision-planes.mjs`, mensual y anual). El plan con comisión
// (STRIPE_PRICE_ID_MONTHLY/YEARLY) está cerrado a clientes nuevos y se deja
// FUERA a propósito: el portal deja saltar a cualquier precio listado, y no debe
// ofrecerle a nadie el plan que /pricing da por cerrado. Quien todavía lo tiene
// conserva su suscripción, su tarjeta, sus facturas y la cancelación; cambiar de
// asientos desde el portal depende de que su precio esté en la lista, así que
// conviene comprobarlo con un cliente de prueba de ese plan después de ejecutar.
//
// EL CATÁLOGO ANTERIOR (30-11-2026). Las cuatro variables pasan a los productos
// NUEVOS de Savings, pero el cliente Pro de 15 € sigue en el precio viejo. En el
// portal solo se puede actualizar una suscripción cuyo producto está en la lista,
// así que se AÑADEN los precios Pro anteriores (PRECIOS_PRO_ANTERIORES, los
// mismos que lib/billing/precios-anteriores.ts: lo vigila su prueba) mientras
// sigan ACTIVOS en Stripe. Archivados, se saltan con un aviso. Por eso hay que
// ejecutar esto ANTES de archivar los productos viejos. Los Team viejos (por
// asiento a 0 €) y la modalidad de 4 € NO se añaden: el portal deja saltar a
// cualquier precio listado, y nadie debe poder pasarse a ellos.
//
// DOS CONFIGURACIONES (oferta Black Friday, lib/billing/oferta.ts). El cupón de
// la oferta cuenta TIEMPO (6 meses desde el alta), no facturas, y el portal
// factura en el acto: un mensual con la oferta que pasara a anual dentro de sus
// 6 meses se llevaría el −85 % sobre un año entero. Así que, además de la de
// siempre (`bvsala_portal: v1`), se crea otra igual SIN cambio de precio
// (`bvsala_portal: v1-oferta`, solo asientos). La ruta del portal la usa con
// las suscripciones que entraron con la oferta mientras dura lo rebajado
// (`portalSinCambioDePrecio`), si STRIPE_PORTAL_CONFIGURATION_ID_OFERTA está puesta.
//
// TRES, CON UNTWICE FOR STARTUPS (lib/billing/startups.ts). El año gratis es
// una prueba de 12 meses de Team con sus asientos incluidos, y durante ese año
// la empresa no cambia ni asientos ni precio por su cuenta: la tercera
// configuración (`bvsala_portal: v1-startups`) deja la tarjeta, las facturas,
// los datos del cliente y cancelar al final del periodo, y NO lleva
// `subscription_update`. La ruta del portal la abre para las suscripciones en
// prueba con `programa=startups` si STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS está
// puesta; sin ella, no abre la de por defecto: manda a soporte.
//
// Uso (desde apps/web). LO EJECUTA EL DUEÑO, a mano — nunca un agente:
//   STRIPE_SECRET_KEY=sk_live_xxx \
//   STRIPE_PRICE_ID_PRO_MONTHLY=price_… STRIPE_PRICE_ID_PRO_YEARLY=price_… \
//   STRIPE_PRICE_ID_TEAM_MONTHLY=price_… STRIPE_PRICE_ID_TEAM_YEARLY=price_… \
//   node scripts/provision-portal.mjs
//   # opcional: BVSALA_PORTAL_RETURN_URL=https://app.untwice.com/es/dashboard/account
// Las cuatro variables son las mismas que lee la web (lib/stripe/env.ts).
// lib/billing/provision-portal.test.ts ejecuta el script contra un Stripe falso.

import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY;
if (!key) {
  console.error("Falta STRIPE_SECRET_KEY:  STRIPE_SECRET_KEY=sk_live_... node scripts/provision-portal.mjs");
  process.exit(1);
}
const live = key.startsWith("sk_live_");
const stripe = new Stripe(key);

/** Los precios EN VENTA (Pro y Team, mensual y anual). Nunca los del plan cerrado. */
const VARIABLES_EN_VENTA = [
  "STRIPE_PRICE_ID_PRO_MONTHLY",
  "STRIPE_PRICE_ID_PRO_YEARLY",
  "STRIPE_PRICE_ID_TEAM_MONTHLY",
  "STRIPE_PRICE_ID_TEAM_YEARLY",
];
const faltan = VARIABLES_EN_VENTA.filter((v) => !process.env[v]);
if (faltan.length > 0) {
  console.error(`Faltan ${faltan.join(", ")} (los mismos que usa la web; los imprime scripts/provision-planes.mjs).`);
  process.exit(1);
}
const PRECIOS_EN_VENTA = VARIABLES_EN_VENTA.map((v) => process.env[v]);

/**
 * Los precios Pro del catálogo ANTERIOR de Savings, con suscripciones vivas
 * (lib/billing/precios-anteriores.ts, plan «pro»). No son secretos: son ids del
 * catálogo. El script es .mjs y se ejecuta con `node` a secas, así que no puede
 * importar el módulo .ts: la lista se repite aquí y
 * lib/billing/precios-anteriores.test.ts comprueba que es la misma.
 */
const PRECIOS_PRO_ANTERIORES = ["price_1UcOYr5lUVVCfG5dCXDOXGKS", "price_1UcOYt5lUVVCfG5dgUbUUMeA"];

/** Marca para reconocer NUESTRA configuración y no pisar otra de la cuenta. */
const MARCA = { bvsala_portal: "v1" };
/** La de las suscripciones con la oferta mientras dura lo rebajado: solo asientos. */
const MARCA_OFERTA = { bvsala_portal: "v1-oferta" };
/** La del año gratis de UnTwice for Startups: sin cambios de suscripción. */
const MARCA_STARTUPS = { bvsala_portal: "v1-startups" };

/** Tope de asientos: el MISMO que el panel y el checkout (lib/billing/asientos.ts). */
const MAX_ASIENTOS = 500;

async function main() {
  console.log(`\nModo: ${live ? "REAL" : "TEST"}\n`);

  // El portal admite HASTA 10 productos, y el cliente puede saltar a cualquiera
  // de los precios listados (Pro <-> Team, mensual <-> anual). Se agrupan por
  // producto, que es como lo pide Stripe: provision-planes.mjs los crea todos
  // en el mismo, pero si alguno cuelga de otro, sale como otra entrada.
  const enVenta = await Promise.all(PRECIOS_EN_VENTA.map((id) => stripe.prices.retrieve(id)));
  const idDeProducto = (p) => (typeof p.product === "string" ? p.product : p.product.id);

  // Los Pro anteriores, solo si siguen activos (y sin repetir uno que ya esté en
  // las variables). Uno que no exista en ESTE modo (test) se salta igual.
  const anteriores = [];
  for (const id of PRECIOS_PRO_ANTERIORES) {
    if (PRECIOS_EN_VENTA.includes(id)) continue;
    let precio;
    try {
      precio = await stripe.prices.retrieve(id);
    } catch {
      console.log(`  ⚠ ${id} (Pro anterior) no existe en este modo: se salta.`);
      continue;
    }
    if (precio.active === false) {
      console.log(
        `  ⚠ ${id} (Pro anterior) está ARCHIVADO: se salta. Su cliente ya no podrá cambiar asientos en el portal;\n` +
          "    la salida limpia es pasarlo en Stripe al precio Pro nuevo (mismo importe).",
      );
      continue;
    }
    anteriores.push(precio);
  }
  const precios = [...enVenta, ...anteriores];

  /** producto -> precios suyos que el portal debe ofrecer. */
  const porProducto = new Map();
  for (const precio of precios) {
    const prod = idDeProducto(precio);
    porProducto.set(prod, [...(porProducto.get(prod) ?? []), precio.id]);
  }
  const productos = [...porProducto.entries()].map(([product, prices]) => ({
    product,
    prices,
    // El mismo tope que el resto del producto, para que el panel y Stripe no
    // digan cosas distintas. El MÍNIMO es por producto y Pro y Team lo comparten,
    // así que no puede ser el de Team (10): si un cliente Team baja de 10, Stripe
    // le sigue cobrando la cuota de 10 y el webhook firma 10 (A2-20, subFacts).
    adjustable_quantity: { enabled: true, minimum: 1, maximum: MAX_ASIENTOS },
  }));

  // Desde el 30-11-2026 Pro y Team tienen un producto cada uno (decisión del
  // dueño), así que varios productos en venta ya no son un aviso: se listan.
  const productosEnVenta = new Set(enVenta.map(idDeProducto));
  console.log(`✓ ${productosEnVenta.size} producto(s) en venta:`);
  for (const [prod, ids] of porProducto) if (productosEnVenta.has(prod)) console.log(`    ${prod}  ->  ${ids.join(", ")}`);
  for (const p of anteriores) console.log(`✓ Pro anterior en el portal: ${p.id} (${idDeProducto(p)})`);

  const featuresCon = (actualizaciones) => ({
    // Lo mínimo imprescindible: sin esto, el aviso de impago del panel manda al
    // cliente a una pantalla donde no puede arreglar su tarjeta.
    payment_method_update: { enabled: true },
    invoice_history: { enabled: true },
    customer_update: { enabled: true, allowed_updates: ["email", "address", "name", "tax_id"] },

    // Sin actualizaciones (la de startups) se DESACTIVA explícitamente: al
    // actualizar una configuración existente, lo que no se manda se queda como
    // estaba, y una `subscription_update` encendida a mano volvería a dejar
    // cambiar asientos y precio durante el año gratis.
    subscription_update:
      actualizaciones.length === 0
        ? { enabled: false }
        : {
            enabled: true,
            // `quantity` = crecer y decrecer en asientos. `price` = mensual <-> anual
            // (y Pro <-> Team). La configuración de la oferta solo lleva `quantity`.
            default_allowed_updates: actualizaciones,
            products: productos,
            // Se factura EN EL MOMENTO de ampliar (decisión del dueño, 2026-08-12).
            proration_behavior: "always_invoice",
          },

    // ⚠️ `at_period_end`, y NO es una preferencia: es un requisito que impone
    // nuestro propio código. `handleSubDeleted` revoca TODAS las licencias vivas
    // en cuanto llega `customer.subscription.deleted`. Con cancelación inmediata,
    // un cliente que ha pagado el mes entero y cancela el día 5 se quedaría sin
    // servicio EN PRODUCCIÓN con 25 días pagados por delante. Con `at_period_end`
    // Stripe manda un `updated` con `cancel_at_period_end` (que no revoca nada) y
    // el `deleted` llega el último día, que es cuando toca revocar.
    subscription_cancel: {
      enabled: true,
      mode: "at_period_end",
      cancellation_reason: {
        enabled: true,
        options: ["too_expensive", "missing_features", "switched_service", "unused", "other"],
      },
    },
  });

  const business_profile = {
    // El mismo título que tienen ya los dos portales vivos desde el 11-12-2026 (UnTwice).
    headline: "UnTwice — gestiona tu plan",
    privacy_policy_url: "https://bivelio.com/privacy",
    terms_of_service_url: "https://bivelio.com/terms",
  };

  // Idempotencia: si ya existe LA NUESTRA, se actualiza. Una por marca.
  const existentes = await stripe.billingPortal.configurations.list({ limit: 100 });
  const aprovisionar = async (marca, features) => {
    const mia = existentes.data.find((c) => c.metadata?.bvsala_portal === marca.bvsala_portal);
    const conf = mia
      ? await stripe.billingPortal.configurations.update(mia.id, { features, business_profile })
      : await stripe.billingPortal.configurations.create({ features, business_profile, metadata: marca });
    console.log(`✓ Configuración ${marca.bvsala_portal} ${mia ? "ACTUALIZADA" : "CREADA"}: ${conf.id}`);
    return conf;
  };
  const normal = await aprovisionar(MARCA, featuresCon(["quantity", "price"]));
  const oferta = await aprovisionar(MARCA_OFERTA, featuresCon(["quantity"]));
  const startups = await aprovisionar(MARCA_STARTUPS, featuresCon([]));

  console.log("\n──────────────  pega esto en Vercel (Production)  ──────────────");
  console.log(`STRIPE_PORTAL_CONFIGURATION_ID=${normal.id}`);
  console.log(`STRIPE_PORTAL_CONFIGURATION_ID_OFERTA=${oferta.id}`);
  console.log(`STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS=${startups.id}`);
  console.log("────────────────────────────────────────────────────────────────\n");
  console.log("Comprobaciones que conviene hacer a mano en el portal después (con un cliente Pro y otro Team de prueba):");
  console.log("  · que se puede cambiar la CANTIDAD de asientos (también el cliente Pro anterior de 15 €)");
  console.log("  · que solo aparecen Pro y Team, nunca el plan con comisión");
  console.log("  · que con una suscripción de la oferta NO se puede pasar de mensual a anual");
  console.log("  · que con una suscripción del año gratis (startups) NO se pueden cambiar ni asientos ni precio");
  console.log("  · que cancelar dice «al final del periodo», NO «inmediatamente»");
  console.log("  · que aparecen las facturas y se puede cambiar la tarjeta\n");
}

main().catch((err) => {
  console.error("Falló el aprovisionamiento del portal:", err?.message || err);
  process.exit(1);
});
