import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CorreoCompuesto } from "@/lib/correo/invitacion";
import type { Repo } from "@/lib/startups/datos";
import { FIN_DEL_ANO_GRATIS, S, canceladaEnElPortal, precioConTramos, precioDeLaBusqueda, suscripcionDePega } from "@/lib/startups/renovacion-de-pega";
import { repoEnMemoria } from "@/lib/startups/repo-en-memoria";
import { tokenVigente } from "@/lib/startups/consola";

/**
 * LAS RUTAS DE LA CONSOLA DE STARTUPS: QUIÉN LLEGA Y QUÉ PASA.
 *
 *  · Con BVSALA_STARTUPS_CONSOLA apagada (lo que hay en producción hasta que el
 *    CEO apruebe Supabase y el correo y se aplique 0038), TODAS responden 404,
 *    también al emisor, y ninguna abre la base ni manda nada.
 *  · Encendida, solo el emisor (BVSALA_STARTUPS_EMISORES, con BVSALA_STARTUPS=1
 *    y el correo verificado) y solo desde la propia consola (JSON y mismo
 *    origen); para cualquier otro, y con cualquier otro método (OPTIONS y
 *    HEAD incluidos), 404 sin decir por qué.
 *  · El formulario público: 404 sin consola o con un token que no es de nadie;
 *    el campo trampa (se guarda marcada) y los límites (los de correo y
 *    dominio, solo con un enlace de verdad).
 *
 * La base es la de memoria (las mismas reglas que 0038) y el correo, de pega:
 * nada sale de aquí.
 */

const CEO = { id: "33333333-3333-4333-8333-333333333333", email: "ceo@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" };
const SECRETO = "secreto-de-pega-para-las-pruebas-0123456789";
const DIC = Date.parse("2026-12-12T10:00:00Z");

const estado = vi.hoisted(() => ({
  usuario: null as null | { id: string; email: string; email_confirmed_at: string | null },
  repo: null as unknown,
  aperturasDeLaBase: 0,
  enviados: [] as { correo: unknown; destinatario: string }[],
  /** Stripe de pega (la exportación lee la renovación): lo que devuelve la búsqueda, si falla y cuántas veces se busca. */
  subs: [] as unknown[],
  precios: {} as Record<string, unknown>,
  fallaStripe: false,
  busquedas: 0,
  /** Stripe dice que hay más de las que da (sin por dónde seguir): la lectura queda incompleta. */
  hayMas: false,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: estado.usuario } }) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    estado.aperturasDeLaBase++;
    return {
      auth: {
        admin: {
          getUserById: async (id: string) => ({ data: { user: id === CEO.id ? { email: CEO.email, email_confirmed_at: CEO.email_confirmed_at } : null } }),
        },
      },
    };
  },
}));
vi.mock("@/lib/startups/datos", async (original) => ({
  ...(await original<typeof import("@/lib/startups/datos")>()),
  repoDeSupabase: () => estado.repo,
}));
vi.mock("@/lib/stripe/client", () => ({
  getStripe: () => ({
    subscriptions: {
      search: async () => {
        estado.busquedas++;
        if (estado.fallaStripe) throw Object.assign(new Error("Stripe de pega caído"), { type: "StripeConnectionError" });
        return { data: estado.subs, has_more: estado.hayMas, next_page: null };
      },
    },
    prices: {
      retrieve: async (id: string) => {
        if (!estado.precios[id]) throw new Error(`Price de pega desconocido: ${id}`);
        return estado.precios[id];
      },
    },
  }),
}));
vi.mock("@/lib/correo/startups", async (original) => ({
  ...(await original<typeof import("@/lib/correo/startups")>()),
  enviarCorreoDeStartups: async (correo: CorreoCompuesto, destinatario: string) => {
    estado.enviados.push({ correo, destinatario });
    return { ok: true };
  },
}));

function encender() {
  vi.stubEnv("BVSALA_STARTUPS", "1");
  vi.stubEnv("BVSALA_STARTUPS_CONSOLA", "1");
  vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
  vi.stubEnv("BVSALA_STARTUPS_EMISORES", CEO.email);
  vi.stubEnv("BVSALA_STARTUPS_DOMINIOS_PRUEBA", "example.org");
}

const RUTAS = {
  comunidades: () => import("./startups/consola/comunidades/route"),
  invitaciones: () => import("./startups/consola/invitaciones/route"),
  solicitudes: () => import("./startups/consola/solicitudes/route"),
  exportar: () => import("./startups/consola/exportar/route"),
} as const;

/** Lo que manda el navegador desde la propia consola (fetch con JSON, mismo origen). */
const DE_LA_CONSOLA = { "content-type": "application/json", "sec-fetch-site": "same-origin" };

async function post(nombre: keyof typeof RUTAS, cuerpo: unknown, cabeceras: Record<string, string> = DE_LA_CONSOLA) {
  const ruta = (await RUTAS[nombre]()) as unknown as { POST: (r: Request) => Promise<Response> };
  const res = await ruta.POST(
    new Request(`https://app.untwice.com/api/startups/consola/${nombre}`, {
      method: "POST",
      headers: cabeceras,
      body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
    }),
  );
  return { status: res.status, cuerpo: (await res.json().catch(() => ({}))) as Record<string, unknown>, cache: res.headers.get("cache-control") };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(DIC);
  estado.usuario = { ...CEO };
  estado.repo = repoEnMemoria(() => Date.now()).repo;
  estado.aperturasDeLaBase = 0;
  estado.enviados = [];
  estado.subs = [];
  estado.precios = {};
  estado.fallaStripe = false;
  estado.busquedas = 0;
  estado.hayMas = false;
  vi.stubEnv("BVSALA_STARTUPS_CONSOLA", "");
  vi.stubEnv("LICENSE_ISSUER_EMAILS", "");
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("con la consola APAGADA no existe nada (fusionar no cambia producción)", () => {
  it("⛔ las cuatro rutas, con todos los métodos, 404 también para el emisor, y la base ni se abre", async () => {
    vi.stubEnv("BVSALA_STARTUPS", "1");
    vi.stubEnv("BVSALA_STARTUPS_EMISORES", CEO.email);
    vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
    for (const nombre of Object.keys(RUTAS) as (keyof typeof RUTAS)[]) {
      const ruta = (await RUTAS[nombre]()) as unknown as Record<string, (r?: Request) => Promise<Response>>;
      for (const metodo of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
        const res = await ruta[metodo]!(new Request("https://app.untwice.com/x", { method: metodo === "GET" ? "GET" : "POST", body: metodo === "GET" ? undefined : "{}" }));
        expect(res.status, `${nombre} ${metodo}`).toBe(404);
      }
    }
    expect(estado.aperturasDeLaBase).toBe(0);
    expect(estado.enviados).toHaveLength(0);
  });

  it("⛔ el formulario público también: 404", async () => {
    vi.stubEnv("BVSALA_STARTUPS", "1");
    const { POST } = await import("./startups/solicitar/route");
    const res = await POST(new Request("https://app.untwice.com/api/startups/solicitar", { method: "POST", body: "{}" }));
    expect(res.status).toBe(404);
    expect(estado.aperturasDeLaBase).toBe(0);
  });
});

describe("encendida: solo el emisor", () => {
  beforeEach(encender);

  it("⛔ sin sesión, quien no es emisor, el emisor sin verificar, un piloto de LICENSE_ISSUER_EMAILS o con el programa apagado: 404", async () => {
    const casos: [string, () => void][] = [
      ["sin sesión", () => (estado.usuario = null)],
      ["cliente", () => (estado.usuario = { ...CEO, id: "44444444-4444-4444-8444-444444444444", email: "cliente@acme.io" })],
      ["sin verificar", () => (estado.usuario = { ...CEO, email_confirmed_at: null })],
      [
        "piloto",
        () => {
          estado.usuario = { ...CEO, email: "piloto@example.com" };
          vi.stubEnv("LICENSE_ISSUER_EMAILS", "piloto@example.com");
        },
      ],
      ["programa apagado", () => vi.stubEnv("BVSALA_STARTUPS", "")],
    ];
    for (const [caso, preparar] of casos) {
      estado.usuario = { ...CEO };
      encender();
      preparar();
      for (const nombre of ["comunidades", "invitaciones", "solicitudes"] as const) {
        const r = await post(nombre, { accion: "crear", nombre: "X", modo: "manual", codigo: "p40" });
        expect(r.status, `${caso} ${nombre}`).toBe(404);
        expect(r.cuerpo).toEqual({ error: "Not found." });
      }
      const exp = (await RUTAS.exportar()) as unknown as { GET: () => Promise<Response> };
      expect((await exp.GET()).status, `${caso} exportar`).toBe(404);
    }
    expect(estado.aperturasDeLaBase).toBe(0);
  });

  it("⛔ los demás métodos son 404 también para el emisor (no 405, ni el 204 con `Allow:` que Next.js da a OPTIONS)", async () => {
    for (const nombre of ["comunidades", "invitaciones", "solicitudes"] as const) {
      const ruta = (await RUTAS[nombre]()) as unknown as Record<string, () => Promise<Response>>;
      for (const metodo of ["GET", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]) expect((await ruta[metodo]!()).status, `${nombre} ${metodo}`).toBe(404);
    }
    const exp = (await RUTAS.exportar()) as unknown as Record<string, () => Promise<Response>>;
    for (const metodo of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) expect((await exp[metodo]!()).status, `exportar ${metodo}`).toBe(404);
    const publica = (await import("./startups/solicitar/route")) as unknown as Record<string, () => Promise<Response>>;
    for (const metodo of ["GET", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]) expect((await publica[metodo]!()).status, `solicitar ${metodo}`).toBe(404);
  });

  it("⛔ solo desde la propia consola: otra web del mismo sitio (un formulario, un text/plain, otro origen) recibe 404 y no se toca nada", async () => {
    const crear = { accion: "crear", nombre: "X", modo: "manual", codigo: "p40" };
    const intentos: Record<string, string>[] = [
      // Un formulario de otro subdominio: text/plain con un cuerpo JSON (sin petición previa de CORS).
      { "content-type": "text/plain", "sec-fetch-site": "same-site" },
      { "content-type": "text/plain;charset=UTF-8", "sec-fetch-site": "same-origin" },
      { "content-type": "application/x-www-form-urlencoded", "sec-fetch-site": "same-origin" },
      { "content-type": "application/json", "sec-fetch-site": "same-site" },
      { "content-type": "application/json", "sec-fetch-site": "cross-site" },
      // Sin Sec-Fetch-Site: el Origin tiene que ser el mismo.
      { "content-type": "application/json", origin: "https://otra.untwice.com" },
      { "content-type": "application/json" },
    ];
    for (const cabeceras of intentos) {
      for (const nombre of ["comunidades", "invitaciones", "solicitudes"] as const) {
        const r = await post(nombre, crear, cabeceras);
        expect(r.status, `${nombre} ${JSON.stringify(cabeceras)}`).toBe(404);
      }
    }
    expect(estado.aperturasDeLaBase).toBe(0);
    expect(await (estado.repo as Repo).comunidades()).toHaveLength(0);
    // Un navegador sin Sec-Fetch-Site, con su Origin: vale.
    expect((await post("comunidades", crear, { "content-type": "application/json; charset=utf-8", origin: "https://app.untwice.com" })).status).toBe(201);
  });

  it("el emisor: crea la comunidad, invita a team+startup01@example.org y el correo SALE solo (dominio de prueba, en diciembre)", async () => {
    const c = await post("comunidades", { accion: "crear", nombre: "Socio privado", modo: "manual", codigo: "p99" });
    expect(c.status).toBe(201);
    expect(c.cache).toBe("no-store");
    const comunidadId = (c.cuerpo.comunidad as { id: string }).id;
    const r = await post("invitaciones", {
      accion: "invitar",
      comunidadId,
      email: "team+startup01@example.org",
      dominio: "example.org",
      empresa: "Example",
      idioma: "es",
    });
    expect(r.status).toBe(201);
    expect((r.cuerpo.envio as { resultado: string }).resultado).toBe("enviada");
    // La respuesta no lleva el vale (solo su id): el enlace solo lo recibe el destinatario.
    expect(JSON.stringify(r.cuerpo)).not.toMatch(/v1\.[A-Za-z0-9_-]{20,}\./);
    expect(estado.enviados).toHaveLength(1);
    expect(estado.enviados[0]!.destinatario).toBe("team+startup01@example.org");
    expect((estado.enviados[0]!.correo as CorreoCompuesto).texto).toContain("https://app.untwice.com/es/dashboard/account?vale=");
    // Invitada en español: el correo, en inglés (decisión del CEO del 12-12-2026); el enlace, en español.
    expect((estado.enviados[0]!.correo as CorreoCompuesto).asunto).toBe("Your free year of UnTwice Cloud Team");
  });

  it("⛔ desde la apertura (14-12-2026) una empresa real recibe su correo YA; y lo que quedó programado el 12-12 sale con «Enviar ahora»", async () => {
    const c = await post("comunidades", { accion: "crear", nombre: "Socio", modo: "manual", codigo: "p40" });
    const comunidadId = (c.cuerpo.comunidad as { id: string }).id;
    // El 12-12 (antes de la apertura) quedó programada…
    const antes = await post("invitaciones", { accion: "invitar", comunidadId, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    expect(antes.cuerpo.envio).toEqual({ resultado: "programada" });
    // …y el 14-12 una nueva sale sola y la programada, al pulsar.
    vi.setSystemTime(Date.parse("2026-12-14T10:00:00Z"));
    const hoy = await post("invitaciones", { accion: "invitar", comunidadId, email: "bo@beta.io", dominio: "beta.io", empresa: "Beta", idioma: "en" });
    expect(hoy).toMatchObject({ status: 201, cuerpo: { envio: { resultado: "enviada" } } });
    expect(estado.enviados.map((e) => e.destinatario)).toEqual(["bo@beta.io"]);
    expect(await post("invitaciones", { accion: "enviar_programadas" })).toMatchObject({ status: 200, cuerpo: { enviadas: 1, fallidas: 0, restantes: 0 } });
    expect(estado.enviados.map((e) => e.destinatario)).toEqual(["bo@beta.io", "ana@acme.io"]);
  });

  it("antes de la apertura (12-12-2026) una empresa real quedaba programada, sin correo; «Enviar ahora» antes de la apertura, 409", async () => {
    const c = await post("comunidades", { accion: "crear", nombre: "Socio", modo: "manual", codigo: "p41" });
    const comunidadId = (c.cuerpo.comunidad as { id: string }).id;
    const r = await post("invitaciones", { accion: "invitar", comunidadId, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    expect(r.cuerpo.envio).toEqual({ resultado: "programada" });
    expect(estado.enviados).toHaveLength(0);
    expect(await post("invitaciones", { accion: "enviar_programadas" })).toMatchObject({ status: 409, cuerpo: { code: "antes_de_la_apertura" } });
  });

  it("los fallos de datos son 400 con su código; lo que no existe, 404; lo que choca, 409", async () => {
    const c = await post("comunidades", { accion: "crear", nombre: "Socio", modo: "manual", codigo: "p42" });
    const comunidadId = (c.cuerpo.comunidad as { id: string }).id;
    expect(await post("comunidades", { accion: "crear", nombre: "Sin código", modo: "manual" })).toMatchObject({ status: 400, cuerpo: { code: "codigo" } });
    expect(await post("invitaciones", { accion: "invitar", comunidadId, email: "x", dominio: "acme.io", empresa: "A" })).toMatchObject({ status: 400, cuerpo: { code: "correo" } });
    expect(await post("invitaciones", { accion: "invitar", comunidadId: "no-es-uuid", email: "a@acme.io", dominio: "acme.io", empresa: "A" })).toMatchObject({ status: 404 });
    await post("invitaciones", { accion: "invitar", comunidadId, email: "a@acme.io", dominio: "acme.io", empresa: "A" });
    expect(await post("invitaciones", { accion: "invitar", comunidadId, email: "b@acme.io", dominio: "acme.io", empresa: "A" })).toMatchObject({ status: 409, cuerpo: { code: "dominio_usado" } });
    expect(await post("invitaciones", { accion: "otra" })).toMatchObject({ status: 400, cuerpo: { code: "accion" } });
    expect(await post("comunidades", { accion: "crear", nombre: "X", modo: "manual", codigo: "p43", dominios: "acme.io, nada" })).toMatchObject({ status: 400, cuerpo: { code: "dominios", invalidos: ["nada"] } });
    // Con una invitación, el código de la comunidad ya no cambia.
    expect(await post("comunidades", { accion: "editar", id: comunidadId, nombre: "Socio", modo: "manual", codigo: "p44" })).toMatchObject({ status: 409, cuerpo: { code: "codigo_fijo" } });
  });

  it("si la base no contesta (0038 sin aplicar), 503 sin detalles", async () => {
    estado.repo = new Proxy(
      {},
      {
        get: () => async () => {
          const { FalloDeBase } = await import("@/lib/startups/datos");
          throw new FalloDeBase("comunidades", "42P01");
        },
      },
    ) as Repo;
    expect(await post("comunidades", { accion: "crear", nombre: "X", modo: "manual", codigo: "p45" })).toMatchObject({ status: 503, cuerpo: { code: "base" } });
  });

  it("exportar: CSV con cabecera, sin caché, y lo que escribió un tercero no se ejecuta como fórmula", async () => {
    vi.setSystemTime(Date.parse("2027-01-04T10:00:00Z"));
    const c = await post("comunidades", { accion: "crear", nombre: "Socio", modo: "manual", codigo: "p01" });
    const comunidadId = (c.cuerpo.comunidad as { id: string }).id;
    await post("invitaciones", { accion: "invitar", comunidadId, email: "a@acme.io", dominio: "acme.io", empresa: '=HYPERLINK("http://x","y")' });
    const { GET } = await import("./startups/consola/exportar/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const csv = await res.text();
    expect(csv.split("\r\n")[0]).toBe(
      "created_on,partner_code,company,domain,email,status,link_sent_on,link_expires_on,vale_id,sends,activation_date,revoked_on,last_error,renewal_status,renews_on,renewal_amount_eur,cancel_requested_on",
    );
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(csv).toContain(",p01,");
    // Ninguna activada: ni se mira Stripe, y las columnas de la renovación van vacías.
    expect(estado.busquedas).toBe(0);
    expect(csv.split("\r\n")[1]).toMatch(/,,,,$/);
  });

  it("exportar: de cada activada, si se renovará (fecha e importe) o cuándo pidió la baja, de UNA lectura de Stripe; si Stripe cae, el fichero sale igual", async () => {
    vi.setSystemTime(Date.parse("2027-01-04T10:00:00Z"));
    const c = await post("comunidades", { accion: "crear", nombre: "Socio", modo: "manual", codigo: "p01" });
    const comunidadId = (c.cuerpo.comunidad as { id: string }).id;
    for (const dominio of ["acme.io", "beta.io", "gamma.io"]) {
      await post("invitaciones", { accion: "invitar", comunidadId, email: `ana@${dominio}`, dominio, empresa: dominio, idioma: "es" });
    }
    const repo = estado.repo as Repo;
    const todas = await repo.invitaciones(10);
    const de = (dominio: string) => todas.find((i) => i.dominio === dominio)!;
    // Acme y Beta, activadas; Gamma sigue enviada (la exportación no escribe: no la marca).
    for (const d of ["acme.io", "beta.io"]) await repo.cambiarInvitacion(de(d).id, { estado: "activada", activada_en: "2027-01-03T10:00:00.000Z" });
    estado.precios = { price_team_csv: precioConTramos({ id: "price_team_csv" }) };
    const linea = { object: "list", data: [{ id: "si", quantity: 10, current_period_end: FIN_DEL_ANO_GRATIS, price: precioDeLaBusqueda({ id: "price_team_csv" }) }] };
    estado.subs = [
      suscripcionDePega({ id: "sub_acme", items: linea, metadata: { programa: "startups", dominio: "acme.io", vale_id: de("acme.io").vale_id } }),
      // Beta: por su dominio, y cancelada en el portal con la facturación flexible.
      canceladaEnElPortal(S("2027-01-03T18:30:00Z"), { id: "sub_beta", items: linea, metadata: { programa: "startups", dominio: "beta.io", vale_id: "manual_OTRO" } }),
      suscripcionDePega({ id: "sub_gamma", items: linea, metadata: { programa: "startups", dominio: "gamma.io", vale_id: de("gamma.io").vale_id } }),
    ];
    const eventosAntes = (await repo.eventos(1000)).length;
    const { GET } = await import("./startups/consola/exportar/route");
    const filaDe = (csv: string, dominio: string) => csv.split("\r\n").find((l) => l.includes(`,ana@${dominio},`))!;

    const csv = await (await GET()).text();
    expect(estado.busquedas).toBe(1);
    expect(filaDe(csv, "acme.io")).toMatch(/,activada,.*,renews,2027-12-13,1290\.00,$/);
    expect(filaDe(csv, "beta.io")).toMatch(/,activada,.*,will_not_renew,,,2027-01-03$/);
    expect(filaDe(csv, "gamma.io")).toMatch(/,enviada,.*,,,,$/);
    // Solo lectura: ni un evento más en la base.
    expect((await repo.eventos(1000)).length).toBe(eventosAntes);

    estado.fallaStripe = true;
    const res = await GET();
    expect(res.status).toBe(200);
    const sinStripe = await res.text();
    expect(filaDe(sinStripe, "acme.io")).toMatch(/,stripe_unavailable,,,$/);
    expect(filaDe(sinStripe, "gamma.io")).toMatch(/,,,,$/);

    // Stripe tiene más de las que se leen y la de Acme no está entre las leídas: «stripe_unavailable», nunca «not_found».
    estado.fallaStripe = false;
    estado.hayMas = true;
    estado.subs = estado.subs.filter((x) => (x as { id: string }).id !== "sub_acme");
    const incompleto = await (await GET()).text();
    expect(filaDe(incompleto, "acme.io")).toMatch(/,stripe_unavailable,,,$/);
    expect(incompleto).not.toContain("not_found");
    expect(filaDe(incompleto, "beta.io")).toMatch(/,will_not_renew,,,2027-01-03$/);
  });
});

describe("el formulario público (/api/startups/solicitar)", () => {
  beforeEach(encender);

  async function solicitud(cuerpo: Record<string, unknown>, ip = "203.0.113.7") {
    const { POST } = await import("./startups/solicitar/route");
    const res = await POST(
      new Request("https://app.untwice.com/api/startups/solicitar", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify(cuerpo),
      }),
    );
    return { status: res.status, cuerpo: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  }

  async function tokenDeUnaComunidad() {
    const c = await post("comunidades", { accion: "crear", nombre: "Socio", modo: "manual", codigo: "p46" });
    const id = (c.cuerpo.comunidad as { id: string }).id;
    const comunidad = await (estado.repo as Repo).comunidad(id);
    return tokenVigente(SECRETO, comunidad!) as string;
  }

  const DATOS = { empresa: "Acme", web: "acme.io", email: "ana@acme.io", nota: "W27", idioma: "en" };

  it("un token que no es de nadie: 404 (lo mismo que sin consola)", async () => {
    expect((await solicitud({ ...DATOS, token: "x".repeat(43) })).status).toBe(404);
    expect((await solicitud({ ...DATOS, token: "../../etc" })).status).toBe(404);
  });

  it("una solicitud buena: 200 y queda en la cola; datos malos: 400 con el motivo", async () => {
    const token = await tokenDeUnaComunidad();
    expect(await solicitud({ ...DATOS, token })).toEqual({ status: 200, cuerpo: { ok: true } });
    expect(await (estado.repo as Repo).solicitudes(10)).toHaveLength(1);
    expect(await solicitud({ ...DATOS, token, web: "beta.io", email: "ana@acme.io" })).toEqual({ status: 400, cuerpo: { code: "dominio_distinto" } });
    expect(estado.enviados).toHaveLength(0);
  });

  it("el campo trampa relleno: «recibida», guardada pero marcada (por si era una persona con un autorrelleno)", async () => {
    const token = await tokenDeUnaComunidad();
    expect(await solicitud({ ...DATOS, token, sol_extra: "+1 555" })).toEqual({ status: 200, cuerpo: { ok: true } });
    expect(await (estado.repo as Repo).solicitudes(10)).toEqual([expect.objectContaining({ dominio: "acme.io", trampa: true, estado: "pendiente" })]);
    // El nombre de antes (`telefono`, que el autorrelleno del navegador toma por un teléfono) ya no significa nada.
    await solicitud({ ...DATOS, token, web: "beta.io", email: "ana@beta.io", telefono: "+1 555" });
    expect((await (estado.repo as Repo).solicitudes(10)).find((s) => s.dominio === "beta.io")).toMatchObject({ trampa: false });
  });

  it("⛔ sin el enlace nadie gasta el cupo de una empresa: tres envíos con un token falso y la de verdad sigue entrando", async () => {
    const token = await tokenDeUnaComunidad();
    for (let i = 0; i < 4; i++) {
      expect((await solicitud({ ...DATOS, token: "x".repeat(43), web: "objetivo.io", email: `u${i}@objetivo.io` }, `192.0.2.${i}`)).status).toBe(404);
    }
    expect(await solicitud({ ...DATOS, token, web: "objetivo.io", email: "ceo@objetivo.io" }, "192.0.2.50")).toEqual({ status: 200, cuerpo: { ok: true } });
  });

  it("el límite: 5 por IP cada 10 minutos, y 3 al día por dominio", async () => {
    const token = await tokenDeUnaComunidad();
    for (let i = 0; i < 5; i++) expect((await solicitud({ ...DATOS, token, web: `d${i}.io`, email: `a@d${i}.io` })).status).toBe(200);
    expect((await solicitud({ ...DATOS, token, web: "d9.io", email: "a@d9.io" })).status).toBe(429);
    for (let i = 0; i < 3; i++) await solicitud({ ...DATOS, token, web: "rep.io", email: `u${i}@rep.io` }, `198.51.100.${i}`);
    expect((await solicitud({ ...DATOS, token, web: "rep.io", email: "u9@rep.io" }, "198.51.100.9")).status).toBe(429);
  });
});
