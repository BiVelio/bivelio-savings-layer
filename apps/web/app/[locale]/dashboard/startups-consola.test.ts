import { readFileSync } from "node:fs";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator, type AbstractIntlMessages } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RAMAS_DEL_CLIENTE, elegirRamas } from "@/i18n/mensajes-cliente";
import type { StartupsEnElRail } from "@/lib/startups/consola";
import type { Repo } from "@/lib/startups/datos";
import type { RenovacionVisible } from "@/lib/startups/renovacion";
import { FIN_DEL_ANO_GRATIS, S, canceladaEnElPortal, precioConTramos, precioDeLaBusqueda, suscripcionDePega } from "@/lib/startups/renovacion-de-pega";
import { repoEnMemoria } from "@/lib/startups/repo-en-memoria";

/**
 * LA CONSOLA DE STARTUPS EN EL PANEL: QUIÉN LA VE Y QUÉ PINTA.
 *
 *  · La sección «UnTwice for Startups» del raíl (Comunidades, Invitaciones,
 *    Solicitudes, Actividad y los enlaces a mano) solo existe para el emisor:
 *    la decide el layout en el servidor con las puertas de esas páginas; para
 *    los demás no está ni en el HTML ni en lo que cruza al cliente.
 *  · El layout de la consola cierra la puerta ANTES de entregar sus textos: un
 *    curioso recibe la 404 sin un solo texto de la consola.
 *  · Cada página: 404 con la consola apagada o para quien no es el emisor.
 *  · Lo que pintan, con la base en memoria, y los componentes de cliente en los
 *    12 idiomas con SOLO las ramas de su tramo (`consola`): si falta un texto,
 *    revienta aquí.
 *  · El formulario público: 404 sin consola o con un token que no es de nadie,
 *    y no nombra a la comunidad.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) => JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages;
const SECRETO = "secreto-de-pega-para-las-pruebas-0123456789";
const CEO = { id: "33333333-3333-4333-8333-333333333333", email: "ceo@example.com", emailConfirmado: true };
const NO_EXISTE = /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/;
const lanzar = (e: Error) => {
  throw e;
};

const estado = vi.hoisted(() => ({
  locale: "en",
  pathname: "/dashboard/startups/consola/invitaciones",
  usuario: null as null | { id: string; email: string; emailConfirmado: boolean },
  repo: null as unknown,
  busquedas: 0,
  /** Lo que devuelve la búsqueda de Stripe de pega, y si falla. */
  subs: [] as unknown[],
  fallaStripe: false,
  /** Los Prices con sus tramos que «tiene» Stripe, y cuántas veces se leen. */
  precios: {} as Record<string, unknown>,
  lecturasDePrecio: 0,
  /** Stripe dice que hay más suscripciones de las que da (y no da por dónde seguir): la lectura se queda incompleta. */
  hayMas: false,
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string | { namespace: string; locale?: string }) =>
    createTranslator({
      locale: estado.locale,
      messages: JSON.parse(readFileSync(new URL(`../../../messages/${estado.locale}.json`, import.meta.url), "utf8")),
      namespace: (typeof ns === "string" ? ns : ns.namespace) as never,
      onError: (e: Error) => {
        throw e;
      },
    }),
  getLocale: async () => estado.locale,
  getMessages: async () => JSON.parse(readFileSync(new URL(`../../../messages/${estado.locale}.json`, import.meta.url), "utf8")),
  setRequestLocale: () => {},
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, className, "aria-current": actual }: { children: ReactNode; href: unknown; className?: string; "aria-current"?: string }) =>
    createElement("a", { href: typeof href === "string" ? href : "#", className, "aria-current": actual }, children),
  usePathname: () => estado.pathname,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: () => {} }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "app.untwice.com", "x-forwarded-proto": "https" }),
}));
vi.mock("@/app/[locale]/dashboard/load", () => ({
  loadDashboard: async () => ({ user: estado.usuario, ctx: { org: null, role: null }, asientos: { usados: null, rotacionEsteMes: false } }),
}));
vi.mock("@/lib/dashboard/sidebar-state", () => ({ getSidebarState: async () => ({ progress: null, members: null, seats: null }) }));
vi.mock("@/lib/startups/datos", async (original) => ({
  ...(await original<typeof import("@/lib/startups/datos")>()),
  repoDeSupabase: () => estado.repo,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ auth: { admin: { getUserById: async () => ({ data: { user: null } }) } } }) }));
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
        estado.lecturasDePrecio++;
        const precio = estado.precios[id];
        if (!precio) throw new Error(`Price de pega desconocido: ${id}`);
        return precio;
      },
    },
  }),
}));

function encender() {
  vi.stubEnv("BVSALA_STARTUPS", "1");
  vi.stubEnv("BVSALA_STARTUPS_CONSOLA", "1");
  vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
  vi.stubEnv("BVSALA_STARTUPS_EMISORES", CEO.email);
  vi.stubEnv("BVSALA_STARTUPS_DOMINIOS_PRUEBA", "example.org");
}

function elementos(arbol: unknown, tipo: unknown): Record<string, unknown>[] {
  const hallados: Record<string, unknown>[] = [];
  const visitar = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(visitar);
    if (!isValidElement(n)) return;
    const el = n as ReactElement<Record<string, unknown>>;
    if (el.type === tipo) hallados.push(el.props);
    visitar(el.props.children);
  };
  visitar(arbol);
  return hallados;
}

/** Pinta un componente de cliente con SOLO las ramas de un tramo, y revienta si falta un texto. */
function pintar(locale: string, tramo: keyof typeof RAMAS_DEL_CLIENTE, el: ReactElement) {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: elegirRamas(mensajesDe(locale), RAMAS_DEL_CLIENTE[tramo]), timeZone: "Europe/Madrid", onError: lanzar } as never,
      el,
    ),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2026-12-12T10:00:00Z"));
  estado.locale = "en";
  estado.pathname = "/dashboard/startups/consola/invitaciones";
  estado.usuario = { ...CEO };
  estado.repo = repoEnMemoria(() => Date.now()).repo;
  estado.busquedas = 0;
  estado.subs = [];
  estado.fallaStripe = false;
  estado.precios = {};
  estado.lecturasDePrecio = 0;
  estado.hayMas = false;
  vi.stubEnv("BVSALA_STARTUPS_CONSOLA", "");
  vi.stubEnv("LICENSE_ISSUER_EMAILS", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("la sección «UnTwice for Startups» del raíl: solo el emisor", () => {
  /** Las cuatro de la consola, en el orden que pidió el CEO: ruta, clave y glifo. */
  const CONSOLA_EN_EL_RAIL = [
    ["/dashboard/startups/consola/comunidades", "startupsCommunities", "network"],
    ["/dashboard/startups/consola/invitaciones", "startupsInvitations", "send"],
    ["/dashboard/startups/consola/solicitudes", "startupsApplications", "inbox"],
    ["/dashboard/startups/consola/actividad", "startupsActivity", "activity"],
  ] as const;
  const MANUAL = "/dashboard/startups";
  const CINCO = [...CONSOLA_EN_EL_RAIL.map(([href]) => href), MANUAL];
  const CLAVES = ["groupStartups", ...CONSOLA_EN_EL_RAIL.map(([, clave]) => clave), "startupsManual"] as const;
  const GLIFOS = ["network", "send", "inbox", "activity", "link"];
  const TODO = { consola: true, enlacesAMano: true };

  type PropsDeEnlace = { href: string; icon?: string; exact?: boolean; siblingHashes?: readonly string[]; children: string };
  const sidebarDe = (loc: string) => (mensajesDe(loc) as unknown as { app: { sidebar: Record<string, string> } }).app.sidebar;

  async function rail(startups?: StartupsEnElRail | null, role: string | null = "owner") {
    const { AppSidebar } = await import("@/app/components/app/AppSidebar");
    const { NavLink } = await import("@/app/components/app/NavLink");
    const arbol = (await AppSidebar({ role, startups })) as ReactElement;
    return {
      arbol,
      enlaces: elementos(arbol, NavLink) as unknown as PropsDeEnlace[],
      cabeceras: elementos(arbol, "div")
        .filter((p) => p.className === "app-nav-sep")
        .map((p) => p.children),
    };
  }

  /** Las etiquetas y cabeceras que de verdad se pintan, leídas del HTML. */
  function rotulosDelHtml(html: string): string[] {
    const de = (re: RegExp) => [...html.matchAll(re)].map((m) => m[1]!.replace(/&amp;/g, "&").replace(/&#x27;/g, "'"));
    return [...de(/<span class="app-nav-label">([^<]*)<\/span>/g), ...de(/<div class="app-nav-sep"[^>]*>([^<]*)<\/div>/g)];
  }

  it("el emisor con la consola: la cabecera y las cinco entradas al final, en el orden pedido y con sus glifos", async () => {
    const { ICONS } = await import("@/app/components/icons");
    for (const rol of ["owner", "member", null]) {
      const { enlaces, cabeceras } = await rail(TODO, rol);
      expect(cabeceras.at(-1), String(rol)).toBe("UnTwice for Startups");
      const ultimas = enlaces.slice(-5);
      expect(ultimas.map((p) => p.href), String(rol)).toEqual(CINCO);
      expect(ultimas.map((p) => p.children)).toEqual(["Communities", "Invitations", "Applications", "Activity", "Manual link & history"]);
      expect(ultimas.map((p) => p.icon)).toEqual(GLIFOS);
      for (const p of ultimas) expect(ICONS[p.icon!], p.icon).toBeTypeOf("function");
      // Solo la de los enlaces a mano casa exacta: la consola cuelga de su ruta.
      expect(ultimas.map((p) => Boolean(p.exact))).toEqual([false, false, false, false, true]);
    }
  });

  it("con la consola apagada, el emisor sigue teniendo la de los enlaces a mano, sola en su sección", async () => {
    const { enlaces, cabeceras } = await rail({ consola: false, enlacesAMano: true });
    expect(cabeceras.at(-1)).toBe("UnTwice for Startups");
    expect(enlaces.map((p) => p.href).filter((h) => h.startsWith(MANUAL))).toEqual([MANUAL]);
    expect(enlaces.at(-1)).toMatchObject({ href: MANUAL, icon: "link", exact: true });
  });

  it.each(LOCALES)("⛔ %s: para cualquier otro no hay sección: ni en lo que cruza al cliente ni en el HTML", async (loc) => {
    estado.locale = loc;
    const m = sidebarDe(loc);
    const suyos = CLAVES.map((c) => m[c]!);
    // El control: al emisor sí se le pintan, así que el test sabe leerlos.
    const delEmisor = rotulosDelHtml(renderToStaticMarkup((await rail(TODO)).arbol));
    for (const r of suyos) expect(delEmisor, r).toContain(r);
    for (const startups of [undefined, null, { consola: false, enlacesAMano: false }]) {
      const { arbol, enlaces, cabeceras } = await rail(startups);
      // Las props de cada NavLink son lo que la carga RSC lleva al navegador.
      expect(enlaces.map((p) => p.href).filter((h) => h.startsWith(MANUAL))).toEqual([]);
      expect(enlaces.map((p) => p.icon).filter((i) => GLIFOS.includes(i!))).toEqual([]);
      expect(enlaces.some((p) => p.exact)).toBe(false);
      expect(cabeceras).not.toContain(m.groupStartups);
      const html = renderToStaticMarkup(arbol);
      expect(html).not.toMatch(/\/dashboard\/startups|consola/);
      const rotulos = rotulosDelHtml(html);
      expect(rotulos.length).toBeGreaterThan(0);
      for (const r of suyos) expect(rotulos, r).not.toContain(r);
    }
  });

  it("encendida la de la página en la que se está, y solo ella (la de los enlaces a mano, no en la consola)", async () => {
    for (const pagina of CINCO) {
      estado.pathname = pagina;
      const html = renderToStaticMarkup((await rail(TODO)).arbol);
      const encendidas = [...html.matchAll(/<a href="([^"]+)" class="app-nav-item on" aria-current="page"/g)].map((x) => x[1]);
      expect(encendidas, pagina).toEqual([pagina]);
    }
    // Y la función pura, con las props que el raíl pasa de verdad.
    const { isNavLinkActive } = await import("@/app/components/app/NavLink");
    const { enlaces } = await rail(TODO);
    const seccion = enlaces.slice(-5);
    for (const pathname of [...CINCO, "/dashboard/startups/consola", "/dashboard/account", "/dashboard"]) {
      const luces = seccion.filter((p) => isNavLinkActive({ pathname, hash: "", href: p.href, exact: p.exact, siblingHashes: p.siblingHashes })).map((p) => p.href);
      expect(luces, pathname).toEqual(CINCO.includes(pathname) ? [pathname] : []);
    }
  });

  it("lo decide el layout en el SERVIDOR: `startupsEnElRail(user)`, y nada del programa en el código del cliente", () => {
    const fuente = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
    expect(fuente).toMatch(/<AppSidebar role=\{ctx\.role\} unknownOrg=\{orgFallo\} startups=\{startupsEnElRail\(user\)\} \/>/);
    expect(fuente).toContain('import { startupsEnElRail } from "@/lib/startups/consola";');
    // El raíl es de servidor: su catálogo (rutas y claves) no se descarga.
    const raiz = new URL("../../components/", import.meta.url);
    expect(readFileSync(new URL("app/AppSidebar.tsx", raiz), "utf8")).not.toMatch(/^\s*["']use client["']/m);
    // Lo que sí viaja a todos (NavLink, su almacén del ancla y el mapa de glifos) no nombra el programa.
    for (const cliente of ["app/NavLink.tsx", "app/nav-hash.ts", "icons.tsx"]) {
      expect(readFileSync(new URL(cliente, raiz), "utf8"), cliente).not.toMatch(/\/dashboard\/startups|consola/i);
    }
    // Y ningún tramo del cliente lleva los textos del raíl (`app.sidebar`).
    for (const [tramo, ramas] of Object.entries(RAMAS_DEL_CLIENTE)) {
      expect(
        (ramas as readonly string[]).filter((r) => r === "app" || r === "app.sidebar" || r.startsWith("app.sidebar.")),
        tramo,
      ).toEqual([]);
    }
  });

  it("con las MISMAS puertas que las páginas a las que lleva (consola y enlaces a mano)", async () => {
    const { startupsEnElRail } = await import("@/lib/startups/consola");
    const { default: LayoutDeLaConsola } = await import("./startups/consola/layout");
    const { default: PaginaManual } = await import("./startups/page");
    const abre = async (f: () => Promise<unknown>) =>
      f().then(
        () => true,
        (e: Error) => {
          if (NO_EXISTE.test(String(e?.message ?? e))) return false;
          throw e;
        },
      );
    const usuarios = [CEO, { ...CEO, emailConfirmado: false }, { ...CEO, email: "otro@example.com" }, null];
    let vistos = 0;
    for (const programa of [true, false]) {
      for (const consola of [true, false]) {
        for (const usuario of usuarios) {
          vi.unstubAllEnvs();
          vi.stubEnv("BVSALA_STARTUPS", programa ? "1" : "");
          vi.stubEnv("BVSALA_STARTUPS_CONSOLA", consola ? "1" : "");
          vi.stubEnv("BVSALA_STARTUPS_SECRETO", SECRETO);
          vi.stubEnv("BVSALA_STARTUPS_EMISORES", CEO.email);
          estado.usuario = usuario ? { ...usuario } : null;
          const caso = `programa=${programa} consola=${consola} usuario=${usuario?.email ?? "nadie"}/${usuario?.emailConfirmado}`;
          const enElRail = startupsEnElRail(estado.usuario);
          const params = Promise.resolve({ locale: "en" });
          expect(await abre(() => LayoutDeLaConsola({ children: null, params })), caso).toBe(Boolean(enElRail?.consola));
          expect(await abre(() => PaginaManual({ params })), caso).toBe(Boolean(enElRail?.enlacesAMano));
          if (enElRail) vistos++;
        }
      }
    }
    // Solo el emisor verificado con el programa encendido: con la consola y sin ella.
    expect(vistos).toBe(2);
  });

  it.each(LOCALES)("%s: la cabecera es el nombre y las cuatro de la consola dicen lo mismo que sus pestañas", async (loc) => {
    estado.locale = loc;
    const m = sidebarDe(loc);
    const pestanas = (mensajesDe(loc) as unknown as { startupsConsola: { tabs: Record<string, string> } }).startupsConsola.tabs;
    // Pintado en su idioma (el `getTranslations` de pega revienta si falta un texto).
    const { enlaces, cabeceras } = await rail(TODO);
    expect(cabeceras.at(-1)).toBe("UnTwice for Startups");
    expect(enlaces.slice(-5).map((p) => p.children)).toEqual([pestanas.communities, pestanas.invitations, pestanas.applications, pestanas.activity, m.startupsManual]);
    expect(m.startupsManual!.length).toBeGreaterThan(0);
    expect(m.startupsManual!.length).toBeLessThanOrEqual(28);
    // La entrada única de antes ya no existe.
    expect(m).not.toHaveProperty("startups");
  });

  it("las cuatro de la consola son exactamente las páginas de sus pestañas", async () => {
    const { PAGINAS_DE_LA_CONSOLA } = await import("./startups/consola/_consola/PestanasDeLaConsola");
    expect(CONSOLA_EN_EL_RAIL.map(([href]) => href as string).sort()).toEqual(PAGINAS_DE_LA_CONSOLA.map((p) => p.href as string).sort());
  });

  it("el README cuenta la sección nueva, no la entrada única de antes", () => {
    // Desde el bloque de la consola hasta la siguiente sección `## `.
    const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
    const desde = readme.indexOf("- **Pages**: `/<l>/dashboard/startups/consola/");
    expect(desde).toBeGreaterThan(-1);
    const paginas = readme.slice(desde, readme.indexOf("\n- **", desde + 1)).replace(/\s+/g, " ");
    expect(paginas).toContain("issuer-only rail section «UnTwice for Startups»: the four console pages plus the manual link page");
    expect(paginas).toContain("`startupsEnElRail(user)`");
    // Con la consola apagada el emisor conserva la de los enlaces a mano.
    expect(paginas).toContain("**stays when the console is off**");
    expect(readme.replace(/\s+/g, " ")).toContain("the issuer's rail section keeps only the manual link item");
    expect(readme).not.toMatch(/rail entry «Startups»|no menu entry/);
  });
});

describe("el layout de la consola cierra la puerta ANTES de entregar sus textos", () => {
  async function layout() {
    const { default: Layout } = await import("./startups/consola/layout");
    return Layout({ children: createElement("p", null, "hijo"), params: Promise.resolve({ locale: "en" }) });
  }

  it("⛔ apagada, para quien no es emisor o sin verificar: 404", async () => {
    vi.stubEnv("BVSALA_STARTUPS", "1");
    vi.stubEnv("BVSALA_STARTUPS_EMISORES", CEO.email);
    await expect(layout()).rejects.toThrow(NO_EXISTE);
    encender();
    estado.usuario = { ...CEO, email: "cliente@acme.io" };
    await expect(layout()).rejects.toThrow(NO_EXISTE);
    estado.usuario = { ...CEO, emailConfirmado: false };
    await expect(layout()).rejects.toThrow(NO_EXISTE);
    estado.usuario = null;
    await expect(layout()).rejects.toThrow(NO_EXISTE);
  });

  it("el emisor: su propio tramo de textos (`consola`), que el panel de los demás no lleva", async () => {
    encender();
    const { MensajesCliente } = await import("@/i18n/MensajesCliente");
    const el = (await layout()) as ReactElement<{ tramo: string }>;
    expect(el.type).toBe(MensajesCliente);
    expect(el.props.tramo).toBe("consola");
    expect(RAMAS_DEL_CLIENTE.panel).not.toContain("startupsConsola");
    expect(RAMAS_DEL_CLIENTE.consola).toContain("startupsConsola");
  });
});

describe("las cuatro páginas", () => {
  const PAGINAS = {
    invitaciones: () => import("./startups/consola/invitaciones/page"),
    solicitudes: () => import("./startups/consola/solicitudes/page"),
    comunidades: () => import("./startups/consola/comunidades/page"),
    actividad: () => import("./startups/consola/actividad/page"),
  };
  const abrir = async (p: keyof typeof PAGINAS) => (await PAGINAS[p]()).default({ params: Promise.resolve({ locale: estado.locale }) });

  it("⛔ 404 con la consola apagada (también el emisor) y para quien no es emisor", async () => {
    vi.stubEnv("BVSALA_STARTUPS", "1");
    vi.stubEnv("BVSALA_STARTUPS_EMISORES", CEO.email);
    for (const p of Object.keys(PAGINAS) as (keyof typeof PAGINAS)[]) await expect(abrir(p), p).rejects.toThrow(NO_EXISTE);
    encender();
    estado.usuario = { ...CEO, email: "otro@example.com" };
    for (const p of Object.keys(PAGINAS) as (keyof typeof PAGINAS)[]) await expect(abrir(p), p).rejects.toThrow(NO_EXISTE);
  });

  it("invitaciones: el formulario con las comunidades activas, la lista y el aviso de D8 (en diciembre)", async () => {
    encender();
    const { crearComunidad, pausarComunidad } = await import("@/lib/startups/comunidades");
    const { invitar } = await import("@/lib/startups/acciones");
    const cx = { repo: estado.repo as Repo, enviar: async () => ({ ok: true as const }), ahora: () => Date.now(), entorno: process.env, origen: "https://app.untwice.com", esperar: async () => {}, emisorVigente: async () => true };
    const a = await crearComunidad(cx, CEO.id, { nombre: "Activa", modo: "manual", codigo: "p01" });
    const b = await crearComunidad(cx, CEO.id, { nombre: "En pausa", modo: "manual", codigo: "p02" });
    if (!a.ok || !b.ok) throw new Error("no");
    await pausarComunidad(cx, CEO.id, b.comunidad.id, false);
    await invitar(cx, CEO.id, { comunidadId: a.comunidad.id, email: "team+startup01@example.org", dominio: "example.org", empresa: "Example", idioma: "es" });
    await invitar(cx, CEO.id, { comunidadId: a.comunidad.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });

    const arbol = await abrir("invitaciones");
    const { InvitarStartup } = await import("./startups/consola/_consola/InvitarStartup");
    const { ListaDeInvitaciones } = await import("./startups/consola/_consola/ListaDeInvitaciones");
    const { AvisoD8 } = await import("./startups/consola/_consola/AvisoD8");
    expect(elementos(arbol, InvitarStartup)[0]).toMatchObject({ comunidades: [{ id: a.comunidad.id, etiqueta: "p01 · Activa" }], maxLote: 50 });
    const filas = elementos(arbol, ListaDeInvitaciones)[0]!.filas as { email: string; estado: string; comunidad: string }[];
    expect(filas.map((f) => [f.email, f.estado]).sort()).toEqual([
      ["ana@acme.io", "programada"],
      ["team+startup01@example.org", "enviada"],
    ]);
    expect(elementos(arbol, AvisoD8)[0]).toEqual({ antes: true, dominiosDePrueba: ["example.org"], programadas: 1, porPulsacion: 50 });
    // Hay una enviada: se miró en Stripe (solo lectura).
    expect(estado.busquedas).toBe(1);
  });

  /** Tres empresas invitadas y enviadas en enero (después de la apertura), con su vale. */
  async function tresEnviadas() {
    vi.setSystemTime(Date.parse("2027-01-04T10:00:00Z"));
    encender();
    const { crearComunidad } = await import("@/lib/startups/comunidades");
    const { invitar } = await import("@/lib/startups/acciones");
    const repo = estado.repo as Repo;
    const cx = { repo, enviar: async () => ({ ok: true as const }), ahora: () => Date.now(), entorno: process.env, origen: "https://app.untwice.com", esperar: async () => {}, emisorVigente: async () => true };
    const c = await crearComunidad(cx, CEO.id, { nombre: "Socio", modo: "manual", codigo: "p01" });
    if (!c.ok) throw new Error("no");
    for (const [empresa, dominio] of [["Acme", "acme.io"], ["Beta", "beta.io"], ["Gamma", "gamma.io"]] as const) {
      await invitar(cx, CEO.id, { comunidadId: c.comunidad.id, email: `ana@${dominio}`, dominio, empresa, idioma: "es" });
    }
    const todas = await repo.invitaciones(10);
    const de = (dominio: string) => todas.find((i) => i.dominio === dominio)!;
    expect(todas.map((i) => i.estado)).toEqual(["enviada", "enviada", "enviada"]);
    return { repo, acme: de("acme.io"), beta: de("beta.io"), gamma: de("gamma.io") };
  }

  it("invitaciones: de cada activada, si se renovará (de UNA búsqueda en Stripe), y el resumen de las renovaciones arriba", async () => {
    estado.locale = "es";
    const { repo, acme, beta, gamma } = await tresEnviadas();
    // Acme y Gamma ya estaban activadas; Beta se activa al abrir la página, por su dominio (pagó con otro vale).
    for (const i of [acme, gamma]) await repo.cambiarInvitacion(i.id, { estado: "activada", activada_en: "2027-01-03T10:00:00.000Z" });
    const precio = "price_team_de_la_pagina";
    estado.precios = { [precio]: precioConTramos({ id: precio }) };
    const linea = { object: "list", data: [{ id: "si", quantity: 10, current_period_end: FIN_DEL_ANO_GRATIS, price: precioDeLaBusqueda({ id: precio }) }] };
    const meta = (dominio: string, vale: string | null) => ({ programa: "startups", socio: "p01", dominio, vale_id: vale });
    estado.subs = [
      suscripcionDePega({ id: "sub_acme", items: linea, metadata: meta("acme.io", acme.vale_id) }),
      canceladaEnElPortal(S("2027-01-03T18:30:00Z"), { id: "sub_beta", items: linea, metadata: meta("beta.io", "consola_OTROVALEOTROVALEOTROVA") }),
      suscripcionDePega({ id: "sub_gamma", status: "canceled", ended_at: S("2027-01-02T10:00:00Z"), items: linea, metadata: meta("gamma.io", gamma.vale_id) }),
    ];
    const eventosAntes = (await repo.eventos(1000)).length;

    const arbol = await abrir("invitaciones");
    const { ListaDeInvitaciones } = await import("./startups/consola/_consola/ListaDeInvitaciones");
    const props = elementos(arbol, ListaDeInvitaciones)[0] as {
      filas: { email: string; estado: string; renovacion: RenovacionVisible | null }[];
      stripeSinLeer: boolean;
      resumen: unknown;
    };
    const fila = (email: string) => props.filas.find((f) => f.email === email)!;
    const { formatearPrecio } = await import("@/lib/format/precio");
    const cuota = formatearPrecio("es", { amount: 129_000, currency: "eur" });

    // UNA búsqueda para todo (activar y renovar) y UNA lectura del Price de Team.
    expect(estado.busquedas).toBe(1);
    expect(estado.lecturasDePrecio).toBe(1);
    expect(props.stripeSinLeer).toBe(false);
    expect(fila("ana@acme.io").renovacion).toEqual({ estado: "renews", fecha: "13 dic 2027", pedidaEl: "", importe: cuota, estadoEnStripe: "trialing" });
    expect(fila("ana@beta.io")).toMatchObject({
      estado: "activada",
      renovacion: { estado: "will_not_renew", pedidaEl: "3 ene 2027", fecha: "13 dic 2027", importe: "" },
    });
    expect(fila("ana@gamma.io").renovacion).toMatchObject({ estado: "ended", fecha: "2 ene 2027" });
    expect(props.resumen).toEqual({ seRenovaran: 1, importe: cuota, sinImporte: 0, noSeRenovaran: 1, cobroPendiente: 0, tope: null });

    // Lo que ve quien administra, en español.
    const html = pintar("es", "consola", createElement(ListaDeInvitaciones, props as never)).replace(/\u00a0/g, " ");
    const plano = cuota.replace(/\u00a0/g, " ");
    // El resumen, en trozos: si la línea se parte, ninguno empieza por «·» (el separador lo pone el CSS detrás de cada uno).
    expect(html).toContain(`<p class="stc-renovaciones-cifras"><span>Renovaciones previstas: 1 empresa</span><span>${plano}</span><span>No se renovarán: 1</span></p>`);
    expect(html).not.toMatch(/<span>\s*·/);
    expect(html).toContain("Un cambio de hace un momento puede tardar hasta un minuto en verse.");
    expect(html).not.toContain("Stripe tiene más");
    expect(html).toContain(`Se renovará el 13 dic 2027 · ${plano}`);
    expect(html).toContain("No se renovará · canceló el 3 ene 2027");
    expect(html).toContain("Terminada el 2 ene 2027");
    expect(html).not.toContain("Cobro pendiente");
    expect(html).not.toMatch(/\bYC\b/);

    // Nada nuevo en la base: solo el «activada» de Beta, que ya existía (ningún tipo de evento nuevo).
    const despues = await repo.eventos(1000);
    // `eventos` da los más nuevos primero.
    expect(despues.slice(0, despues.length - eventosAntes).map((e) => e.accion)).toEqual(["activada"]);
  });

  it("⛔ con las escrituras en pausa: abrir invitaciones no anota la activación ni un evento, la lista se pinta igual, y al quitarla se anota", async () => {
    const { repo, beta } = await tresEnviadas();
    estado.subs = [suscripcionDePega({ id: "sub_beta", metadata: { programa: "startups", dominio: "beta.io", vale_id: beta.vale_id } })];
    const antes = { invitaciones: await repo.invitaciones(10), eventos: await repo.eventos(1000) };
    const { ListaDeInvitaciones } = await import("./startups/consola/_consola/ListaDeInvitaciones");
    const listaDe = async () =>
      elementos(await abrir("invitaciones"), ListaDeInvitaciones)[0] as { filas: { email: string; estado: string }[]; stripeSinLeer: boolean; activacionesSinGuardar: boolean };

    vi.stubEnv("BVSALA_SOLO_LECTURA", "1");
    const enPausa = await listaDe();
    expect({ invitaciones: await repo.invitaciones(10), eventos: await repo.eventos(1000) }).toEqual(antes);
    expect(enPausa.filas.map((f) => f.estado)).toEqual(["enviada", "enviada", "enviada"]);
    expect(enPausa).toMatchObject({ stripeSinLeer: false, activacionesSinGuardar: false });

    // El control: la misma invitación, sin pausa, sí se anota.
    vi.stubEnv("BVSALA_SOLO_LECTURA", "");
    expect((await listaDe()).filas.find((f) => f.email === "ana@beta.io")!.estado).toBe("activada");
    expect((await repo.eventos(1000)).length).toBe(antes.eventos.length + 1);
  });

  it("⛔ si Stripe no contesta: la lista se pinta igual, cada activada lo dice con una nota discreta y no hay resumen", async () => {
    estado.locale = "es";
    const { repo, acme } = await tresEnviadas();
    await repo.cambiarInvitacion(acme.id, { estado: "activada", activada_en: "2027-01-03T10:00:00.000Z" });
    estado.fallaStripe = true;
    const arbol = await abrir("invitaciones");
    const { ListaDeInvitaciones } = await import("./startups/consola/_consola/ListaDeInvitaciones");
    const props = elementos(arbol, ListaDeInvitaciones)[0] as { filas: { email: string; estado: string; renovacion: RenovacionVisible | null }[]; stripeSinLeer: boolean; resumen: unknown };
    expect(estado.busquedas).toBe(1);
    expect(props.stripeSinLeer).toBe(true);
    expect(props.resumen).toBeNull();
    expect(props.filas.find((f) => f.email === "ana@acme.io")!.renovacion).toMatchObject({ estado: "stripe_unavailable", fecha: "", importe: "" });
    // Las enviadas no llevan renovación (solo las activadas).
    expect(props.filas.filter((f) => f.estado === "enviada").every((f) => f.renovacion === null)).toBe(true);
    const html = pintar("es", "consola", createElement(ListaDeInvitaciones, props as never));
    expect(html).toContain("No se ha podido leer Stripe");
    expect(html).not.toContain("Renovaciones previstas");
  });

  it("⛔ si Stripe contesta pero la base falla al marcar una activada: no se culpa a Stripe y lo leído (cada fila y el resumen) se enseña", async () => {
    estado.locale = "es";
    const { repo, acme, beta } = await tresEnviadas();
    await repo.cambiarInvitacion(acme.id, { estado: "activada", activada_en: "2027-01-03T10:00:00.000Z" });
    const precio = "price_team_de_la_pagina";
    estado.precios = { [precio]: precioConTramos({ id: precio }) };
    const linea = { object: "list", data: [{ id: "si", quantity: 10, current_period_end: FIN_DEL_ANO_GRATIS, price: precioDeLaBusqueda({ id: precio }) }] };
    estado.subs = [
      suscripcionDePega({ id: "sub_acme", items: linea, metadata: { programa: "startups", dominio: "acme.io", vale_id: acme.vale_id } }),
      suscripcionDePega({ id: "sub_beta", items: linea, metadata: { programa: "startups", dominio: "beta.io", vale_id: beta.vale_id } }),
    ];
    // Marcar Beta como «activada» falla en la base.
    const { FalloDeBase } = await import("@/lib/startups/datos");
    vi.spyOn(repo, "cambiarInvitacion").mockRejectedValue(new FalloDeBase("cambiarInvitacion", null));
    const arbol = await abrir("invitaciones");
    const { ListaDeInvitaciones } = await import("./startups/consola/_consola/ListaDeInvitaciones");
    const props = elementos(arbol, ListaDeInvitaciones)[0] as {
      filas: { email: string; estado: string; renovacion: RenovacionVisible | null }[];
      stripeSinLeer: boolean;
      activacionesSinGuardar: boolean;
      resumen: { seRenovaran: number } | null;
    };
    expect(estado.busquedas).toBe(1);
    expect(props.stripeSinLeer).toBe(false);
    expect(props.activacionesSinGuardar).toBe(true);
    expect(props.filas.find((f) => f.email === "ana@acme.io")!.renovacion).toMatchObject({ estado: "renews", fecha: "13 dic 2027" });
    // Beta sigue «enviada» en esta carga (la base no la guardó): sin renovación, y fuera del resumen.
    expect(props.filas.find((f) => f.email === "ana@beta.io")).toMatchObject({ estado: "enviada", renovacion: null });
    expect(props.resumen).toMatchObject({ seRenovaran: 1, tope: null });
    const html = pintar("es", "consola", createElement(ListaDeInvitaciones, props as never));
    expect(html).toContain("no se han podido guardar todas las activaciones");
    expect(html).not.toContain("no se han podido mirar las activaciones en Stripe");
    expect(html).toContain("Renovaciones previstas: 1 empresa");
  });

  it("⛔ si Stripe tiene más suscripciones del programa de las que se leen: una activada que no está entre las leídas NO dice «No aparece», y el resumen avisa", async () => {
    estado.locale = "es";
    const { repo, acme, gamma } = await tresEnviadas();
    for (const i of [acme, gamma]) await repo.cambiarInvitacion(i.id, { estado: "activada", activada_en: "2027-01-03T10:00:00.000Z" });
    estado.hayMas = true;
    estado.subs = [suscripcionDePega({ id: "sub_acme", metadata: { programa: "startups", dominio: "acme.io", vale_id: acme.vale_id } })];
    const arbol = await abrir("invitaciones");
    const { ListaDeInvitaciones } = await import("./startups/consola/_consola/ListaDeInvitaciones");
    const props = elementos(arbol, ListaDeInvitaciones)[0] as {
      filas: { email: string; renovacion: RenovacionVisible | null }[];
      stripeSinLeer: boolean;
      resumen: { tope: number | null } | null;
    };
    expect(props.stripeSinLeer).toBe(false);
    expect(props.filas.find((f) => f.email === "ana@acme.io")!.renovacion).toMatchObject({ estado: "renews" });
    expect(props.filas.find((f) => f.email === "ana@gamma.io")!.renovacion).toMatchObject({ estado: "stripe_unavailable" });
    expect(props.resumen).toMatchObject({ tope: 500 });
    const html = pintar("es", "consola", createElement(ListaDeInvitaciones, props as never));
    expect(html).toContain("Solo se muestran las primeras 500 suscripciones: Stripe tiene más.");
    expect(html).not.toContain("No aparece en Stripe");
  });

  it("sin nada enviado ni activado, Stripe ni se mira (el coste: cero búsquedas)", async () => {
    encender();
    const { crearComunidad } = await import("@/lib/startups/comunidades");
    const { invitar } = await import("@/lib/startups/acciones");
    const cx = { repo: estado.repo as Repo, enviar: async () => ({ ok: true as const }), ahora: () => Date.now(), entorno: process.env, origen: "https://app.untwice.com", esperar: async () => {}, emisorVigente: async () => true };
    const c = await crearComunidad(cx, CEO.id, { nombre: "Socio", modo: "manual", codigo: "p01" });
    if (!c.ok) throw new Error("no");
    // El 12-12-2026, antes de la apertura (14-12), una empresa real quedaba programada.
    await invitar(cx, CEO.id, { comunidadId: c.comunidad.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    const arbol = await abrir("invitaciones");
    const { ListaDeInvitaciones } = await import("./startups/consola/_consola/ListaDeInvitaciones");
    const props = elementos(arbol, ListaDeInvitaciones)[0] as { filas: { estado: string; renovacion: unknown }[]; resumen: unknown };
    expect(props.filas.map((f) => [f.estado, f.renovacion])).toEqual([["programada", null]]);
    expect(props.resumen).toBeNull();
    expect(estado.busquedas).toBe(0);
  });

  it("comunidades: el enlace privado se enseña (derivado, en app.untwice.com) y no lleva el nombre; el código se corrige solo sin invitaciones", async () => {
    encender();
    const { crearComunidad } = await import("@/lib/startups/comunidades");
    const { invitar } = await import("@/lib/startups/acciones");
    const cx = { repo: estado.repo as Repo, enviar: async () => ({ ok: true as const }), ahora: () => Date.now(), entorno: process.env, origen: "https://app.untwice.com", esperar: async () => {}, emisorVigente: async () => true };
    const a = await crearComunidad(cx, CEO.id, { nombre: "Socio privado", modo: "auto", dominios: "acme.io", codigo: "p14" });
    await crearComunidad(cx, CEO.id, { nombre: "Solo invitaciones", modo: "solo_invitacion", codigo: "p15" });
    if (!a.ok) throw new Error("no");
    await invitar(cx, CEO.id, { comunidadId: a.comunidad.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    const arbol = await abrir("comunidades");
    const { GestorDeComunidades } = await import("./startups/consola/_consola/GestorDeComunidades");
    const props = elementos(arbol, GestorDeComunidades)[0] as {
      comunidades: { enlace: string | null; nombre: string; modo: string; codigo: string; codigoEditable: boolean }[];
      sinSecreto: boolean;
    };
    expect(props.sinSecreto).toBe(false);
    const [auto, solo] = props.comunidades;
    expect(auto!.enlace).toMatch(/^https:\/\/app\.untwice\.com\/en\/startups\/solicitar\/[A-Za-z0-9_-]{43}$/);
    expect(auto!.enlace).not.toMatch(/socio|privado|p14/i);
    expect(solo!.enlace).toBeNull();
    expect(props.comunidades.map((c) => [c.codigo, c.codigoEditable])).toEqual([
      ["p14", false],
      ["p15", true],
    ]);
  });

  it("solicitudes: los avisos de la cola (otra de la misma empresa, ya invitada, campo trampa)", async () => {
    encender();
    const { crearComunidad } = await import("@/lib/startups/comunidades");
    const { invitar, solicitar } = await import("@/lib/startups/acciones");
    const { tokenVigente } = await import("@/lib/startups/consola");
    const cx = { repo: estado.repo as Repo, enviar: async () => ({ ok: true as const }), ahora: () => Date.now(), entorno: process.env, origen: "https://app.untwice.com", esperar: async () => {}, emisorVigente: async () => true };
    const c = await crearComunidad(cx, CEO.id, { nombre: "Socio", modo: "manual", codigo: "p16" });
    if (!c.ok) throw new Error("no");
    const token = tokenVigente(SECRETO, c.comunidad) as string;
    const pedir = (web: string, email: string, trampa = false) => solicitar(cx, { token, empresa: web, web, email, nota: null, idioma: "en", trampa });
    await pedir("victima.io", "nadie@victima.io");
    await pedir("victima.io", "ceo@victima.io");
    await pedir("beta.io", "ana@beta.io", true);
    await invitar(cx, CEO.id, { comunidadId: c.comunidad.id, email: "ana@gamma.io", dominio: "gamma.io", empresa: "Gamma", idioma: "en" });
    await pedir("eu.gamma.io", "bo@eu.gamma.io");
    const arbol = await abrir("solicitudes");
    const { ColaDeSolicitudes } = await import("./startups/consola/_consola/ColaDeSolicitudes");
    const filas = elementos(arbol, ColaDeSolicitudes)[0]!.filas as { email: string; trampa: boolean; otrasDeLaEmpresa: number; yaInvitada: boolean }[];
    const por = (email: string) => filas.find((f) => f.email === email)!;
    expect(por("nadie@victima.io")).toMatchObject({ otrasDeLaEmpresa: 1, yaInvitada: false, trampa: false });
    expect(por("ceo@victima.io")).toMatchObject({ otrasDeLaEmpresa: 1, yaInvitada: false });
    expect(por("ana@beta.io")).toMatchObject({ trampa: true, otrasDeLaEmpresa: 0 });
    expect(por("bo@eu.gamma.io")).toMatchObject({ yaInvitada: true });
  });

  it("solicitudes y actividad se pintan con la base vacía; con la base caída, el aviso de 0038", async () => {
    encender();
    await expect(abrir("solicitudes")).resolves.toBeTruthy();
    await expect(abrir("actividad")).resolves.toBeTruthy();
    const { FalloDeBase } = await import("@/lib/startups/datos");
    estado.repo = new Proxy({}, { get: () => async () => Promise.reject(new FalloDeBase("x", "42P01")) });
    const { Notice } = await import("@/app/components/ui/Notice");
    for (const p of Object.keys(PAGINAS) as (keyof typeof PAGINAS)[]) {
      const arbol = await abrir(p);
      expect(elementos(arbol, Notice)[0], p).toMatchObject({ tono: "danger", children: expect.stringContaining("0038") });
    }
  });
});

describe("los componentes de la consola, en los 12 idiomas y solo con su tramo", () => {
  const FILAS = (["pendiente", "programada", "enviando", "enviada", "activada", "caducada", "revocada"] as const).map((estadoDeLaFila, i) => ({
    id: `00000000-0000-4000-8000-00000000000${i}`,
    empresa: `Empresa ${i}`,
    dominio: `d${i}.io`,
    email: `a@d${i}.io`,
    comunidad: "p01 · Socio",
    estado: estadoDeLaFila,
    enviada: "12 Dec 2026",
    caduca: "26 Dec 2026",
    activada: "13 Dec 2026",
    renovacion: null as RenovacionVisible | null,
    ultimoError: i === 0 ? "resend_429" : null,
    puedeReenviar: true,
    puedeRevocar: true,
  }));
  /** Una activada por cada señal de la renovación (las fechas e importes, ya formateados en el servidor). */
  const RENOVACIONES: RenovacionVisible[] = (
    [
      ["renews", "13 Dec 2027", "", "€1,290"],
      ["renews", "", "", ""],
      ["will_not_renew", "13 Dec 2027", "13 Dec 2026", ""],
      ["will_not_renew", "13 Dec 2027", "", ""],
      ["paid_will_not_renew", "", "", ""],
      ["auto_cancel", "13 Dec 2027", "", ""],
      ["invoice", "13 Dec 2027", "", ""],
      ["will_pause", "13 Dec 2027", "", ""],
      ["paid", "13 Dec 2028", "", "€1,290"],
      ["paid", "", "", ""],
      ["payment_pending", "", "", ""],
      ["paused", "", "", ""],
      ["ended", "2 Jan 2027", "", ""],
      ["ended", "", "", ""],
      ["other", "", "", ""],
      ["not_found", "", "", ""],
      ["stripe_unavailable", "", "", ""],
    ] as const
  ).map(([estadoDeLaRenovacion, fecha, pedidaEl, importe]) => ({ estado: estadoDeLaRenovacion, fecha, pedidaEl, importe, estadoEnStripe: "algo_nuevo" }));
  const ACTIVADAS = RENOVACIONES.map((renovacion, i) => ({
    ...FILAS[4]!,
    id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`,
    renovacion,
  }));
  const RESUMEN = { seRenovaran: 2, importe: "€2,580", sinImporte: 1, noSeRenovaran: 3, cobroPendiente: 1, tope: 500 };
  /** Lo que React escribe en el HTML de un texto. */
  const enHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

  it.each(LOCALES)("%s", async (loc) => {
    const { InvitarStartup } = await import("./startups/consola/_consola/InvitarStartup");
    const { ListaDeInvitaciones } = await import("./startups/consola/_consola/ListaDeInvitaciones");
    const { ColaDeSolicitudes } = await import("./startups/consola/_consola/ColaDeSolicitudes");
    const { GestorDeComunidades } = await import("./startups/consola/_consola/GestorDeComunidades");
    const { AvisoD8 } = await import("./startups/consola/_consola/AvisoD8");
    const m = (mensajesDe(loc) as { startupsConsola: Record<string, Record<string, string>> }).startupsConsola;

    const invitar = pintar(loc, "consola", createElement(InvitarStartup, { comunidades: [{ id: "c1", etiqueta: "p01 · Socio" }], idiomaPorDefecto: loc, maxLote: 50 }));
    expect(invitar).toContain(m.invite!.title!.replace(/'/g, "&#x27;"));
    expect(invitar).toContain("p01 · Socio");
    expect(pintar(loc, "consola", createElement(InvitarStartup, { comunidades: [], idiomaPorDefecto: loc, maxLote: 50 }))).toContain(
      m.invite!.noCommunities!.replace(/'/g, "&#x27;"),
    );

    const lista = pintar(loc, "consola", createElement(ListaDeInvitaciones, { filas: FILAS, stripeSinLeer: true }));
    for (const e of Object.values(m.status as unknown as Record<string, string>)) expect(lista).toContain(e.replace(/'/g, "&#x27;"));

    // La renovación de cada activada y el resumen, en su idioma (con las etiquetas que ya usa el histórico).
    const conRenovacion = pintar(
      loc,
      "consola",
      createElement(ListaDeInvitaciones, { filas: ACTIVADAS, stripeSinLeer: false, activacionesSinGuardar: true, resumen: RESUMEN }),
    );
    const t = createTranslator({ locale: loc, messages: mensajesDe(loc), namespace: "startupsConsola" as never, onError: lanzar }) as unknown as (k: string, v?: Record<string, unknown>) => string;
    const h = createTranslator({ locale: loc, messages: mensajesDe(loc), namespace: "dashboard.startups.history" as never, onError: lanzar }) as unknown as (
      k: string,
      v?: Record<string, unknown>,
    ) => string;
    const esperados = [
      `${t("renewal.renews", { date: "13 Dec 2027" })} · €1,290`,
      t("renewal.renewsNoDate"),
      t("renewal.willNotRenew", { date: "13 Dec 2026" }),
      t("renewal.willNotRenewEnds", { date: "13 Dec 2027" }),
      t("renewal.willNotRenewNoDate"),
      h("willCancel"),
      h("willBeInvoiced", { date: "13 Dec 2027" }),
      h("willPause"),
      `${t("renewal.paid", { date: "13 Dec 2028" })} · €1,290`,
      t("renewal.paidNoDate"),
      t("renewal.paymentPending"),
      h("statusPaused"),
      t("renewal.ended", { date: "2 Jan 2027" }),
      t("renewal.endedNoDate"),
      h("statusOther", { status: "algo_nuevo" }),
      t("renewal.notFound"),
      t("renewal.unavailable"),
      t("renewal.summary", { count: 2 }),
      t("renewal.summaryNotRenewing", { count: 3 }),
      t("renewal.summaryPending", { count: 1 }),
      h("capped", { max: 500 }),
      t("list.activationsNotSaved"),
      t("renewal.summaryNoAmount", { count: 1 }),
      t("renewal.summaryNote"),
    ];
    for (const e of esperados) expect(conRenovacion, e).toContain(enHtml(e));
    // El resumen, un trozo por cifra (el separador va en el CSS, detrás de cada una).
    expect(conRenovacion).toContain(
      `<p class="stc-renovaciones-cifras"><span>${enHtml(t("renewal.summary", { count: 2 }))}</span><span>€2,580</span><span>${enHtml(t("renewal.summaryNotRenewing", { count: 3 }))}</span><span>${enHtml(t("renewal.summaryPending", { count: 1 }))}</span></p>`,
    );
    // Ni un «YC» en lo que se pinta.
    expect(conRenovacion).not.toMatch(/\bYC\b/);
    expect(pintar(loc, "consola", createElement(ListaDeInvitaciones, { filas: [], stripeSinLeer: false }))).toContain(m.list!.empty!.replace(/'/g, "&#x27;"));

    const cola = pintar(
      loc,
      "consola",
      createElement(ColaDeSolicitudes, {
        filas: [
          { id: "s1", empresa: "Acme", web: "acme.io", dominio: "acme.io", email: "a@acme.io", nota: "W27", comunidad: "p01 · Socio", recibida: "x", estado: "pendiente", motivo: null, trampa: true, otrasDeLaEmpresa: 2, yaInvitada: true },
          { id: "s2", empresa: "Beta", web: "beta.io", dominio: "beta.io", email: "b@beta.io", nota: null, comunidad: "p01 · Socio", recibida: "x", estado: "rechazada", motivo: "No", trampa: false, otrasDeLaEmpresa: 0, yaInvitada: false },
        ],
      }),
    );
    for (const aviso of [m.applications!.alreadyInvited!, m.applications!.trap!]) expect(cola).toContain(aviso.replace(/'/g, "&#x27;"));
    pintar(loc, "consola", createElement(ColaDeSolicitudes, { filas: [] }));
    pintar(
      loc,
      "consola",
      createElement(GestorDeComunidades, {
        comunidades: [
          { id: "c1", codigo: "p01", nombre: "Socio", contacto: "deals@socio.example", modo: "auto", dominios: ["acme.io"], notas: "n", activa: true, enlace: "https://app.untwice.com/en/startups/solicitar/x", desincronizado: false, codigoEditable: false },
          { id: "c2", codigo: "p02", nombre: "Otro", contacto: "", modo: "manual", dominios: [], notas: "", activa: false, enlace: null, desincronizado: true, codigoEditable: true },
          { id: "c3", codigo: "p03", nombre: "Solo", contacto: "", modo: "solo_invitacion", dominios: [], notas: "", activa: true, enlace: null, desincronizado: false, codigoEditable: true },
        ],
        sinSecreto: true,
      }),
    );
    // El código es obligatorio y se dice cuáles están en uso; el enlace se puede mandar al contacto desde el correo del emisor.
    const gestor = pintar(
      loc,
      "consola",
      createElement(GestorDeComunidades, {
        comunidades: [
          { id: "c1", codigo: "p01", nombre: "Socio", contacto: "deals@socio.example", modo: "auto", dominios: ["acme.io"], notas: "", activa: true, enlace: "https://app.untwice.com/en/startups/solicitar/x", desincronizado: false, codigoEditable: false },
        ],
        sinSecreto: false,
      }),
    );
    expect(gestor).toMatch(/required=""/);
    expect(gestor).toContain("p01");
    expect(gestor).toContain('href="mailto:deals%40socio.example?subject=UnTwice%20for%20Startups&amp;body=https%3A%2F%2Fapp.untwice.com%2Fen%2Fstartups%2Fsolicitar%2Fx"');
    const d8 = pintar(loc, "consola", createElement(AvisoD8, { antes: true, dominiosDePrueba: ["example.org"], programadas: 3, porPulsacion: 50 }));
    expect(d8).toContain("example.org");
    // Lo dice claro: nada sale solo, se pulsa desde la apertura, 50 cada vez.
    expect(d8).toContain("50");
    expect(pintar(loc, "consola", createElement(AvisoD8, { antes: true, dominiosDePrueba: [], programadas: 0, porPulsacion: 50 }))).toContain(m.d8!.noTestDomains!.replace(/'/g, "&#x27;"));
    const despues = pintar(loc, "consola", createElement(AvisoD8, { antes: false, dominiosDePrueba: [], programadas: 2, porPulsacion: 50 }));
    expect(despues).toContain(m.d8!.sendNow!.replace(/'/g, "&#x27;"));
    expect(despues).toContain("50");
  });
});

describe("la página de los enlaces a mano (/dashboard/startups) dice que no manda ningún correo", () => {
  async function pagina() {
    const { default: Pagina } = await import("./startups/page");
    return Pagina({ params: Promise.resolve({ locale: "en" }) });
  }

  it("con la consola apagada lo dice sin nombrarla; encendida, además lleva a la consola", async () => {
    const m = (mensajesDe("en") as { startupsConsola: Record<string, string> }).startupsConsola;
    const { CabeceraDePagina } = await import("@/app/components/app/CabeceraDePagina");
    vi.stubEnv("BVSALA_STARTUPS", "1");
    vi.stubEnv("BVSALA_STARTUPS_EMISORES", CEO.email);
    const apagada = await pagina();
    expect(elementos(apagada, "p").map((p) => p.children)).toContain(m.manualNote);
    expect(elementos(apagada, CabeceraDePagina)[0]!.aside).toBeUndefined();
    encender();
    const encendida = await pagina();
    expect(elementos(encendida, "p").map((p) => p.children)).toContain(m.manualNoteConsole);
    const aside = elementos(encendida, CabeceraDePagina)[0]!.aside as ReactElement<{ href: string; children: string }>;
    expect(aside.props.href).toBe("/dashboard/startups/consola/invitaciones");
    expect(aside.props.children).toBe(m.openConsole);
  });

  it("con main fusionado (#689) sigue pintando el histórico del programa debajo del formulario, con la consola encendida o apagada", async () => {
    const { EmisorDeVales } = await import("./components/EmisorDeVales");
    const { HistorialDelPrograma } = await import("./components/HistorialDeStartups");
    vi.stubEnv("BVSALA_STARTUPS", "1");
    vi.stubEnv("BVSALA_STARTUPS_EMISORES", CEO.email);
    for (const conConsola of [false, true]) {
      if (conConsola) encender();
      const arbol = await pagina();
      expect(elementos(arbol, EmisorDeVales), String(conConsola)).toHaveLength(1);
      // El histórico va en su <Suspense> (no se renderiza aquí: leería Stripe).
      expect(elementos(arbol, HistorialDelPrograma), String(conConsola)).toHaveLength(1);
    }
  });
});

describe("el formulario público (/<l>/startups/solicitar/<token>)", () => {
  async function abrir(token: string) {
    const { default: Pagina } = await import("@/app/[locale]/startups/solicitar/[token]/page");
    return Pagina({ params: Promise.resolve({ locale: "en", token }) });
  }

  it("⛔ 404 sin consola, con un token sin forma, de nadie, o de una comunidad en pausa", async () => {
    const { tokenVigente } = await import("@/lib/startups/consola");
    const { crearComunidad, pausarComunidad } = await import("@/lib/startups/comunidades");
    encender();
    const cx = { repo: estado.repo as Repo, enviar: async () => ({ ok: true as const }), ahora: () => Date.now(), entorno: process.env, origen: "https://app.untwice.com", esperar: async () => {}, emisorVigente: async () => true };
    const r = await crearComunidad(cx, CEO.id, { nombre: "Socio privado", modo: "manual", codigo: "p17" });
    if (!r.ok) throw new Error("no");
    const token = tokenVigente(SECRETO, r.comunidad) as string;
    const { FormularioDeSolicitud } = await import("@/app/[locale]/startups/solicitar/[token]/FormularioDeSolicitud");
    const { STARTUPS } = await import("@/lib/billing/startups");
    // Los avisos de la renovación (#688), los de STARTUPS: la página se los pasa al formulario.
    expect(elementos(await abrir(token), FormularioDeSolicitud)[0]).toMatchObject({ token, avisos: STARTUPS.diasDeAviso, hoy: "€0" });
    await expect(abrir("x".repeat(43))).rejects.toThrow(NO_EXISTE);
    await expect(abrir("no-es-un-token")).rejects.toThrow(NO_EXISTE);
    await pausarComunidad(cx, CEO.id, r.comunidad.id, false);
    await expect(abrir(token)).rejects.toThrow(NO_EXISTE);
    await pausarComunidad(cx, CEO.id, r.comunidad.id, true);
    vi.stubEnv("BVSALA_STARTUPS_CONSOLA", "");
    await expect(abrir(token)).rejects.toThrow(NO_EXISTE);
  });

  it.each(LOCALES)("%s: se pinta con su tramo, dice «UnTwice for Startups» y no nombra a nadie", async (loc) => {
    const { FormularioDeSolicitud } = await import("@/app/[locale]/startups/solicitar/[token]/FormularioDeSolicitud");
    const { STARTUPS } = await import("@/lib/billing/startups");
    const html = pintar(loc, "solicitud", createElement(FormularioDeSolicitud, { token: "t".repeat(43), avisos: STARTUPS.diasDeAviso, hoy: "HOY-0" }));
    const m = (mensajesDe(loc) as { startupsSolicitud: Record<string, string> }).startupsSolicitud;
    expect(html).toContain(m.title!.replace(/'/g, "&#x27;"));
    expect(html).toContain(m.submit!.replace(/'/g, "&#x27;"));
    // Antes de pedir, lo mismo que el correo y la Cuenta desde #688: tarjeta, 0 € hoy,
    // renovación automática salvo que se cancele y los avisos de 30 y 7 días.
    const renovacion = m.renewal!.replace("{today}", "HOY-0").replace("{first}", "30").replace("{last}", "7");
    expect(html).toContain(renovacion.replace(/'/g, "&#x27;"));
    expect(m.renewal).toMatch(/12/);
    expect(m.renewal).not.toMatch(/\b(30|7)\b/);
    expect(html).toContain(`href="/${loc}/privacy"`);
    // El token no se pinta, y el campo trampa está fuera de la vista y del tabulador.
    expect(html).not.toContain("t".repeat(43));
    expect(html).toMatch(/class="sol-tarro" aria-hidden="true"/);
    expect(html).toMatch(/id="sol-extra"[^>]*tabindex="-1"|tabindex="-1"[^>]*id="sol-extra"/i);
    // Con un nombre que ningún autorrelleno toma por teléfono, dirección o nombre.
    const trampa = html.match(/<input[^>]*id="sol-extra"[^>]*>/)![0];
    expect(trampa).not.toMatch(/tel|phone|telefono|address|direcc|name="(name|email|organization)"/i);
    expect(trampa).toMatch(/autocomplete="off"/i);
    // Ni se promete compartir los datos con el programa (eso necesitaría texto legal aprobado).
    expect(m.terms).not.toMatch(/programa|program|programme|Programm|programma/i);
  });
});
