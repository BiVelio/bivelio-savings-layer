import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * EL CHECKOUT ACUÑA LA ORGANIZACIÓN (fase 6). El punto de no retorno.
 *
 * A partir de aquí una compra crea una organización con uuid PROPIO, y el id que
 * viaja a Stripe en la metadata es el que el webhook usará para casar el cobro
 * durante toda la vida de esa suscripción. Dos cosas tienen que ser ciertas y las
 * dos fallan en silencio:
 *
 *  · `org_id` y `user_id` son DATOS DISTINTOS. Escribir el org id donde va el user
 *    id revienta la clave ajena contra `auth.users` en `ensureOrg`; el webhook
 *    devuelve 503, Stripe reintenta 72 h y se rinde. El cliente se queda pagando
 *    sin licencia, para siempre, y en el panel de Stripe todo está en verde.
 *
 *  · La organización se resuelve ANTES de la guardia anti-doble-cobro. La guardia
 *    pregunta «¿esta ORGANIZACIÓN ya paga?»: con el id equivocado no protege de
 *    nada, y lo que deja pasar es un SEGUNDO cobro real.
 */

const USUARIO = "11111111-1111-1111-1111-111111111111";
const ORG_REAL = "99999999-9999-4999-8999-999999999999";
const ORG_NUEVA = "abcdabcd-abcd-4bcd-8bcd-abcdabcdabcd";

interface Estado {
  pertenencias: { org_id: string; role: string; created_at: string; user_id: string }[];
  subs: { org_id: string; status: string; id: string; stripe_subscription_id?: string }[];
  orgs: { id: string; stripe_customer_id: string | null }[];
  insertados: { tabla: string; fila: Record<string, unknown> }[];
  /** Lo que STRIPE sabe, que no es lo mismo que lo que sabe nuestra tabla. */
  stripeClientes: { id: string; email: string }[];
  stripeSubs: {
    id: string;
    customer: string;
    status: string;
    metadata?: Record<string, string>;
    items?: { data: { price: { id: string; product?: string } }[] };
  }[];
  fallar?: string;
}
/** Alertas emitidas (mock de `alertar`). */
let alertas: { nivel: string; asunto: string }[] = [];
let e: Estado;
/** Lo que se le manda a Stripe. Es el contrato con el webhook. */
let sesion: Record<string, unknown> | null = null;

const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const consulta = (tabla: string) => {
  let uuidInvalido = false;
  let filas: unknown[] =
    tabla === "org_members" ? e.pertenencias
    : tabla === "subscriptions" ? e.subs
    : tabla === "organizations" ? e.orgs
    : [];
  const q: Record<string, unknown> = {
    select: () => q,
    order: () => q,
    limit: () => q,
    eq: (col: string, val: unknown) => {
      // Como Postgres: `organizations.id` es uuid, y compararlo con un texto
      // que no lo es no devuelve «ninguna fila», devuelve un ERROR (22P02).
      if (tabla === "organizations" && col === "id" && !ES_UUID.test(String(val))) uuidInvalido = true;
      filas = (filas as Record<string, unknown>[]).filter((f) => f[col] === val);
      return q;
    },
    in: (col: string, vals: unknown[]) => {
      filas = (filas as Record<string, unknown>[]).filter((f) => vals.includes(f[col]));
      return q;
    },
    maybeSingle: async () =>
      uuidInvalido
        ? { data: null, error: { message: "invalid input syntax for type uuid" } }
        : { data: (filas as unknown[])[0] ?? null, error: null },
    insert: (fila: Record<string, unknown>) => {
      if (e.fallar === tabla) {
        return Object.assign(Promise.resolve({ data: null, error: { message: "boom" } }), {
          select: () => ({ single: async () => ({ data: null, error: { message: "boom" } }) }),
        });
      }
      e.insertados.push({ tabla, fila });
      return Object.assign(Promise.resolve({ data: null, error: null }), {
        select: () => ({ single: async () => ({ data: { id: ORG_NUEVA, ...fila }, error: null }) }),
      });
    },
    then: (res: (v: { data: unknown; error: null }) => unknown) => res({ data: filas, error: null }),
  };
  return q;
};

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: consulta }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USUARIO, email: "yo@example.com" } } }) },
  }),
}));
vi.mock("@/lib/stripe/env", () => ({
  billingFullyConfigured: true,
  STRIPE_PRICE_ID_MONTHLY: "price_mensual",
  STRIPE_PRICE_ID_YEARLY: "price_anual",
  priceIdFor: () => "price_mensual",
  priceIdForPlan: (plan: string) => (plan === "pro" ? "price_pro" : plan === "equipo" ? "price_equipo" : "price_mensual"),
  preciosSinComision: () => ({ pro: [], equipo: [] }),
}));
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => ({
    checkout: {
      sessions: {
        create: async (args: Record<string, unknown>) => {
          if (e.fallar === "checkout") throw new Error("stripe caído al crear la sesión");
          sesion = args;
          return { url: "https://checkout.stripe.com/x" };
        },
      },
    },
    promotionCodes: {
      list: async ({ code, active }: { code: string; active?: boolean }) => {
        if (active === false) return { data: [] };
        if (code === "PROBADORES-SEPT") return { data: [{ id: "promo_probadores", code, active: true, customer: null, promotion: { type: "coupon", coupon: "cup_savings" } }] };
        if (code === "SHIELD-50") return { data: [{ id: "promo_shield", code, active: true, customer: null, promotion: { type: "coupon", coupon: "cup_shield" } }] };
        if (code === "SOLO-OTRO") return { data: [{ id: "promo_ajeno", code, active: true, customer: "cus_otra_persona", promotion: { type: "coupon", coupon: "cup_savings" } }] };
        return { data: [] };
      },
    },
    coupons: {
      retrieve: async (id: string) => ({
        id,
        percent_off: 100,
        duration: "forever",
        applies_to: { products: id === "cup_savings" ? ["prod_savings_mensual", "prod_savings_anual"] : ["prod_shield"] },
      }),
    },
    prices: { retrieve: async (id: string) => ({ id, product: "prod_savings_mensual" }) },
    customers: {
      list: async ({ email }: { email: string }) => {
        if (e.fallar === "stripe") throw new Error("stripe caído");
        return { data: e.stripeClientes.filter((c) => c.email === email) };
      },
    },
    subscriptions: {
      list: async ({ customer }: { customer: string }) => {
        if (e.fallar === "stripe") throw new Error("stripe caído");
        if (customer === "cus_fantasma") throw Object.assign(new Error("No such customer"), { code: "resource_missing" });
        // Como en Stripe: sin `items` declarados, la suscripción es de nuestro precio.
        return {
          data: e.stripeSubs
            .filter((s) => s.customer === customer)
            .map((s) => ({ metadata: {}, items: { data: [{ price: { id: "price_mensual" } }] }, ...s })),
        };
      },
    },
  }),
}));
vi.mock("@/lib/observabilidad/alerta", () => ({
  alertar: async (a: { nivel: string; asunto: string }) => {
    alertas.push(a);
  },
}));

beforeEach(() => {
  e = { pertenencias: [], subs: [], orgs: [], insertados: [], stripeClientes: [], stripeSubs: [] };
  sesion = null;
  alertas = [];
  vi.resetModules();
});

const peticion = (cuerpo: unknown = { seats: 3 }) =>
  new Request("https://savings.bivelio.com/api/stripe/checkout", {
    method: "POST",
    body: JSON.stringify(cuerpo),
    headers: { "content-type": "application/json" },
  });

describe("POST /api/stripe/checkout — la organización se acuña aquí", () => {
  it("⛔ org_id y user_id son distintos, y cada uno en su sitio", async () => {
    // El fallo que esto cierra no da error en el checkout: lo da el WEBHOOK, horas
    // después, como violación de clave ajena, y acaba con el cliente pagando sin
    // licencia porque Stripe se rinde a las 72 h.
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(res.status).toBe(200);

    const meta = sesion!.metadata as Record<string, string>;
    expect(meta.org_id).toBe(ORG_NUEVA);
    expect(meta.user_id).toBe(USUARIO);
    expect(meta.org_id).not.toBe(meta.user_id);

    // Y lo mismo en la SUSCRIPCIÓN: es de donde salen los eventos de renovación,
    // que llegan durante años y no traen la sesión de checkout.
    const metaSub = (sesion!.subscription_data as { metadata: Record<string, string> }).metadata;
    expect(metaSub.org_id).toBe(ORG_NUEVA);
    expect(metaSub.user_id).toBe(USUARIO);
  });

  it("client_reference_id sigue siendo el USUARIO — es el respaldo del webhook", async () => {
    // `webhook:281` lo usa cuando falta `metadata.user_id`, y eso cubre las sesiones
    // creadas con el código viejo que sigan en vuelo: un adeudo SEPA tarda días.
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion());
    expect(sesion!.client_reference_id).toBe(USUARIO);
  });

  it("con organización ya existente se reutiliza, no se acuña otra", async () => {
    e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion());
    expect(e.insertados.filter((i) => i.tabla === "organizations")).toHaveLength(0);
    expect((sesion!.metadata as Record<string, string>).org_id).toBe(ORG_REAL);
  });

  it("⛔ la guardia anti-doble-cobro mira la ORGANIZACIÓN resuelta", async () => {
    // Si mirase `user.id` no encontraría la suscripción de una organización con
    // uuid propio, y dejaría abrir una SEGUNDA de verdad. Con dinero real.
    e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
    e.subs = [{ id: "sub_1", org_id: ORG_REAL, status: "active" }];
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(res.status).toBe(409);
    expect(sesion).toBeNull(); // no se ha llegado a abrir nada en Stripe
  });

  it("un adeudo SEPA en vuelo sigue bloqueando, con su mensaje propio", async () => {
    e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
    e.subs = [{ id: "sub_1", org_id: ORG_REAL, status: "incomplete" }];
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("still being processed");
  });

  it("⛔ si la organización no se puede resolver, NO se abre checkout", async () => {
    // Falla CERRADA. Mandar a alguien a pagar sin saber a qué organización se le
    // imputa el cobro produce exactamente el caso irreparable: dinero cobrado que
    // no se puede casar con nadie.
    e.fallar = "organizations";
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(res.status).toBe(503);
    expect(sesion).toBeNull();
  });

  it("el cliente de Stripe se busca por la ORGANIZACIÓN, para no duplicarlo", async () => {
    e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
    e.orgs = [{ id: ORG_REAL, stripe_customer_id: "cus_viejo" }];
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion());
    expect(sesion!.customer).toBe("cus_viejo");
    expect(sesion!.customer_email).toBeUndefined();
  });
});

describe("la factura tiene que servirle al contable del cliente", () => {
  it("⛔ se piden dirección fiscal y NIF-IVA", async () => {
    // Sin esto, Stripe emite una factura sin dirección ni NIF del comprador: en
    // España y en media Europa eso NO es deducible, así que el primer cliente
    // tiene que escribirnos para pedir una factura correcta. Es la diferencia
    // entre "esto lo pasamos a gastos" y "esto no me sirve".
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion());
    expect(sesion!.billing_address_collection).toBe("required");
    expect(sesion!.tax_id_collection).toEqual({ enabled: true });
  });

  it("⛔ con un cliente de Stripe YA existente, los datos se GUARDAN", async () => {
    // La trampa: sin `customer_update`, Stripe pide la dirección, la enseña en la
    // pantalla de pago… y no la escribe en el cliente existente. La primera
    // factura sale bien y la SEGUNDA vuelve a salir sin dirección, sin que nadie
    // entienda por qué.
    e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
    e.orgs = [{ id: ORG_REAL, stripe_customer_id: "cus_viejo" }];
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion());
    expect(sesion!.customer).toBe("cus_viejo");
    expect(sesion!.customer_update).toEqual({ address: "auto", name: "auto" });
  });

  it("no se pide tarjeta cuando no hay nada que cobrar: un probador con código del 100 % entra sin tarjeta", async () => {
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion());
    expect(sesion!.payment_method_collection).toBe("if_required");
    expect(sesion!.allow_promotion_codes).toBe(true);
  });

  it("con cliente NUEVO no se manda customer_update (Stripe lo rechaza)", async () => {
    // `customer_update` solo es válido junto a `customer`. Mandarlo con
    // `customer_email` es un 400 de Stripe: checkout roto para todo cliente nuevo,
    // que es exactamente el peor sitio donde tener un fallo.
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion());
    expect(sesion!.customer).toBeUndefined();
    expect(sesion!.customer_update).toBeUndefined();
  });
});

describe("la guardia contra el webhook muerto: se le pregunta también a Stripe", () => {
  // La cadena de cobro no se ha ejercitado nunca en producción. Si el webhook
  // no aterriza, nuestra tabla `subscriptions` está vacía, el panel dice «Sin
  // plan activo», y el comprador —que ya pagó— tiene los botones delante.
  const CLIENTE = { id: "cus_stripe", email: "yo@example.com" };

  it("⛔ Stripe tiene una suscripción activa para ese correo y la tabla no: 409, sin sesión nueva, y alerta crítica", async () => {
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ id: "sub_viva", customer: CLIENTE.id, status: "active" }];
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(res.status).toBe(409);
    const cuerpo = (await res.json()) as { error: string };
    expect(cuerpo.error).toMatch(/support@bivelio\.com/);
    expect(cuerpo.error).toMatch(/don't buy again/i);
    expect(sesion).toBeNull();
    expect(alertas).toHaveLength(1);
    expect(alertas[0].nivel).toBe("critico");
  });

  it("un adeudo en vuelo (incomplete) en Stripe bloquea igual", async () => {
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ id: "sub_sepa", customer: CLIENTE.id, status: "incomplete" }];
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion())).status).toBe(409);
    expect(sesion).toBeNull();
  });

  it("una suscripción cancelada en Stripe NO bloquea: el cliente puede volver", async () => {
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ id: "sub_vieja", customer: CLIENTE.id, status: "canceled" }];
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion())).status).toBe(200);
    expect(sesion).not.toBeNull();
    expect(alertas).toHaveLength(0);
  });

  it("también se mira el cliente que tenemos apuntado en la organización, no solo el correo", async () => {
    e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
    e.orgs = [{ id: ORG_REAL, stripe_customer_id: "cus_viejo" }];
    e.stripeSubs = [{ id: "sub_viva", customer: "cus_viejo", status: "trialing" }];
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion())).status).toBe(409);
    expect(sesion).toBeNull();
  });

  it("⛔ si Stripe no contesta, NO se abre checkout (falla cerrada, 503)", async () => {
    e.fallar = "stripe";
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion())).status).toBe(503);
    expect(sesion).toBeNull();
  });

  it("sin nada en Stripe, el checkout se abre como siempre", async () => {
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion())).status).toBe(200);
    expect(sesion).not.toBeNull();
  });

  it("una suscripción viva de OTRO producto (otro precio, sin org_id) no bloquea ni alerta", async () => {
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ id: "sub_otro", customer: CLIENTE.id, status: "active", items: { data: [{ price: { id: "price_de_otro_producto" } }] } }];
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion())).status).toBe(200);
    expect(alertas).toHaveLength(0);
  });

  // W2 (auditoría del lanzamiento). Los dos productos de la casa comparten la
  // cuenta de Stripe Y la clave `metadata.org_id` (lib/stripe/atribucion.ts).
  // Con «lleva org_id ⇒ es nuestra», un cliente del otro producto no podía
  // comprar este: 409 «escribe a soporte» y una alerta crítica falsa.
  const SUB_DEL_OTRO = {
    id: "sub_del_otro",
    customer: CLIENTE.id,
    status: "active",
    metadata: { org_id: "0f0f0f0f-1234-4abc-8def-0a0a0a0a0a0a" },
    items: { data: [{ price: { id: "price_de_otro_producto", product: "prod_otro" } }] },
  };

  it("⛔ quien ya es cliente del OTRO producto (precio ajeno, CON su metadata.org_id) puede pagar: 200, sesión creada, sin alerta", async () => {
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [SUB_DEL_OTRO];
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(res.status).toBe(200);
    expect(sesion).not.toBeNull();
    expect(alertas).toHaveLength(0);
  });

  it("⛔ y también si su metadata.org_id no tiene forma de uuid: 200, no un 503 «inténtalo luego» para siempre", async () => {
    // Revisión del arreglo W2. Nada obliga al otro producto a guardar un uuid
    // en esa clave. Preguntarle a Postgres por una organización con un id que
    // no es uuid no contesta «no existe»: falla, y ese fallo se leía como «no
    // se pudo comprobar» (503) cada vez que ese cliente intentaba pagar.
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ ...SUB_DEL_OTRO, metadata: { org_id: "org_del_otro_producto_42" } }];
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(res.status).toBe(200);
    expect(sesion).not.toBeNull();
    expect(alertas).toHaveLength(0);
  });

  it("⛔ la del otro producto no tapa la NUESTRA: con las dos vivas sigue el 409 y la alerta", async () => {
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [SUB_DEL_OTRO, { id: "sub_nuestra", customer: CLIENTE.id, status: "active", items: { data: [{ price: { id: "price_pro" } }] } }];
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("suscripcion_en_stripe");
    expect(sesion).toBeNull();
    expect(alertas).toHaveLength(1);
  });

  it("una suscripción sobre un precio que este despliegue no conoce, pero con el org_id de una organización NUESTRA, sigue bloqueando", async () => {
    e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
    e.orgs = [{ id: ORG_REAL, stripe_customer_id: null }];
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ id: "sub_precio_viejo", customer: CLIENTE.id, status: "active", metadata: { org_id: ORG_REAL }, items: { data: [{ price: { id: "price_retirado" } }] } }];
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion())).status).toBe(409);
    expect(sesion).toBeNull();
    expect(alertas).toHaveLength(1);
  });

  it("también bloquea si el org_id es de OTRA organización nuestra (mismo correo, otra organización)", async () => {
    e.orgs = [{ id: "77777777-7777-4777-8777-777777777777", stripe_customer_id: null }];
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ id: "sub_otra_org", customer: CLIENTE.id, status: "active", metadata: { org_id: "77777777-7777-4777-8777-777777777777" }, items: { data: [{ price: { id: "price_retirado" } }] } }];
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion())).status).toBe(409);
    expect(sesion).toBeNull();
  });

  it("un producto nuestro declarado en STRIPE_PRODUCT_IDS bloquea aunque el precio haya rotado", async () => {
    vi.stubEnv("STRIPE_PRODUCT_IDS", "prod_savings_mensual");
    try {
      e.stripeClientes = [CLIENTE];
      e.stripeSubs = [{ id: "sub_rotada", customer: CLIENTE.id, status: "active", items: { data: [{ price: { id: "price_nuevo_importe", product: "prod_savings_mensual" } }] } }];
      const { POST } = await import("./stripe/checkout/route");
      expect((await POST(peticion())).status).toBe(409);
      expect(sesion).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("si nuestra tabla YA conoce esa suscripción (bajo otra organización), es «ya suscrito», sin alerta crítica", async () => {
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ id: "sub_conocida", customer: CLIENTE.id, status: "active" }];
    e.subs = [{ org_id: "otra-org", status: "active", id: "fila-1", stripe_subscription_id: "sub_conocida" }];
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("ya_suscrito");
    expect(alertas).toHaveLength(0);
  });

  it("un cliente apuntado que Stripe ya no conoce (resource_missing) se salta y se sigue por el correo", async () => {
    e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
    e.orgs = [{ id: ORG_REAL, stripe_customer_id: "cus_fantasma" }];
    const { POST } = await import("./stripe/checkout/route");
    expect((await POST(peticion())).status).toBe(200);
  });

  it("los 409 llevan un `code` que el panel traduce", async () => {
    e.stripeClientes = [CLIENTE];
    e.stripeSubs = [{ id: "sub_sepa", customer: CLIENTE.id, status: "incomplete" }];
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(((await res.json()) as { code: string }).code).toBe("pago_en_curso");
  });

});

describe("el enlace de los probadores: código PRE-APLICADO en la sesión", () => {
  it("con `codigo` válido la sesión lleva el descuento y NO `allow_promotion_codes` (son excluyentes)", async () => {
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ seats: 1, codigo: "probadores-sept" }));
    expect(res.status).toBe(200);
    expect(sesion!.discounts).toEqual([{ promotion_code: "promo_probadores" }]);
    expect(sesion!.allow_promotion_codes).toBeUndefined();
    expect(sesion!.payment_method_collection).toBe("if_required");
  });

  it("un código que no existe o está apagado es un 400 con `code: codigo_invalido`, sin sesión", async () => {
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ seats: 1, codigo: "NO-EXISTE" }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("codigo_invalido");
    expect(sesion).toBeNull();
  });

  it("un `codigo` con forma rara se ignora en vez de mandarse a Stripe", async () => {
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ seats: 1, codigo: "<script>alert(1)</script>" }));
    expect(res.status).toBe(200);
    expect(sesion!.allow_promotion_codes).toBe(true);
    expect(sesion!.discounts).toBeUndefined();
  });

  it("⛔ un código de OTRO producto de la cuenta compartida (Shield) es `codigo_invalido`: no descuenta asientos de Savings", async () => {
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ seats: 1, codigo: "SHIELD-50" }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("codigo_invalido");
    expect(sesion).toBeNull();
  });

  it("un código restringido a OTRO cliente no se aplica", async () => {
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ seats: 1, codigo: "SOLO-OTRO" }));
    expect(res.status).toBe(400);
    expect(sesion).toBeNull();
  });

  it("quien ya paga recibe el 409 traducible aunque venga con `codigo`: las guardias van antes que el descuento", async () => {
    e.pertenencias = [{ org_id: ORG_REAL, role: "owner", created_at: "2026-01-01", user_id: USUARIO }];
    e.subs = [{ org_id: ORG_REAL, status: "active", id: "fila-1" }];
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ seats: 1, codigo: "PROBADORES-SEPT" }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("ya_suscrito");
    expect(sesion).toBeNull();
  });

  it("sin `codigo`, todo sigue igual: el cliente puede teclear uno en Stripe", async () => {
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion());
    expect(sesion!.allow_promotion_codes).toBe(true);
    expect(sesion!.discounts).toBeUndefined();
  });
});

describe("POST /api/stripe/checkout — si Stripe no abre la sesión, alguien se entera", () => {
  it("⛔ 502 y alerta CRÍTICA cuando checkout.sessions.create falla: es una venta perdida en silencio", async () => {
    e.fallar = "checkout";
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion());
    expect(res.status).toBe(502);
    expect(alertas.some((a) => a.nivel === "critico" && /Checkout/.test(a.asunto))).toBe(true);
    // Con límite POR ORGANIZACIÓN (APP-01): repetir el botón no manda otro correo; otro cliente, sí.
    expect(alertas[0]).toMatchObject({ limite: { clave: expect.stringMatching(/^checkout:sesion:[0-9a-f-]{36}$/) } });
  });
});

describe("POST /api/stripe/checkout — el idioma de las URL de vuelta (APP-02)", () => {
  it("⛔ solo entra uno de la app; cualquier otro texto cae en el de respaldo, y sin idioma, español como siempre", async () => {
    const { POST } = await import("./stripe/checkout/route");
    const vuelta = async (cuerpo: Record<string, unknown>) => {
      expect((await POST(peticion(cuerpo))).status).toBe(200);
      return [sesion!.success_url, sesion!.cancel_url].map((u) => new URL(String(u)).pathname);
    };
    for (const raro of ["%zz", "a b", "../x", "", "xx", "ES"]) {
      expect(await vuelta({ locale: raro }), JSON.stringify(raro)).toEqual(["/en/dashboard/account", "/en/dashboard/account"]);
    }
    expect(await vuelta({ locale: "ca" })).toEqual(["/ca/dashboard/account", "/ca/dashboard/account"]);
    expect(await vuelta({})).toEqual(["/es/dashboard/account", "/es/dashboard/account"]);
  });
});

describe("POST /api/stripe/checkout — el plan (2026-09-29, lib/billing/planes.ts)", () => {
  it("sin `plan` se vende Pro: la modalidad con comisión está cerrada a clientes nuevos", async () => {
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion({ seats: 3 }));
    const item = (sesion!.line_items as { price: string; quantity: number }[])[0]!;
    expect(item.price).toBe("price_pro");
    expect(item.quantity).toBe(3);
    expect((sesion!.metadata as Record<string, string>).plan).toBe("pro");
  });

  it("⛔ la modalidad con comisión ya no se vende: pedirla es un 400 `plan_cerrado` y no abre sesión", async () => {
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ seats: 1, plan: "comision" }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code?: string }).code).toBe("plan_cerrado");
    expect(sesion).toBeNull();
  });

  it("Pro usa su Price y deja el plan en la metadata", async () => {
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion({ seats: 2, plan: "pro" }));
    const item = (sesion!.line_items as { price: string; quantity: number }[])[0]!;
    expect(item.price).toBe("price_pro");
    expect(item.quantity).toBe(2);
    expect((sesion!.metadata as Record<string, string>).plan).toBe("pro");
    expect((sesion!.subscription_data as { metadata: Record<string, string> }).metadata.plan).toBe("pro");
  });

  it("⛔ Equipo nunca baja de los asientos incluidos, ni en la sesión ni en el selector de Stripe", async () => {
    const { ASIENTOS_INCLUIDOS_EQUIPO } = await import("@/lib/billing/planes");
    const { POST } = await import("./stripe/checkout/route");
    await POST(peticion({ seats: 1, plan: "equipo" }));
    const item = (sesion!.line_items as { price: string; quantity: number; adjustable_quantity: { minimum: number } }[])[0]!;
    expect(item.price).toBe("price_equipo");
    expect(item.quantity).toBe(ASIENTOS_INCLUIDOS_EQUIPO);
    expect(item.adjustable_quantity.minimum).toBe(ASIENTOS_INCLUIDOS_EQUIPO);
  });

  it("un plan desconocido no inventa un precio: 400 `plan_desconocido`, sin sesión", async () => {
    const { POST } = await import("./stripe/checkout/route");
    const res = await POST(peticion({ seats: 1, plan: "gratis-para-siempre" }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code?: string }).code).toBe("plan_desconocido");
    expect(sesion).toBeNull();
  });
});
