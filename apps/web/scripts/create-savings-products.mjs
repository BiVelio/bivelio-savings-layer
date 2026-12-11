/**
 * SCRIPT HISTÓRICO: crea en Stripe los dos productos del plan ANTERIOR por
 * asiento (el de 4 €), con la misma jerga que BiVelio Shield: dos productos
 * separados, precio por asiento en EUR. No hace falta volver a ejecutarlo.
 *
 *   UnTwice Pro - Monthly seat (earlier plan)   4,00 €/asiento/mes
 *   UnTwice Pro - Annual seat (earlier plan)   39,00 €/asiento/año
 *
 * Los nombres siguen la marca del catálogo vivo. En Stripe, el producto mensual
 * de este plan se llama «UnTwice Pro - Monthly seat (earlier plan)» desde el
 * 11-12-2026; el anual se archivó el 29-11-2026 y no se renombró. Lo que se vende
 * hoy son los productos «UnTwice Pro» y «UnTwice Team», creados el 29-11-2026
 * fuera de estos scripts (`provision-planes.mjs` crea Prices, no productos). Si
 * se volviera a ejecutar, crearía dos productos NUEVOS con los nombres de arriba.
 * Los precios son los de entonces y NO se tocan.
 *
 * Cero dependencias: usa `fetch` contra la API de Stripe. Tu clave secreta se lee
 * del entorno y NUNCA se escribe ni se versiona.
 *
 * USO (en TU terminal, no en el chat):
 *   cd /Users/fisagol/bivelio-savings-layer
 *   STRIPE_SECRET_KEY=sk_live_xxx node apps/web/scripts/create-savings-products.mjs
 *
 * Solo crea catálogo (productos + precios). NO crea webhooks, NO cobra a nadie,
 * NO toca clientes. Al terminar imprime los dos price_id para configurar el
 * entorno. Es seguro re-ejecutarlo: Stripe permite productos con el mismo nombre,
 * pero para no duplicar, si ya los creaste, no lo vuelvas a correr.
 */

const key = process.env.STRIPE_SECRET_KEY;
if (!key) {
  console.error("Falta STRIPE_SECRET_KEY en el entorno. Ejemplo:");
  console.error("  STRIPE_SECRET_KEY=sk_live_xxx node apps/web/scripts/create-savings-products.mjs");
  process.exit(1);
}
const modo = key.startsWith("sk_live_") ? "PRODUCCION (live)" : key.startsWith("sk_test_") ? "PRUEBA (test)" : "DESCONOCIDO";
console.log(`Clave detectada: modo ${modo}\n`);

/** POST form-encoded a la API de Stripe. */
async function stripe(path, params) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) body.append(k, String(v));
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const j = await r.json();
  if (!r.ok) {
    throw new Error(`Stripe ${path} -> ${r.status}: ${j.error?.message ?? JSON.stringify(j)}`);
  }
  return j;
}

async function crearProductoConPrecio(nombre, unitAmount, interval, nickname) {
  const product = await stripe("products", {
    name: nombre,
    "metadata[app]": "bivelio-savings",
  });
  console.log(`✓ Producto: ${nombre}  (${product.id})`);
  const price = await stripe("prices", {
    product: product.id,
    currency: "eur",
    unit_amount: String(unitAmount), // en céntimos
    "recurring[interval]": interval, // 'month' | 'year'
    "recurring[usage_type]": "licensed", // por asiento (cantidad), no medido
    nickname,
    "metadata[app]": "bivelio-savings",
  });
  console.log(`  precio: ${(unitAmount / 100).toFixed(2)} €/asiento/${interval === "month" ? "mes" : "año"}  ->  ${price.id}`);
  return price.id;
}

try {
  console.log("Creando el catálogo anterior de UnTwice (plan por asiento)...\n");
  const monthly = await crearProductoConPrecio("UnTwice Pro - Monthly seat (earlier plan)", 400, "month", "UnTwice monthly (per seat, earlier plan)");
  const annual = await crearProductoConPrecio("UnTwice Pro - Annual seat (earlier plan)", 3900, "year", "UnTwice annual (per seat, earlier plan)");

  console.log("\n────────────────────────────────────────────────");
  console.log("LISTO. Pega estos dos valores cuando configuremos el entorno:\n");
  console.log(`  STRIPE_PRICE_MONTHLY=${monthly}`);
  console.log(`  STRIPE_PRICE_ANNUAL=${annual}`);
  console.log("────────────────────────────────────────────────");
} catch (err) {
  console.error("\n✗ Error:", err.message);
  process.exit(1);
}
