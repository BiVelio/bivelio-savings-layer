import { readFileSync } from "node:fs";
import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { locales } from "@/i18n/config";
import { enlaceDeLaInsignia, idiomaDeLaLanding } from "@/lib/startups/insignia";

import type { OrgContext } from "./data";
import { ambitoDeLaInsignia, distintivoDeStartups, enUnTwiceForStartups } from "./distintivo-de-startups";
import { planDeLaBarra } from "./plan-de-pago";

/**
 * EL DISTINTIVO DE UNTWICE FOR STARTUPS SOLO SALE PARA LAS ORGANIZACIONES DEL
 * PROGRAMA, Y SU VENTANA COMPARTE SIN SEGUIR A NADIE (13-12-2026).
 *
 *   · La lectura (pura): suscripción en prueba + Team (organización en `pro`
 *     y Price de Team) + programa aprovisionado. Team pagado, Pro, Gratis,
 *     Enterprise, impago, el cobro en curso, una prueba con un Price de Pro o
 *     desconocido, o el programa sin aprovisionar: píldora de siempre.
 *   · La barra PINTADA (AppTopbar con los mensajes de verdad): con el
 *     distintivo no hay píldora, y sin él la píldora es la de siempre.
 *   · La ventana PINTADA en los 12 idiomas: sin claves que falten, con la
 *     landing de su idioma, los enlaces externos en otra pestaña y diciéndolo,
 *     y sin el resumen de la organización en ningún sitio del HTML.
 */

const PRECIOS = { pro: ["price_pro_m", "price_pro_y"], equipo: ["price_team_m", "price_team_y"] };
const ENCENDIDO = { BVSALA_STARTUPS: "1" };
const SOLO_PORTAL = { STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS: "bpc_123abc" };
const APAGADO = {};
const ORG_ID = "3f2b8c1e-9a4d-4e6f-8b21-5c7d9e0a1b2c";

const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    app: { topbar: { planAria: string } };
    dashboard: { insigniaStartups: Record<string, string> };
    nav: { newTab: string };
  };

const estado = vi.hoisted(() => ({ locale: "es", messages: {} as Record<string, unknown>, pathname: "/dashboard/account" }));
const lanzar = (e: Error) => {
  throw e;
};

vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string | { namespace: string }) =>
    createTranslator({
      locale: estado.locale,
      messages: estado.messages as AbstractIntlMessages,
      namespace: (typeof ns === "string" ? ns : ns.namespace) as never,
      onError: lanzar,
    }),
  getLocale: async () => estado.locale,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, className }: { children: ReactNode; href: unknown; className?: string }) =>
    createElement("a", { className, href: typeof href === "string" ? href : "#destino" }, children),
  usePathname: () => estado.pathname,
}));
// Las piezas de la barra que aquí no se miran.
vi.mock("@/app/components/LocaleSwitcher", () => ({ LocaleSwitcher: () => null }));
vi.mock("@/app/components/app/TourGuide", () => ({ TourGuide: () => null }));
vi.mock("@/app/components/app/CuentaMenu", () => ({ CuentaMenu: () => null }));
vi.mock("@/lib/dashboard/sidebar-state", () => ({ getSidebarState: async () => null }));
// El diálogo, PLANO: el botón, el título, la descripción, el contenido y el pie,
// todo a la vez, para leer la ventana sin navegador (el de verdad solo pinta
// su contenido abierto, y abrirlo necesita `showModal`).
vi.mock("@/vendor/affectui/dialog", () => ({
  Dialog: ({ trigger, title, description, children, footer, className, closeLabel }: Record<string, ReactNode>) =>
    createElement(
      "div",
      { "data-dialogo": className, "data-cerrar": closeLabel },
      trigger,
      createElement("h2", { "data-titulo": "" }, title),
      createElement("p", { "data-descripcion": "" }, description),
      children,
      footer,
    ),
}));

function ctx(o: { plan?: string; status?: string; priceId?: string | null; cancelAtPeriodEnd?: boolean; sinOrg?: boolean } = {}): OrgContext {
  const priceId = "priceId" in o ? (o.priceId ?? null) : "price_team_y";
  return {
    org: o.sinOrg ? null : { name: "Acme Robotics", plan: o.plan ?? "pro" },
    role: "owner",
    seats: 10,
    subscription: o.status
      ? { status: o.status, currentPeriodEnd: "2027-12-13T23:59:59Z", pastDueSince: null, priceId, cancelAtPeriodEnd: o.cancelAtPeriodEnd ?? false }
      : null,
    license: null,
    serviceAccount: null,
  };
}

const DEL_PROGRAMA = ctx({ status: "trialing" });

describe("quién es del programa (la lectura)", () => {
  it("en prueba, en Team (`pro` con Price de Team) y con el programa aprovisionado (encendido o solo con su portal)", () => {
    expect(enUnTwiceForStartups(DEL_PROGRAMA, PRECIOS, ENCENDIDO)).toBe(true);
    expect(enUnTwiceForStartups(DEL_PROGRAMA, PRECIOS, SOLO_PORTAL)).toBe(true);
    // El Price de Team mensual también es Team.
    expect(enUnTwiceForStartups(ctx({ status: "trialing", priceId: "price_team_m" }), PRECIOS, ENCENDIDO)).toBe(true);
  });

  it.each([
    ["Team pagado", ctx({ status: "active" })],
    ["Pro", ctx({ status: "active", priceId: "price_pro_m" })],
    ["en impago", ctx({ status: "past_due" })],
    ["con el cobro en curso", ctx({ plan: "free", status: "incomplete" })],
    ["cancelada", ctx({ plan: "free", status: "canceled" })],
    ["Gratis, sin suscripción", ctx({ plan: "free" })],
    ["Enterprise", ctx({ plan: "enterprise", status: "trialing" })],
    ["en prueba pero la organización aún en `free`", ctx({ plan: "free", status: "trialing" })],
    ["sin organización leída", ctx({ sinOrg: true, status: "trialing" })],
    // Una prueba que no es Team no es del año gratis (siempre Team anual): ni
    // «Pro | for Startups» ni «Plan de pago | for Startups».
    ["en prueba con un Price de Pro", ctx({ status: "trialing", priceId: "price_pro_y" })],
    ["en prueba con un Price que este despliegue no conoce", ctx({ status: "trialing", priceId: "price_otro" })],
    ["en prueba sin Price leído", ctx({ status: "trialing", priceId: null })],
  ])("%s: no", (_, c) => {
    expect(enUnTwiceForStartups(c, PRECIOS, ENCENDIDO)).toBe(false);
    expect(distintivoDeStartups(c, ORG_ID, PRECIOS, ENCENDIDO)).toBeNull();
  });

  it("sin Prices de Team configurados en el despliegue, tampoco", () => {
    expect(enUnTwiceForStartups(DEL_PROGRAMA, { pro: PRECIOS.pro, equipo: [] }, ENCENDIDO)).toBe(false);
  });

  it("sin el programa aprovisionado, ni siquiera en prueba", () => {
    expect(enUnTwiceForStartups(DEL_PROGRAMA, PRECIOS, APAGADO)).toBe(false);
    expect(enUnTwiceForStartups(DEL_PROGRAMA, PRECIOS, { BVSALA_STARTUPS: "0", STRIPE_PORTAL_CONFIGURATION_ID_STARTUPS: "no-es-un-id" })).toBe(false);
    expect(distintivoDeStartups(DEL_PROGRAMA, ORG_ID, PRECIOS, APAGADO)).toBeNull();
  });

  it("lo que recibe la barra: un resumen opaco, si se abre sola y los meses", () => {
    const d = distintivoDeStartups(DEL_PROGRAMA, ORG_ID, PRECIOS, ENCENDIDO)!;
    expect(d.ambito).toMatch(/^[0-9a-f]{16}$/);
    expect(d.ambito).toBe(ambitoDeLaInsignia(ORG_ID));
    expect(JSON.stringify(d)).not.toContain(ORG_ID);
    expect(JSON.stringify(d)).not.toContain(ORG_ID.slice(0, 8));
    expect(d.abrirSola).toBe(true);
    expect(d.meses).toBe(12);
  });

  it("con la renovación cancelada, el distintivo sigue pero la ventana no se abre sola", () => {
    const d = distintivoDeStartups(ctx({ status: "trialing", cancelAtPeriodEnd: true }), ORG_ID, PRECIOS, ENCENDIDO);
    expect(d).not.toBeNull();
    expect(d!.abrirSola).toBe(false);
  });

  it("sin id de organización no hay resumen y la ventana no se abre sola", () => {
    expect(ambitoDeLaInsignia(null)).toBeNull();
    expect(distintivoDeStartups(DEL_PROGRAMA, null, PRECIOS, ENCENDIDO)).toEqual({ ambito: null, abrirSola: false, meses: 12 });
  });

  it("el resumen es estable y distinto por organización", () => {
    expect(ambitoDeLaInsignia(ORG_ID)).toBe(ambitoDeLaInsignia(ORG_ID));
    expect(ambitoDeLaInsignia(ORG_ID)).not.toBe(ambitoDeLaInsignia("00000000-0000-4000-8000-000000000000"));
  });
});

/** Pinta lo que sea con el proveedor de mensajes del cliente (como `MensajesCliente`). */
function conMensajes(loc: string, hijo: ReactElement): string {
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: loc,
      messages: mensajesDe(loc),
      timeZone: "UTC",
      onError: lanzar,
      children: hijo,
    }),
  );
}

async function pintarBarra(loc: string, c: OrgContext, entorno: Record<string, string | undefined>) {
  estado.locale = loc;
  estado.messages = mensajesDe(loc);
  const { AppTopbar } = await import("@/app/components/app/AppTopbar");
  const barra = await AppTopbar({
    email: "ana@acme.test",
    plan: planDeLaBarra(c, PRECIOS),
    orgName: c.org?.name ?? "",
    role: c.role,
    guia: "team",
    ambito: "a1b2c3d4e5f60718",
    startups: distintivoDeStartups(c, ORG_ID, PRECIOS, entorno),
  });
  return conMensajes(loc, barra);
}

describe("la barra pinta el distintivo solo a las organizaciones del programa", () => {
  it("del programa: el distintivo (sello, «Team», «for Startups») y no la píldora", async () => {
    const html = await pintarBarra("es", DEL_PROGRAMA, ENCENDIDO);
    expect(html).toContain('class="uts-distintivo"');
    expect(html).not.toContain('class="app-plan"');
    expect(html).toMatch(/<span class="uts-distintivo-plan" aria-hidden="true">Team<\/span>/);
    expect(html).toContain('<span class="uts-distintivo-programa" aria-hidden="true">for Startups</span>');
    // El nombre accesible: el plan como la píldora, el programa y lo que hace.
    expect(html).toContain('<span class="sr-only">Plan: Team · UnTwice for Startups. Compartir la insignia</span>');
    // Es un botón (el diálogo de verdad le añade aria-haspopup y aria-expanded).
    expect(html).toMatch(/<button type="button" class="uts-distintivo">/);
  });

  it.each([
    ["Team pagado", ctx({ status: "active" }), ENCENDIDO],
    ["Pro", ctx({ status: "active", priceId: "price_pro_m" }), ENCENDIDO],
    ["Gratis", ctx({ plan: "free" }), ENCENDIDO],
    ["en prueba con el programa sin aprovisionar", DEL_PROGRAMA, APAGADO],
    ["en prueba con un Price de Pro", ctx({ status: "trialing", priceId: "price_pro_y" }), ENCENDIDO],
    ["en prueba con un Price desconocido", ctx({ status: "trialing", priceId: "price_otro" }), ENCENDIDO],
  ] as const)("%s: la píldora de siempre, sin distintivo", async (_, c, entorno) => {
    const html = await pintarBarra("es", c, entorno);
    expect(html).toContain('class="app-plan"');
    expect(html).not.toContain("uts-distintivo");
    expect(html).not.toContain("UnTwice for Startups");
    expect(html).not.toContain("for Startups");
  });

  it("el layout se lo pasa a la barra con la lectura de distintivo-de-startups.ts", () => {
    const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
    // Con los MISMOS Prices que la píldora: el distintivo solo dice «Team» cuando ella lo diría.
    expect(layout).toContain("startups={distintivoDeStartups(ctx, orgId, precios)}");
    expect(layout).toContain("plan={planDeLaBarra(ctx, precios)}");
    expect(layout).toContain("const { user, ctx, orgId, orgFallo } = await loadDashboard();");
  });
});

/** Un atributo del HTML, leído como lo lee el navegador (las entidades que escribe React). */
const atributo = (v: string) =>
  v.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** Todos los `href` del HTML, leídos. */
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => atributo(m[1]!));

describe("la ventana, en los 12 idiomas", () => {
  it.each([...locales])("%s: pinta sin claves que falten y comparte la landing de su idioma, sin seguir a nadie", async (loc) => {
    const m = mensajesDe(loc);
    const html = await pintarBarra(loc, DEL_PROGRAMA, ENCENDIDO);
    const t = m.dashboard.insigniaStartups;
    const l = idiomaDeLaLanding(loc);

    // Título, descripción y la insignia con su nombre accesible.
    expect(html).toContain(`<h2 data-titulo="">${t.titulo!.replace(/'/g, "&#x27;")}</h2>`);
    expect(html).toMatch(/<svg class="uts-insignia" viewBox="0 0 480 160" width="480" height="160" role="img" aria-label="[^"]+"/);
    // La del contrato: el texto («UnTwice», «for Startups», «MEMBER») va en trazos, igual en todos los idiomas.
    const insignia = /<svg class="uts-insignia"[\s\S]*?<\/svg>/.exec(html)![0];
    expect(insignia.match(/<path fill="#(?:ffffff|c9d6f7|5ef2a5)" d="M/g)).toHaveLength(3);
    expect(insignia).not.toContain("<text");

    // Lo de la ventana: desde el diálogo (antes está la marca de la barra, que enlaza al panel).
    const ventana = html.slice(html.indexOf("data-dialogo"));
    const todos = hrefs(ventana);
    // El correo: sin destinatario, con el enlace de `utm_medium=correo` de su idioma.
    const correo = todos.find((h) => h.startsWith("mailto:"))!;
    expect(new URLSearchParams(correo.slice("mailto:?".length)).get("body")).toContain(enlaceDeLaInsignia(loc, "correo"));
    // LinkedIn y X, con la landing de su idioma.
    const linkedin = todos.find((h) => h.startsWith("https://www.linkedin.com/"))!;
    expect(new URL(linkedin).searchParams.get("url")).toBe(enlaceDeLaInsignia(loc, "linkedin"));
    const x = todos.find((h) => h.startsWith("https://x.com/"))!;
    expect(new URL(x).searchParams.get("url")).toBe(`https://untwice.com/${l}/startups/?utm_source=insignia&utm_medium=x&utm_campaign=untwice-for-startups`);
    expect(new URL(x).searchParams.get("via")).toBe("UnTwiceDev");
    // El texto que se comparte en X es el del idioma, con los 12 meses.
    expect(new URL(x).searchParams.get("text")).toContain("UnTwice for Startups");
    expect(new URL(x).searchParams.get("text")).toContain("12");

    // Todo lo que enlaza la ventana va a untwice.com, LinkedIn, X o el correo.
    for (const h of todos) expect(h, h).toMatch(/^(?:https:\/\/untwice\.com\/|https:\/\/www\.linkedin\.com\/sharing\/|https:\/\/x\.com\/intent\/post\?|mailto:\?)/);

    // Los externos, en otra pestaña y diciéndolo; el correo, no.
    const externos = [...html.matchAll(/<a [^>]*target="_blank"[^>]*>[\s\S]*?<\/a>/g)].map((a) => a[0]);
    expect(externos.length).toBe(6); // LinkedIn, X y las cuatro descargas
    for (const a of externos) {
      expect(a).toContain('rel="noopener noreferrer"');
      expect(a).toContain(`<span class="sr-only"> ${m.nav.newTab.replace(/'/g, "&#x27;")}</span>`);
    }
    expect(html).not.toMatch(/<a [^>]*href="mailto:[^"]*"[^>]*target=/);
    // Las descargas están en untwice.com (otro origen: sin `download`), así que
    // se abren en otra pestaña: se dice también a la vista, antes de la lista.
    expect(ventana).toContain(`<p class="uts-nota">${t.descargarAyuda!.replace(/'/g, "&#x27;")}</p><ul class="uts-descargas">`);

    // SIN SEGUIMIENTO: ni el resumen de la organización ni su nombre ni su id
    // en ningún enlace (el nombre solo está en la barra, fuera de la ventana).
    expect(ventana).not.toContain(ambitoDeLaInsignia(ORG_ID)!);
    expect(ventana).not.toContain(ORG_ID);
    expect(ventana).not.toContain("Acme");
    expect(todos.join(" ")).not.toMatch(/a1b2c3d4e5f60718|Acme|3f2b8c1e/);
  });

  it("el código para tu web es el del contrato, escapado para leerse como texto", async () => {
    const html = await pintarBarra("fr", DEL_PROGRAMA, ENCENDIDO);
    expect(html).toContain(
      '<pre class="uts-codigo"><code>&lt;a href=&quot;https://untwice.com/fr/startups/?utm_source=insignia&amp;amp;utm_medium=web&amp;amp;utm_campaign=untwice-for-startups&quot;&gt;' +
        '&lt;img src=&quot;https://untwice.com/compartido/startups/insignia-untwice-for-startups.svg&quot; alt=&quot;UnTwice for Startups&quot; width=&quot;240&quot; height=&quot;80&quot;&gt;&lt;/a&gt;</code></pre>',
    );
  });
});

describe("los textos de la insignia", () => {
  it.each([...locales])("%s: hablan del programa, sin cifras de ahorro ni nombres que no tocan", (loc) => {
    const t = mensajesDe(loc).dashboard.insigniaStartups;
    const todo = Object.values(t).join(" ¶ ");
    expect(todo).not.toMatch(/\bYC\b|Y Combinator|Shield|GPOS|Privacy|BV-SALA|[%€$£]/i);
    expect(todo).not.toMatch(/ahorr|saving|estalvi|économ|spar|rispar|poupa|bespar|oszczęd|tasarruf|hemat|tiết kiệm/i);
    for (const k of ["titulo", "texto", "asunto"]) expect(t[k], `${loc} ${k}`).toContain("UnTwice for Startups");
    const texto = createTranslator({ locale: loc, messages: mensajesDe(loc), namespace: "dashboard.insigniaStartups" as never, onError: lanzar }) as unknown as (
      k: string,
      v?: Record<string, unknown>,
    ) => string;
    const frase = texto("texto", { months: 12 });
    expect(frase).toContain("12");
    expect(frase).toContain("UnTwice Cloud Team");
    expect(frase).not.toMatch(/[{}#]/);
    expect(texto("horizontal", { format: "PNG" })).toContain("PNG");
    expect(texto("cuadrada", { format: "SVG" })).toContain("SVG");
  });
});
