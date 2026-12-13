import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { COOKIE_CONSENTIMIENTO, valorDeConsentimiento } from "@/lib/consentimiento/consentimiento";
import { PARAMETROS_QUE_SE_QUEDAN, urlPermiteGoogleAds, urlSinParametrosSobrantes } from "./google-ads";
import { HOST_APP } from "@/lib/hosts/reglas";
import {
  IDS_DE_CLIC,
  alUsarUnEnlace,
  reponerEnlace,
  enlaceConIdsDeClic,
  idsDeClicComoQuery,
  idsDeClicDe,
  idsDeClicDeTexto,
  ponerIdsDeClic,
  sufijoDeIdsDeClic,
  unirIdsDeClic,
} from "./ids-de-clic";
import { CLAVE_DE_IDS_DE_CLIC, idsDeClicRecordados, olvidarIdsDeClic, recordarIdsDeClic, sufijoDeIdsDeClicDelAlta } from "./ids-de-clic-navegador";

/**
 * EL CLIC DEL ANUNCIO LLEGA A LA CONVERSIÓN (migración a app.untwice.com,
 * fase 0). Lo que se fija aquí:
 *  - solo viajan `gclid`, `gbraid` y `wbraid`, con forma de identificador;
 *  - sin ellos, ni un enlace ni el enlace del correo cambian;
 *  - solo se añaden a los enlaces hacia el alta, el acceso y el panel;
 *  - en el dispositivo solo se guardan con «Aceptar» en el aviso de cookies.
 * El callback tiene su prueba: app/auth/callback/ids-de-clic.test.ts.
 */

const O = "https://savings.bivelio.com";
const APP_WEB = fileURLToPath(new URL("../../", import.meta.url));
const leer = (f: string) => readFileSync(`${APP_WEB}${f}`, "utf8");

describe("qué es un identificador de clic", () => {
  it("son los tres de Google Ads, y los tres se quedan en la barra de /signup/success", () => {
    expect(IDS_DE_CLIC).toEqual(["gclid", "gbraid", "wbraid"]);
    for (const id of IDS_DE_CLIC) expect(PARAMETROS_QUE_SE_QUEDAN as readonly string[]).toContain(id);
    const llegada = `${O}/es/signup/success?next=%2Fes%2Fdashboard&gclid=Cj0_a-b.c&gbraid=0AAA&wbraid=1BBB`;
    expect(urlPermiteGoogleAds(llegada)).toBe(true);
    expect(urlSinParametrosSobrantes(llegada)).toBe("/es/signup/success?next=%2Fes%2Fdashboard&gclid=Cj0_a-b.c&gbraid=0AAA&wbraid=1BBB");
  });

  it("de una query salen solo esos tres; todo lo demás se ignora", () => {
    const q = new URLSearchParams("utm_source=google&gclid=Cj0KCQ-abc_123&email=a%40b.co&fbclid=x&gbraid=0AAA&wbraid=1BBB&next=%2Fes&code=secreto&GCLID=MAYUS");
    expect(idsDeClicDe(q)).toEqual({ gclid: "Cj0KCQ-abc_123", gbraid: "0AAA", wbraid: "1BBB" });
    expect(idsDeClicComoQuery(idsDeClicDe(q))).toBe("gclid=Cj0KCQ-abc_123&gbraid=0AAA&wbraid=1BBB");
  });

  it("un valor que no tiene forma de identificador no viaja (ni un correo, ni una ruta, ni uno vacío o enorme)", () => {
    for (const malo of ["a@b.co", "/es/reset-password", "a b", "", "x".repeat(257), "<script>", "a&b", "https://evil.example"]) {
      expect(idsDeClicDe(new URLSearchParams({ gclid: malo })), malo).toEqual({});
    }
    // ⛔ Sin punto: el valor acaba en el `redirect_to` que Supabase coteja con
    // su lista (un `*` no cruza un `.`), y no puede parecer un host a quien
    // clasifica el correo. Los identificadores reales (base64url) no lo llevan.
    for (const conPunto of ["Cj0_a-b.c", "shield.bivelio.com", "app.bivelio.com", "a.b", "."]) {
      for (const id of IDS_DE_CLIC) {
        expect(idsDeClicDe(new URLSearchParams({ [id]: conPunto })), conPunto).toEqual({});
        expect(sufijoDeIdsDeClic({ [id]: conPunto }), conPunto).toBe("");
        expect(enlaceConIdsDeClic("/es/signup", `${O}/es/pricing`, { [id]: conPunto }), conPunto).toBeNull();
      }
    }
    expect(sufijoDeIdsDeClic(idsDeClicDeTexto("?gclid=shield.bivelio.com&gclid=Cj0KCQ_real-1&wbraid=x.y"))).toBe("&gclid=Cj0KCQ_real-1");
    // De uno repetido, el primero válido.
    expect(idsDeClicDe(new URLSearchParams("gclid=a%40b&gclid=bueno&gclid=otro"))).toEqual({ gclid: "bueno" });
    expect(idsDeClicDeTexto(null)).toEqual({});
    expect(idsDeClicDeTexto("?wbraid=w1")).toEqual({ wbraid: "w1" });
  });

  it("unir: mandan los primeros; poner: no pisa lo que el destino ya lleva ni toca otro parámetro", () => {
    expect(unirIdsDeClic({ gclid: "nuevo" }, { gclid: "viejo", gbraid: "g" })).toEqual({ gclid: "nuevo", gbraid: "g" });
    const destino = new URLSearchParams("next=%2Fes%2Fdashboard&gbraid=ya");
    ponerIdsDeClic(destino, { gclid: "c", gbraid: "otro", wbraid: "no vale" });
    expect(destino.toString()).toBe("next=%2Fes%2Fdashboard&gbraid=ya&gclid=c");
    const igual = new URLSearchParams("next=%2Fes%2Fdashboard");
    ponerIdsDeClic(igual, {});
    expect(igual.toString()).toBe("next=%2Fes%2Fdashboard");
  });

  it("el sufijo del enlace del correo: parámetros de primer nivel, o nada", () => {
    expect(sufijoDeIdsDeClic({})).toBe("");
    expect(sufijoDeIdsDeClic({ gclid: "abc" })).toBe("&gclid=abc");
    expect(sufijoDeIdsDeClic({ wbraid: "w", gclid: "c", gbraid: "g" })).toBe("&gclid=c&gbraid=g&wbraid=w");
    const next = encodeURIComponent("/es/dashboard?plan=pro");
    const enlace = new URL(`${O}/auth/callback?next=${next}${sufijoDeIdsDeClic({ gclid: "abc" })}`);
    expect([...enlace.searchParams.keys()]).toEqual(["next", "gclid"]);
    expect(enlace.searchParams.get("next")).toBe("/es/dashboard?plan=pro");
  });
});

describe("los enlaces de las páginas públicas hacia el alta, el acceso y el panel", () => {
  const ids = { gclid: "abc", gbraid: "g1", wbraid: "w1" };
  const pagina = `${O}/es/pricing?gclid=abc`;

  it("los llevan, con y sin idioma, y lo que el enlace ya llevaba no cambia", () => {
    expect(enlaceConIdsDeClic("/es/signup", pagina, { gclid: "abc" })).toBe("/es/signup?gclid=abc");
    expect(enlaceConIdsDeClic("/signup", pagina, ids)).toBe("/signup?gclid=abc&gbraid=g1&wbraid=w1");
    expect(enlaceConIdsDeClic("/de/login", pagina, { gbraid: "g1" })).toBe("/de/login?gbraid=g1");
    expect(enlaceConIdsDeClic("/es/dashboard", pagina, { wbraid: "w1" })).toBe("/es/dashboard?wbraid=w1");
    expect(enlaceConIdsDeClic("/es/dashboard/install#paso-2", pagina, { gclid: "abc" })).toBe("/es/dashboard/install?gclid=abc#paso-2");
    // El `next` con su plan queda byte a byte; el identificador va al primer nivel, no dentro del `next`.
    expect(enlaceConIdsDeClic("/es/signup?next=%2Fes%2Fdashboard%3Fplan%3Dpro", pagina, { gclid: "abc" })).toBe(
      "/es/signup?next=%2Fes%2Fdashboard%3Fplan%3Dpro&gclid=abc",
    );
    expect(enlaceConIdsDeClic("/es/signup?next=/es/dashboard?plan=equipo", pagina, { gclid: "abc" })).toBe(
      "/es/signup?next=/es/dashboard?plan=equipo&gclid=abc",
    );
    expect(enlaceConIdsDeClic(`${O}/es/signup`, pagina, { gclid: "abc" })).toBe("/es/signup?gclid=abc");
  });

  it("uno que ya lo lleva lo conserva; solo se añaden los que faltan", () => {
    expect(enlaceConIdsDeClic("/es/signup?gclid=suyo", pagina, ids)).toBe("/es/signup?gclid=suyo&gbraid=g1&wbraid=w1");
    expect(enlaceConIdsDeClic("/es/signup?gclid=a&gbraid=b&wbraid=c", pagina, ids)).toBeNull();
  });

  it("SIN identificadores, ningún enlace cambia", () => {
    for (const href of ["/es/signup", "/signup", "/es/login", "/es/dashboard", "/es/signup?next=%2Fes%2Fdashboard%3Fplan%3Dpro"]) {
      expect(enlaceConIdsDeClic(href, `${O}/es/pricing`, {}), href).toBeNull();
    }
  });

  it("los demás enlaces no se tocan: otras páginas, anclas, ficheros, la confirmación, otros sitios", () => {
    const otros = [
      "/es",
      "/es/pricing",
      "/es/how-it-works#formato",
      "/es/guides",
      "/es/privacy#website",
      "#planes",
      "",
      "/es/signup/success",
      "/es/reset-password",
      "/es/invitacion/abc",
      "/es/dashboard/no-existe",
      "/es/signups",
      "/llms.txt",
      "/api/license/current",
      "/auth/callback?next=%2Fes%2Fdashboard",
      "https://untwice.com/es/",
      "https://bivelio.com/signup",
      "https://github.com/BiVelio/bivelio-savings-layer",
      "https://evil.example/es/signup",
      `http://${HOST_APP}/es/signup`,
      "mailto:support@bivelio.com",
      "javascript:void(0)",
      "http://[",
    ];
    for (const href of otros) expect(enlaceConIdsDeClic(href, pagina, ids), href).toBeNull();
  });

  it("un enlace absoluto al host nuevo de las cuentas también los lleva, con su origen", () => {
    expect(HOST_APP).toBe("app.untwice.com");
    expect(enlaceConIdsDeClic("https://app.untwice.com/es/signup?next=%2Fes%2Fdashboard", pagina, { gclid: "abc" })).toBe(
      "https://app.untwice.com/es/signup?next=%2Fes%2Fdashboard&gclid=abc",
    );
    expect(enlaceConIdsDeClic("https://app.untwice.com/es/pricing", pagina, ids)).toBeNull();
  });
});

describe("el gesto sobre un enlace (lo que hace EnlacesConIdsDeClic en una página pública)", () => {
  const PAGINA = `${O}/es/pricing`;
  function enlace(href: string, extra: { target?: string; download?: boolean } = {}) {
    const atributos = new Map<string, string>([["href", href]]);
    if (extra.download) atributos.set("download", "");
    return {
      target: extra.target ?? "",
      get href() {
        return new URL(atributos.get("href")!, PAGINA).href;
      },
      getAttribute: (n: string) => atributos.get(n) ?? null,
      setAttribute: (n: string, v: string) => void atributos.set(n, v),
      hasAttribute: (n: string) => atributos.has(n),
    };
  }
  function gesto(type: string, extra: Partial<{ button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean }> = {}) {
    const g = { type, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...extra, anulado: false, preventDefault: () => void (g.anulado = true) };
    return g;
  }
  function pagina(ids: Record<string, string>) {
    const p = { href: PAGINA, ids, cambiados: new WeakMap<object, { antes: string; puesto: string }>(), idas: [] as string[], ir: (href: string) => void p.idas.push(href) };
    return p;
  }

  it("SIN identificadores no pasa nada: ni cambia el enlace, ni anula el clic, ni navega", () => {
    const p = pagina({});
    for (const href of ["/es/signup", "/es/login", "/es/dashboard", "/es/pricing"]) {
      const a = enlace(href);
      for (const tipo of ["pointerdown", "focusin", "click"]) {
        const g = gesto(tipo);
        alUsarUnEnlace(g, a, p);
        expect(g.anulado, `${href} ${tipo}`).toBe(false);
      }
      expect(a.getAttribute("href")).toBe(href);
    }
    expect(p.idas).toEqual([]);
  });

  it("con identificadores, el puntero cambia el `href` y el clic abre la dirección completa con una carga nueva", () => {
    const p = pagina({ gclid: "abc" });
    const a = enlace("/es/signup?next=%2Fes%2Fdashboard%3Fplan%3Dpro");
    const baja = gesto("pointerdown");
    alUsarUnEnlace(baja, a, p);
    expect(a.getAttribute("href")).toBe("/es/signup?next=%2Fes%2Fdashboard%3Fplan%3Dpro&gclid=abc");
    expect(baja.anulado).toBe(false);
    expect(p.idas).toEqual([]);
    // El clic llega con el atributo YA cambiado: aun así tiene que navegar él (el <Link> iría sin la query).
    const clic = gesto("click");
    alUsarUnEnlace(clic, a, p);
    expect(clic.anulado).toBe(true);
    expect(p.idas).toEqual([`${O}/es/signup?next=%2Fes%2Fdashboard%3Fplan%3Dpro&gclid=abc`]);
  });

  it("un clic sin gesto previo (teclado, lector de pantalla) hace lo mismo", () => {
    const p = pagina({ gbraid: "g1", wbraid: "w1" });
    const a = enlace("/es/login");
    const clic = gesto("click");
    alUsarUnEnlace(clic, a, p);
    expect(clic.anulado).toBe(true);
    expect(p.idas).toEqual([`${O}/es/login?gbraid=g1&wbraid=w1`]);
  });

  it("abrir en otra pestaña, el botón central, `target` y `download` se dejan al navegador, con el `href` ya cambiado", () => {
    const casos = [gesto("click", { metaKey: true }), gesto("click", { ctrlKey: true }), gesto("click", { shiftKey: true }), gesto("click", { altKey: true }), gesto("click", { button: 1 }), gesto("auxclick", { button: 1 }), gesto("contextmenu", { button: 2 })];
    for (const g of casos) {
      const p = pagina({ gclid: "abc" });
      const a = enlace("/es/signup");
      alUsarUnEnlace(g, a, p);
      expect(a.getAttribute("href")).toBe("/es/signup?gclid=abc");
      expect(g.anulado).toBe(false);
      expect(p.idas).toEqual([]);
    }
    for (const a of [enlace("/es/signup", { target: "_blank" }), enlace("/es/signup", { download: true })]) {
      const p = pagina({ gclid: "abc" });
      const g = gesto("click");
      alUsarUnEnlace(g, a, p);
      expect(g.anulado).toBe(false);
      expect(p.idas).toEqual([]);
    }
  });

  it("un clic que otro ya anuló no se toca; un enlace a otra página nunca se anula", () => {
    const p = pagina({ gclid: "abc" });
    const anulado = gesto("click", { defaultPrevented: true });
    alUsarUnEnlace(anulado, enlace("/es/signup"), p);
    expect(anulado.anulado).toBe(false);
    for (const href of ["/es/pricing", "/es/how-it-works", "#planes", "https://github.com/BiVelio", "/es/signup/success"]) {
      const a = enlace(href);
      const g = gesto("click");
      alUsarUnEnlace(gesto("pointerdown"), a, p);
      alUsarUnEnlace(g, a, p);
      expect(g.anulado, href).toBe(false);
      expect(a.getAttribute("href")).toBe(href);
    }
    expect(p.idas).toEqual([]);
  });

  it("un enlace que ya traía los suyos no es cosa nuestra: sigue navegando como siempre", () => {
    const p = pagina({ gclid: "abc" });
    const a = enlace("/es/signup?gclid=suyo&gbraid=g&wbraid=w");
    const g = gesto("click");
    alUsarUnEnlace(g, a, p);
    expect(g.anulado).toBe(false);
    expect(p.idas).toEqual([]);
  });

  it("⛔ «Rechazar» después de cambiar el enlace: el clic no se anula y el `href` vuelve a ser el suyo", () => {
    for (const previo of ["focusin", "pointerdown", "touchstart", "mousedown"]) {
      const p = pagina({ gclid: "G_1" });
      const a = enlace("/es/signup?plan=pro");
      alUsarUnEnlace(gesto(previo), a, p);
      expect(a.getAttribute("href"), previo).toBe("/es/signup?plan=pro&gclid=G_1");
      // Rechaza: ya no se recuerda ningún identificador.
      p.ids = {};
      const clic = gesto("click");
      alUsarUnEnlace(clic, a, p);
      expect(clic.anulado, previo).toBe(false);
      expect(p.idas, previo).toEqual([]);
      expect(a.getAttribute("href"), previo).toBe("/es/signup?plan=pro");
      expect(p.cambiados.has(a), previo).toBe(false);
      // Y sigue siendo un enlace cualquiera en los gestos siguientes.
      const otro = gesto("click");
      alUsarUnEnlace(otro, a, p);
      expect(otro.anulado, previo).toBe(false);
      expect(a.getAttribute("href"), previo).toBe("/es/signup?plan=pro");
    }
  });

  it("⛔ sin identificadores, cualquier gesto sobre un enlace cambiado lo repone (abrir en otra pestaña, copiar enlace)", () => {
    for (const g of [gesto("focusin"), gesto("contextmenu", { button: 2 }), gesto("auxclick", { button: 1 }), gesto("click", { metaKey: true })]) {
      const p = pagina({ gclid: "G_1", wbraid: "W_1" });
      const a = enlace("/es/login");
      alUsarUnEnlace(gesto("pointerdown"), a, p);
      expect(a.getAttribute("href")).toBe("/es/login?gclid=G_1&wbraid=W_1");
      p.ids = {};
      alUsarUnEnlace(g, a, p);
      expect(a.getAttribute("href"), g.type).toBe("/es/login");
      expect(g.anulado, g.type).toBe(false);
      expect(p.idas).toEqual([]);
    }
  });

  it("reponerEnlace: deja el `href` de antes, también tras dos cambios; si React ya lo repuso, no lo pisa", () => {
    const p = pagina({ gclid: "G_1" });
    const a = enlace("/es/signup?plan=pro#arriba");
    alUsarUnEnlace(gesto("focusin"), a, p);
    p.ids = { gclid: "G_1", gbraid: "B_1" };
    alUsarUnEnlace(gesto("focusin"), a, p);
    expect(a.getAttribute("href")).toBe("/es/signup?plan=pro&gclid=G_1&gbraid=B_1#arriba");
    reponerEnlace(a, p.cambiados);
    expect(a.getAttribute("href")).toBe("/es/signup?plan=pro#arriba");
    expect(p.cambiados.has(a)).toBe(false);
    reponerEnlace(a, p.cambiados); // ya olvidado: nada
    expect(a.getAttribute("href")).toBe("/es/signup?plan=pro#arriba");

    // React cambió la prop entre medias: el atributo ya no es el que pusimos.
    const b = enlace("/es/signup");
    alUsarUnEnlace(gesto("focusin"), b, p);
    b.setAttribute("href", "/es/signup?plan=team");
    reponerEnlace(b, p.cambiados);
    expect(b.getAttribute("href")).toBe("/es/signup?plan=team");
    expect(p.cambiados.has(b)).toBe(false);

    // Un enlace que nunca se cambió no se toca.
    const c = enlace("/es/pricing");
    reponerEnlace(c, p.cambiados);
    expect(c.getAttribute("href")).toBe("/es/pricing");
  });
});

describe("en el navegador: recordar durante la visita y dárselo al alta", () => {
  let almacen: Map<string, string>;
  let barra: { search: string };

  const consentir = (eleccion: "granted" | "denied" | null) => {
    if (eleccion) almacen.set(COOKIE_CONSENTIMIENTO, valorDeConsentimiento(eleccion, new Date()));
    else almacen.delete(COOKIE_CONSENTIMIENTO);
  };

  beforeEach(() => {
    almacen = new Map();
    barra = { search: "" };
    olvidarIdsDeClic();
    vi.stubGlobal("document", { cookie: "" });
    vi.stubGlobal("location", barra);
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sin identificadores en la visita, el enlace del correo es el de siempre y no se guarda nada", () => {
    recordarIdsDeClic("?utm_source=google&email=a%40b.co&next=%2Fes%2Fdashboard");
    barra.search = "?next=%2Fes%2Fdashboard&utm_campaign=x";
    expect(idsDeClicRecordados()).toEqual({});
    expect(sufijoDeIdsDeClicDelAlta()).toBe("");
    expect(almacen.has(CLAVE_DE_IDS_DE_CLIC)).toBe(false);
  });

  it("el alta lee los de su propia barra", () => {
    barra.search = "?next=%2Fes%2Fdashboard%3Fplan%3Dpro&gclid=abc&utm_source=google&wbraid=w1";
    expect(sufijoDeIdsDeClicDelAlta()).toBe("&gclid=abc&wbraid=w1");
  });

  it("y, si la barra ya no los trae, los recordados en la visita (se navega sin recargar)", () => {
    recordarIdsDeClic("?gclid=abc&utm_medium=cpc");
    recordarIdsDeClic(""); // otra página, sin query
    expect(idsDeClicRecordados()).toEqual({ gclid: "abc" });
    expect(sufijoDeIdsDeClicDelAlta()).toBe("&gclid=abc");
    // Un anuncio nuevo manda sobre el recordado.
    recordarIdsDeClic("?gclid=nuevo&gbraid=g1");
    expect(sufijoDeIdsDeClicDelAlta()).toBe("&gclid=nuevo&gbraid=g1");
    // Y el de la barra del alta, sobre los dos.
    barra.search = "?gclid=de-la-barra";
    expect(sufijoDeIdsDeClicDelAlta()).toBe("&gclid=de-la-barra&gbraid=g1");
  });

  it("SIN haber elegido no se escribe nada en el dispositivo: solo la memoria del documento, y el alta lo lleva (aún se puede aceptar)", () => {
    consentir(null);
    recordarIdsDeClic("?gclid=abc");
    expect(almacen.has(CLAVE_DE_IDS_DE_CLIC)).toBe(false);
    expect(idsDeClicRecordados()).toEqual({ gclid: "abc" });
    expect(sufijoDeIdsDeClicDelAlta()).toBe("&gclid=abc");
  });

  it("⛔ con «Rechazar» no viaja a ningún sitio: ni se recuerda, ni va a los enlaces, ni entra en el enlace del correo aunque esté en la barra", () => {
    consentir("denied");
    recordarIdsDeClic("?gclid=abc&gbraid=g1&wbraid=w1");
    expect(almacen.has(CLAVE_DE_IDS_DE_CLIC)).toBe(false);
    expect(idsDeClicRecordados()).toEqual({});
    expect(enlaceConIdsDeClic("/es/signup", `${O}/es/pricing?gclid=abc`, idsDeClicRecordados())).toBeNull();
    barra.search = "?next=%2Fes%2Fdashboard&gclid=abc&wbraid=w1";
    expect(sufijoDeIdsDeClicDelAlta()).toBe("");

    // Lo recordado ANTES de rechazar (sin haber elegido) se olvida al rechazar,
    // y no vuelve si después se acepta en una página que ya no lo trae.
    consentir(null);
    barra.search = "";
    recordarIdsDeClic("?gclid=antes");
    expect(sufijoDeIdsDeClicDelAlta()).toBe("&gclid=antes");
    consentir("denied");
    expect(idsDeClicRecordados()).toEqual({});
    expect(sufijoDeIdsDeClicDelAlta()).toBe("");
    recordarIdsDeClic(""); // lo que hace el componente al cambiar el consentimiento
    consentir("granted");
    recordarIdsDeClic("");
    expect(idsDeClicRecordados()).toEqual({});
    expect(almacen.has(CLAVE_DE_IDS_DE_CLIC)).toBe(false);
    // Si la barra sí lo trae al aceptar, vuelve a contar.
    recordarIdsDeClic("?gclid=abc");
    expect(sufijoDeIdsDeClicDelAlta()).toBe("&gclid=abc");
  });

  it("con «Aceptar» se guardan en la pestaña (solo los tres) y sobreviven a una recarga", () => {
    consentir("granted");
    recordarIdsDeClic("?gclid=abc&utm_source=google&email=a%40b.co&wbraid=w1");
    expect(almacen.get(CLAVE_DE_IDS_DE_CLIC)).toBe("gclid=abc&wbraid=w1");
    olvidarIdsDeClic(); // una recarga: la memoria del documento se pierde
    expect(idsDeClicRecordados()).toEqual({ gclid: "abc", wbraid: "w1" });
    expect(sufijoDeIdsDeClicDelAlta()).toBe("&gclid=abc&wbraid=w1");
  });

  it("al rechazar o retirar el consentimiento, lo guardado en la pestaña se borra y deja de leerse", () => {
    consentir("granted");
    recordarIdsDeClic("?gclid=abc");
    expect(almacen.has(CLAVE_DE_IDS_DE_CLIC)).toBe(true);
    consentir("denied");
    olvidarIdsDeClic();
    expect(idsDeClicRecordados()).toEqual({});
    recordarIdsDeClic("");
    expect(almacen.has(CLAVE_DE_IDS_DE_CLIC)).toBe(false);
  });

  it("lo guardado en la pestaña se vuelve a filtrar al leerlo", () => {
    consentir("granted");
    almacen.set(CLAVE_DE_IDS_DE_CLIC, "gclid=a%40b.co&email=x&gbraid=g1&utm_source=y");
    expect(idsDeClicRecordados()).toEqual({ gbraid: "g1" });
  });

  it("con el almacenamiento bloqueado no lanza: vale la memoria", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("bloqueado");
      },
      setItem: () => {
        throw new Error("bloqueado");
      },
      removeItem: () => {
        throw new Error("bloqueado");
      },
    });
    expect(() => recordarIdsDeClic("?gclid=abc")).not.toThrow();
    expect(sufijoDeIdsDeClicDelAlta()).toBe("&gclid=abc");
  });
});

describe("dónde está enchufado", () => {
  it("el alta lo pega a su `emailRedirectTo`, tras el `next`; el enlace de acceso de una cuenta existente y el de recuperación no cambian", () => {
    const src = leer("app/components/AuthForm.tsx");
    expect(src).toContain("const anuncio = sufijoDeIdsDeClicDelAlta();");
    expect(src.match(/\$\{anuncio\}/g)).toHaveLength(1);
    expect(src).toMatch(/auth\.signUp\(\{[^]*?emailRedirectTo: `\$\{window\.location\.origin\}\/auth\/callback\?next=\$\{nextSignup\}\$\{anuncio\}`,/);
    // Opción D (13-12-2026): ese enlace ya no lo manda el alta, sino un botón; su destino es el mismo, sin `anuncio`.
    expect(src).toContain("setRedirectDelEnlace(`${window.location.origin}/auth/callback?next=${nextSignup}`);");
    expect(src).toContain("redirectTo: `${window.location.origin}/auth/callback?next=${next}`,");
  });

  it("el layout lo monta una vez; solo actúa en las páginas públicas y sin identificadores no toca nada", () => {
    expect(leer("app/[locale]/layout.tsx").match(/<EnlacesConIdsDeClic \/>/g)).toHaveLength(1);
    const src = leer("app/components/EnlacesConIdsDeClic.tsx");
    expect(src).toContain("publica.current = esPaginaPublica(pathname);");
    expect(src).toMatch(/if \(!publica\.current\) return;[^]*alUsarUnEnlace\(/);
    // Se cambia en el gesto, no al cargar: nada de recorrer el documento.
    expect(src).not.toContain("querySelectorAll");
    // Al rechazar, los enlaces ya cambiados vuelven a ser los suyos.
    expect(src).toMatch(/if \(consentimiento !== "denied"\) return;[^]*?for \(const enlace of porReponer\.current\) reponerEnlace\(enlace, cambiados\.current\);/);
    // La propagación sigue: MedicionWeb cuenta el paso al alta.
    expect(src + leer("lib/medicion/ids-de-clic.ts")).not.toMatch(/stop(Immediate)?Propagation\(/);
  });

  it("el enlace del correo conserva los parámetros que traiga el redirect (el enviador solo añade los suyos)", async () => {
    const { construirEnlace, idiomaDe } = await import("@/lib/correo/auth-hook");
    const redirect = `${O}/auth/callback?next=%2Fca%2Fdashboard&gclid=abc&wbraid=w1`;
    const enlace = new URL(construirEnlace("savings", redirect, "th_1", "signup", {}));
    expect([...enlace.searchParams.keys()]).toEqual(["next", "gclid", "wbraid", "token_hash", "type"]);
    expect(enlace.searchParams.get("gclid")).toBe("abc");
    expect(idiomaDe(redirect)).toBe("ca");
  });
});
