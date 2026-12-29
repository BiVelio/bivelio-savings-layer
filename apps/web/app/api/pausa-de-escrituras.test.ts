import { generateKeyPairSync } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * QUÉ HACE CADA RUTA CON LAS ESCRITURAS EN PAUSA (`BVSALA_SOLO_LECTURA=1`,
 * lib/mudanza/pausa.ts).
 *
 * Se recorren las rutas que hay en `app/`, no una lista escrita a mano: una ruta
 * nueva, o un método nuevo en una que ya está, falla aquí hasta que alguien la
 * apunte en `TABLA`. Una que escriba sin estar en pausa perdería datos durante
 * el cambio de base: lo que entre después de la copia no llega a la nueva.
 *
 * Y no se cree lo que dice la tabla: se llama a cada una con la pausa puesta,
 * con una sesión y unos secretos que valen, contra una base de mentira que
 * apunta cada escritura.
 */

/**
 * · `pausa`   escribe (o empieza algo que no se podría terminar): 503 `en_pausa`
 *             sin abrir la base;
 * · `viva`    contesta como siempre y no escribe nada;
 * · `aparte`  tiene su propia regla, con su prueba abajo o en otro fichero;
 * · `no`      no acepta ese método o no existe (404 o 405), con pausa o sin ella.
 */
type Clase = "pausa" | "viva" | "aparte" | "no";

const NO_ACEPTA = (...metodos: string[]) => Object.fromEntries(metodos.map((m) => [m, "no" as const]));
const SOLO_POST = NO_ACEPTA("GET", "PUT", "PATCH", "DELETE");
const TODOS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;

const TABLA: Record<string, Partial<Record<string, Clase>>> = {
  // Lo que mantiene vivos los programas instalados. NUNCA se pausa.
  "app/api/license/current/route.ts": { GET: "viva" },
  "app/api/org/entitlements/route.ts": { GET: "viva" },
  "app/licenses/revocations/route.ts": { GET: "viva", OPTIONS: "viva" },
  "app/api/health/base/route.ts": { GET: "viva" },
  "app/api/health/config/route.ts": { GET: "viva" },
  "app/api/health/signing/route.ts": { GET: "viva" },

  // El SDK guarda y reintenta con un 503.
  "app/api/metering/usage/route.ts": { ...SOLO_POST, POST: "pausa", OPTIONS: "viva" },
  "app/api/metering/verification/route.ts": { ...SOLO_POST, POST: "pausa", OPTIONS: "viva" },

  // Los que tienen su propia regla.
  "app/api/stripe/webhook/route.ts": { POST: "aparte" },
  "app/api/auth/correo/route.ts": { POST: "aparte" }, // auth-correo-mudanza.test.ts
  "app/auth/callback/route.ts": { GET: "aparte" }, // app/auth/callback/en-pausa.test.ts

  "app/api/license/revoke/route.ts": { POST: "pausa" },
  "app/api/license/trial/route.ts": { ...SOLO_POST, POST: "pausa", OPTIONS: "viva" },
  "app/api/license/measure/route.ts": { ...SOLO_POST, POST: "pausa", OPTIONS: "viva" },
  "app/api/stripe/checkout/route.ts": { POST: "pausa" },
  "app/api/stripe/portal/route.ts": { POST: "pausa" },
  "app/api/service-accounts/route.ts": { GET: "viva", POST: "pausa", DELETE: "pausa" },
  "app/api/org/route.ts": { PATCH: "pausa" },
  "app/api/org/transfer/route.ts": { POST: "pausa" },
  "app/api/org/members/route.ts": { GET: "viva", PATCH: "pausa", DELETE: "pausa" },
  "app/api/org/invitations/route.ts": { GET: "viva", POST: "pausa", DELETE: "pausa" },
  "app/api/org/invitations/accept/route.ts": { POST: "pausa" },
  "app/api/org/invitations/registrar/route.ts": { POST: "pausa" },
  // Un POST que solo lee: enseña a qué te invitan.
  "app/api/org/invitations/preview/route.ts": { POST: "viva" },
  "app/api/org/shadow-opportunities/route.ts": { GET: "viva" },
  "app/api/org/reference-hits/route.ts": { GET: "viva" },
  "app/api/org/verification-pairs/route.ts": { GET: "viva" },
  // La consulta del operador: ni cobra ni apunta nada.
  "app/api/billing/reconcile/route.ts": { POST: "viva" },

  "app/api/cron/dunning/route.ts": { GET: "pausa" },
  "app/api/cron/invariantes/route.ts": { GET: "pausa" },
  "app/api/cron/retencion/route.ts": { GET: "pausa" },
  "app/api/cron/cierre-extractos/route.ts": { GET: "pausa" },
  "app/api/cron/facturar-extractos/route.ts": { GET: "pausa" },
  "app/api/cron/cobrar-asientos/route.ts": { GET: "pausa" },
  "app/api/startups/avisos/route.ts": { ...NO_ACEPTA("POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"), GET: "pausa" },

  "app/api/startups/solicitar/route.ts": { ...NO_ACEPTA("GET", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"), POST: "pausa" },
  "app/api/startups/vale/route.ts": { ...SOLO_POST, POST: "pausa" },
  "app/api/startups/consola/comunidades/route.ts": { ...NO_ACEPTA("GET", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"), POST: "pausa" },
  "app/api/startups/consola/invitaciones/route.ts": { ...NO_ACEPTA("GET", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"), POST: "pausa" },
  "app/api/startups/consola/solicitudes/route.ts": { ...NO_ACEPTA("GET", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"), POST: "pausa" },
  "app/api/startups/consola/exportar/route.ts": { ...NO_ACEPTA("POST", "PUT", "PATCH", "DELETE", "OPTIONS"), GET: "viva" },

  // Descarga sin apuntarla.
  "app/api/skill/descargar/route.ts": { GET: "viva" },
  // Solo manda un correo.
  "app/api/contacto/route.ts": { POST: "viva" },
  // La sesión: no toca `bvsala`.
  "app/auth/refresh/route.ts": { GET: "viva" },
  "app/auth/signout/route.ts": { POST: "viva" },

  // Sin base.
  "app/api/mcp/route.ts": { GET: "viva", POST: "viva", PUT: "viva", PATCH: "viva", DELETE: "viva", OPTIONS: "viva" },
  "app/api/robots-de-app/route.ts": { GET: "viva" },
  "app/llms.txt/route.ts": { GET: "viva" },
  "app/llms-full.txt/route.ts": { GET: "viva" },
  "app/benchmarks/data/[fecha]/[fichero]/route.ts": { GET: "viva" },
  "app/api/[...rest]/route.ts": NO_ACEPTA(...TODOS),
  "app/licenses/[...rest]/route.ts": NO_ACEPTA(...TODOS),
};

// ─── La base de mentira ─────────────────────────────────────────────────────
const CORREO = "emisor@example.com";
const estado = vi.hoisted(() => ({ clientes: 0, escrituras: [] as string[] }));

vi.mock("@/lib/supabase/admin", () => {
  const USUARIO = { id: "u1", email: "emisor@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" };
  /** Una fila que vale para cualquier tabla: lo justo para que las lecturas lleguen hasta el final. */
  const FILA = {
    id: "00000000-0000-4000-8000-000000000001",
    org_id: "org1",
    user_id: "u1",
    role: "owner",
    token: "token-de-pega",
    plan: "pro",
    seats: 1,
    revoked: false,
    expires_at: "2099-01-01T00:00:00Z",
    grace_days: 0,
    created_at: "2026-01-01T00:00:00Z",
    jti: "j1",
    seq: 1,
    status: "active",
  };
  const RPC_DE_LECTURA = new Set(["verification_summary", "billable_seats"]);
  const consulta = (tabla: string) => {
    let una = false;
    const q: Record<string, unknown> = new Proxy({}, {
      get: (_t, metodo: string) => {
        if (metodo === "then") {
          return (bien: (v: unknown) => unknown) => Promise.resolve({ data: una ? FILA : [FILA], error: null, count: 1 }).then(bien);
        }
        return () => {
          if (["insert", "upsert", "update", "delete"].includes(metodo)) estado.escrituras.push(`${metodo} ${tabla}`);
          if (metodo === "maybeSingle" || metodo === "single") una = true;
          return q;
        };
      },
    });
    return q;
  };
  const cliente = {
    from: consulta,
    schema: () => cliente,
    rpc: (nombre: string) => {
      if (!RPC_DE_LECTURA.has(nombre)) estado.escrituras.push(`rpc ${nombre}`);
      return consulta(`rpc ${nombre}`);
    },
    auth: {
      admin: new Proxy({}, {
        get: (_t, metodo: string) => async () => {
          if (metodo !== "getUserById") estado.escrituras.push(`auth.admin.${metodo}`);
          return { data: { user: USUARIO }, error: null };
        },
      }),
    },
  };
  return {
    claveDeServicio: () => "clave-de-pega",
    createAdminClient: () => {
      estado.clientes += 1;
      return cliente;
    },
  };
});
vi.mock("@/lib/supabase/server", async () => {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const createClient = async () => {
    const { from, schema } = createAdminClient();
    estado.clientes -= 1; // la sesión no cuenta como abrir la base
    return {
      from,
      schema,
      auth: {
        getUser: async () => ({ data: { user: { id: "u1", email: "emisor@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" } } }),
        signOut: async () => ({ error: null }),
      },
    };
  };
  return { createClient, createReadOnlyClient: createClient };
});

// ─── Las rutas ──────────────────────────────────────────────────────────────
const WEB = fileURLToPath(new URL("../../", import.meta.url));
type Manejador = (req: Request, ctx?: unknown) => Promise<Response>;

function ficheros(dir: string): string[] {
  return readdirSync(join(WEB, dir), { withFileTypes: true }).flatMap((e) => {
    const f = `${dir}/${e.name}`;
    if (e.name === "node_modules" || e.name.startsWith(".")) return [];
    return e.isDirectory() ? ficheros(f) : [f];
  });
}
const leer = (f: string) => readFileSync(join(WEB, f), "utf8");
const rutas = ficheros("app").filter((f) => /\/route\.(ts|tsx|js|jsx|mjs)$/.test(f));

async function manejadores(fichero: string): Promise<Record<string, Manejador>> {
  const modulo = (await import(/* @vite-ignore */ join(WEB, fichero))) as Record<string, unknown>;
  return Object.fromEntries(TODOS.filter((m) => typeof modulo[m] === "function").map((m) => [m, modulo[m] as Manejador]));
}

const CRON = "secreto-de-pega-del-cron";
const OPERADOR = "secreto-de-pega-del-operador";
const SECRETO_STRIPE = "whsec_de_mentira_para_la_prueba";

/** Una petición que pasa todas las puertas de esa ruta: la propia web, con el secreto que toque. */
function pedir(fichero: string, metodo: string): Request {
  const secreto = fichero.includes("/cron/") || fichero.endsWith("avisos/route.ts") ? CRON : /revoke|reconcile/.test(fichero) ? OPERADOR : "bvk_de_pega";
  const conCuerpo = !["GET", "HEAD", "OPTIONS"].includes(metodo);
  return new Request(`https://app.untwice.com/${fichero.replace(/^app\/|\/route\.ts$/g, "")}`, {
    method: metodo,
    headers: {
      "content-type": "application/json",
      origin: "https://app.untwice.com",
      host: "app.untwice.com",
      "sec-fetch-site": "same-origin",
      // Las del panel van con la cookie, no con una clave.
      ...(/license\/(trial|measure)|startups\/(consola|vale|solicitar)|service-accounts|org\/(?!entitlements)|stripe|skill/.test(fichero) ? {} : { authorization: `Bearer ${secreto}` }),
    },
    ...(conCuerpo ? { body: JSON.stringify({ jti: "j1", token: "t", id: "x", userId: "u2", password: "contrasena-larga", email: "a@example.com" }) } : {}),
  });
}
const CTX = { params: Promise.resolve({ fecha: "2026-01-01", fichero: "no-existe.json" }) };

let correos = 0;
beforeEach(() => {
  vi.resetModules();
  estado.clientes = 0;
  estado.escrituras = [];
  correos = 0;
  const { privateKey } = generateKeyPairSync("ed25519");
  const entorno: Record<string, string> = {
    BVSALA_SOLO_LECTURA: "1",
    CRON_SECRET: CRON,
    LICENSE_ADMIN_TOKEN: OPERADOR,
    LICENSE_PRIVATE_KEY_B64: Buffer.from(privateKey.export({ type: "pkcs8", format: "pem" })).toString("base64"),
    STRIPE_SECRET_KEY: "sk_test_de_mentira",
    STRIPE_WEBHOOK_SECRET: SECRETO_STRIPE,
    RESEND_API_KEY: "re_de_mentira",
    BVSALA_ALERT_WEBHOOK: "",
    BVSALA_STARTUPS: "1",
    BVSALA_STARTUPS_CONSOLA: "1",
    BVSALA_STARTUPS_AVISOS: "1",
    BVSALA_STARTUPS_SECRETO: "x".repeat(40),
    BVSALA_STARTUPS_EMISORES: CORREO,
  };
  for (const [k, v] of Object.entries(entorno)) vi.stubEnv(k, v);
  vi.stubGlobal("fetch", async () => {
    correos += 1;
    return new Response("{}", { status: 200 });
  });
  for (const m of ["log", "info", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const deLaClase = (c: Clase) =>
  Object.entries(TABLA).flatMap(([f, metodos]) => Object.entries(metodos).filter(([, clase]) => clase === c).map(([m]) => [m, f] as const));

describe("la tabla de la pausa está completa", () => {
  it("⛔ toda ruta y todo método que exporta está clasificado, y no sobra ninguno: si añades una, decide aquí qué hace en pausa", async () => {
    expect(rutas.length).toBeGreaterThan(45); // si el recorrido se rompe, la prueba no pasa en vacío
    expect(Object.keys(TABLA).sort()).toEqual([...rutas].sort());
    for (const f of rutas) {
      expect(Object.keys(TABLA[f]!).sort(), f).toEqual(Object.keys(await manejadores(f)).sort());
    }
  });

  it("⛔ toda tarea programada de vercel.json se pausa", () => {
    const { crons } = JSON.parse(leer("vercel.json")) as { crons: { path: string }[] };
    expect(crons.length).toBeGreaterThan(0);
    for (const { path } of crons) expect(TABLA[`app${path}/route.ts`]?.GET, path).toBe("pausa");
  });

  it("⛔ las páginas no crean la organización por el camino: solo lo hacen rutas en pausa", () => {
    const quien = ["app", "lib"]
      .flatMap(ficheros)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test.") && f !== "lib/org/resolver.ts")
      .filter((f) => /import[^;]*\bresolverOrgDelUsuario\b/.test(leer(f)));
    expect(quien.length).toBeGreaterThan(0);
    for (const f of quien) expect(TABLA[f]?.POST, f).toBe("pausa");
  });

  it("⛔ fuera de las rutas, solo escriben en la base los módulos conocidos (ninguno es una página)", () => {
    // Si aparece uno nuevo, apúntalo también en `LECTURAS`: quién lo llama lo mira la prueba siguiente.
    const quien = ["app", "lib"]
      .flatMap(ficheros)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test.") && !/\/route\.ts$/.test(f))
      .filter((f) => /\.(insert|upsert)\(|\.from\([^)]*\)\s*\.(update|delete)\(/.test(leer(f)));
    expect(quien.sort()).toEqual([
      "lib/license/issue.ts",
      "lib/license/medir.ts",
      "lib/observabilidad/latido.ts",
      "lib/org/resolver.ts",
      "lib/org/unirse.ts",
      "lib/startups/datos.ts",
    ]);
  });

  it("⛔ y nadie los llama fuera de las rutas, salvo la página que mira la pausa antes", () => {
    // Una página que escriba al abrirse no la frena ninguna ruta: tiene que mirar `enPausa()` ella.
    // De cada módulo que escribe, lo que SOLO lee; lo demás que exporte cuenta como escritura.
    const LECTURAS: Record<string, string[]> = {
      "lib/license/issue": ["PRO_FEATURES", "ESPERA_ORG_DE_LA_LICENCIA_MS", "currentPaidLicenseJti", "currentPaidLicense", "orgIdDeLaLicencia"],
      "lib/license/medir": ["LIMITES_MEDIR", "esCorreoDesechable"],
      "lib/observabilidad/latido": ["TAREAS_CON_LATIDO", "leerLatido", "horasDesde"],
      "lib/org/resolver": ["resolverOrgSiExiste", "orgParaElPanel"],
      "lib/org/unirse": [],
      "lib/startups/acciones": ["idiomaDeCorreo", "enlaceDeActivacion"],
      "lib/startups/comunidades": [],
    };
    // Los métodos de `Repo` (lib/startups/datos.ts) que escriben: por ahí también se puede.
    const ESCRITURAS_DEL_REPO = /\.(crear(Comunidad|Solicitud|Invitacion)|cambiar(Comunidad|Solicitud|Invitacion)|registrar)\(/;
    const quien = [...ficheros("app"), ...ficheros("lib"), "middleware.ts"]
      .filter((f) => /\.(tsx?|mjs)$/.test(f) && !f.includes(".test.") && !/\/route\.ts$/.test(f))
      .flatMap((f) => {
        const codigo = leer(f);
        const suyas: string[] = [];
        // Estáticos y reexportaciones, y los dinámicos (que se cuentan enteros).
        const importaciones = [...codigo.matchAll(/^(?:import|export)\s+(type\s+)?([^;"']*?)\s*from\s*["']([^"']+)["']/gm), ...codigo.matchAll(/\bimport\(()()\s*["']([^"']+)["']/g)];
        for (const [, tipo, nombres, destino = ""] of importaciones) {
          const modulo = destino.startsWith("@/") ? destino.slice(2) : destino.startsWith(".") ? join(dirname(f), destino) : destino;
          const lecturas = LECTURAS[modulo.replace(/\.ts$/, "")];
          if (!lecturas || tipo) continue;
          const lista = /^\{([\s\S]*)\}$/.exec(nombres ?? "")?.[1];
          const importados = lista === undefined ? ["*"] : lista.split(",").map((n) => n.trim()).filter((n) => n && !n.startsWith("type ")).map((n) => n.split(/\s+as\s+/)[0]!);
          suyas.push(...importados.filter((n) => !lecturas.includes(n)));
        }
        if (!f.startsWith("lib/startups/") && ESCRITURAS_DEL_REPO.test(codigo)) suyas.push("repo");
        return suyas.map((n) => `${f} → ${n}`);
      });
    // Su prueba: «con las escrituras en pausa…», en app/[locale]/dashboard/startups-consola.test.ts.
    expect(quien).toEqual(["app/[locale]/dashboard/startups/consola/invitaciones/page.tsx → anotarActivaciones"]);
  });
});

describe("con la pausa puesta", () => {
  it("⛔ lo que escribe: 503 `en_pausa`, sin abrir la base, sin escribir y sin mandar nada", async () => {
    for (const [m, f] of deLaClase("pausa")) {
      const r = await (await manejadores(f))[m]!(pedir(f, m), CTX);
      expect(r.status, `${m} ${f}`).toBe(503);
      expect(await r.json(), `${m} ${f}`).toMatchObject({ code: "en_pausa" });
      expect(r.headers.get("cache-control"), `${m} ${f}`).toBe("no-store");
      expect({ clientes: estado.clientes, escrituras: estado.escrituras, correos }, `${m} ${f}`).toEqual({ clientes: 0, escrituras: [], correos: 0 });
    }
  });

  it("⛔ lo que lee: contesta lo mismo que sin pausa y no escribe nada", async () => {
    for (const [m, f] of deLaClase("viva")) {
      const donde = `${m} ${f}`;
      vi.stubEnv("BVSALA_SOLO_LECTURA", "1");
      const con = await (await manejadores(f))[m]!(pedir(f, m), CTX);
      expect(estado.escrituras, donde).toEqual([]);
      expect(await con.clone().text(), donde).not.toContain("en_pausa");
      vi.stubEnv("BVSALA_SOLO_LECTURA", "");
      const sin = await (await manejadores(f))[m]!(pedir(f, m), CTX);
      expect(con.status, donde).toBe(sin.status);
      estado.escrituras = [];
    }
  });

  it("⛔ licencia, permisos y revocadas dan un 200 de verdad (la prueba de arriba no compara dos errores)", async () => {
    for (const f of ["app/api/license/current/route.ts", "app/api/org/entitlements/route.ts", "app/licenses/revocations/route.ts", "app/api/skill/descargar/route.ts"]) {
      const r = await (await manejadores(f)).GET!(pedir(f, "GET"));
      expect(r.status, f).toBe(200);
      expect(estado.escrituras, f).toEqual([]);
    }
  });

  it("sin pausa, la licencia sella el uso de la clave y el skill apunta la descarga: la base de mentira lo ve", async () => {
    vi.stubEnv("BVSALA_SOLO_LECTURA", "");
    for (const f of ["app/api/license/current/route.ts", "app/api/skill/descargar/route.ts"]) await (await manejadores(f)).GET!(pedir(f, "GET"));
    expect(estado.escrituras).toEqual(["update service_accounts", "insert skill_downloads"]);
  });

  it("⛔ el consumo es 503 también sin clave: un 401 se lo haría tirar al SDK", async () => {
    for (const f of ["app/api/metering/usage/route.ts", "app/api/metering/verification/route.ts"]) {
      const r = await (await manejadores(f)).POST!(new Request("https://savings.bivelio.com/x", { method: "POST", body: "{}" }));
      expect(r.status, f).toBe(503);
    }
  });

  it("las puertas siguen cerradas: una tarea sin su secreto es 401 y otra web es 403, no 503", async () => {
    const cron = "app/api/cron/dunning/route.ts";
    expect((await (await manejadores(cron)).GET!(new Request("https://savings.bivelio.com/api/cron/dunning"))).status).toBe(401);
    const org = "app/api/org/route.ts";
    const ajena = new Request("https://app.untwice.com/api/org", { method: "PATCH", body: "{}", headers: { "sec-fetch-site": "cross-site" } });
    expect((await (await manejadores(org)).PATCH!(ajena)).status).toBe(403);
  });
});

describe("solo `1` enciende la pausa", () => {
  it("vacía, 0 o cualquier otra cosa: apagada", async () => {
    const { rechazoEnPausa } = await import("@/lib/api/pausa");
    for (const v of [undefined, "", "0", "true", "si"]) {
      vi.stubEnv("BVSALA_SOLO_LECTURA", v);
      expect(rechazoEnPausa(), String(v)).toBeNull();
    }
  });
});

describe("el webhook de Stripe en pausa", () => {
  const suscripcion = (precio: string, producto: string) => ({
    id: "evt_1",
    object: "event",
    type: "customer.subscription.updated",
    created: 1,
    data: { object: { id: "sub_1", object: "subscription", metadata: {}, items: { data: [{ price: { id: precio, product: producto } }] } } },
  });
  const enviar = async (evento: unknown, secreto = SECRETO_STRIPE) => {
    const cuerpo = JSON.stringify(evento);
    const firma = new Stripe("sk_test_de_mentira").webhooks.generateTestHeaderString({ payload: cuerpo, secret: secreto });
    const { POST } = await import("./stripe/webhook/route");
    const r = await POST(new Request("https://savings.bivelio.com/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": firma }, body: cuerpo }));
    return { status: r.status, cuerpo: (await r.json()) as Record<string, unknown> };
  };
  beforeEach(() => {
    // El catálogo completo: con un precio solo no se descarta nada (lib/stripe/atribucion.ts).
    vi.stubEnv("STRIPE_PRICE_ID_MONTHLY", "price_nuestro");
    vi.stubEnv("STRIPE_PRICE_ID_YEARLY", "price_nuestro_anual");
  });

  it("⛔ lo nuestro: 503 sin abrir la base, para que Stripe lo reenvíe", async () => {
    expect(await enviar(suscripcion("price_nuestro", "prod_x"))).toMatchObject({ status: 503, cuerpo: { code: "en_pausa" } });
    expect(estado).toEqual({ clientes: 0, escrituras: [] });
    expect(correos).toBe(0);
  });

  it("⛔ lo de otro producto: su 200 de siempre, también sin abrir la base", async () => {
    expect(await enviar(suscripcion("price_de_otro", "prod_de_otro"))).toEqual({ status: 200, cuerpo: { received: true, ignored: "otro producto" } });
    expect(estado).toEqual({ clientes: 0, escrituras: [] });
  });

  it("lo que no se puede atribuir puede ser nuestro: 503; y una firma mala sigue siendo 400", async () => {
    const sinPrecio = { ...suscripcion("", ""), data: { object: { id: "sub_1", object: "subscription", items: { data: [] } } } };
    expect((await enviar(sinPrecio)).status).toBe(503);
    expect((await enviar(suscripcion("price_nuestro", "prod_x"), "whsec_otro")).status).toBe(400);
  });
});
