import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

import { construirEnlace } from "./auth-hook";
import { componerCorreoAuth, juegoPara } from "./auth-plantillas";
import { ARTE_PUBLICADO, LOGO_UNTWICE, LOGO_UNTWICE_NOCHE, urlDeEscena } from "./carcasa-untwice";
import { componerInvitacion, IDIOMAS, type Idioma } from "./invitacion";
import {
  ACCIONES_UNTWICE,
  COMUNES_UNTWICE,
  ESCENA_DE,
  INVITACION_UNTWICE,
  PROPIEDAD,
  TEXTOS_AUTH_UNTWICE,
  accionUntwice,
} from "./textos-untwice";
import { decidir } from "../hosts/reglas";
import { DIAS_DE_VIGENCIA } from "../org/invitaciones";

/**
 * LOS CORREOS DE SAVINGS, AHORA UNTWICE (10-12-2026). El dueño recibió la
 * confirmación de alta («Savings by BiVelio», «Confirme su correo en BiVelio»,
 * tarjeta gris, de usted) y pidió mejorarla «drásticamente». Lo que se fija aquí:
 *
 *  1. Que son de UnTwice: asunto, logo, tú en español, pie con la línea legal.
 *  2. Que aguantan en un cliente de correo: documento con `lang`, tablas de
 *     presentación, `alt` en cada imagen, muy por debajo de los 102 KB de Gmail.
 *  3. Que el enlace es EXACTAMENTE el que construye el hook, en el botón y en texto.
 *  4. Que no dicen lo que no deben: ni «never pay twice» ni cifras.
 *  5. Que los doce idiomas hablan como UnTwice (ninguno con la copy vieja de BiVelio).
 *  6. Que la carcasa aguanta lo que no controla: una dirección larguísima de
 *     quien invita, un código de 10 cifras, Outlook, el modo oscuro.
 */

const WEB = new URL("../../", import.meta.url);
const TODAS = ["signup", "recovery", "magiclink", "invite", "email_change", "reauthentication", "email", "algo_nuevo"] as const;
const REDIRECT = (l: Idioma) => `https://app.untwice.com/auth/callback?next=/${l}/dashboard`;
const enHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** La línea legal tal cual, sin el <span> que impide partir el EIN por el guion. */
const conEinPlano = (html: string) => html.replace(/<span style="white-space:nowrap">(EIN [^<]*)<\/span>/, "$1");

function correo(accion: string, idioma: Idioma, sinEnlace = false, arte?: boolean, codigo = "123456") {
  const enlace = sinEnlace ? "" : construirEnlace("savings", REDIRECT(idioma), "th_prueba", accion, {});
  const c = componerCorreoAuth(
    { producto: "savings", accion, idioma, enlace, codigo: sinEnlace ? codigo : undefined, destinatario: "a@b.example" },
    arte === undefined ? {} : { arte },
  );
  return { ...c, enlace };
}

const INVITACION = { org: "Acme", quienInvita: "ana@acme.com", rol: "member", enlace: "https://app.untwice.com/es/invitacion/bvi_x", dias: 7 };
const invitacion = (idioma: Idioma, cambios: Partial<typeof INVITACION> = {}) => componerInvitacion({ ...INVITACION, idioma, ...cambios });

/** El atributo style del primer elemento `<etiqueta …>` cuyo contenido incluye `dentro`. */
function estiloDe(html: string, etiqueta: string, dentro: string): string {
  const i = html.indexOf(dentro);
  expect(i, dentro).toBeGreaterThan(0);
  const abre = html.lastIndexOf(`<${etiqueta} `, i);
  return /style="([^"]*)"/.exec(html.slice(abre, html.indexOf(">", abre) + 1))![1]!;
}

/** Contraste WCAG entre dos colores #RRGGBB. */
function contraste(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
}

const PROHIBIDAS = [/never pay twice/i, /nunca pag\p{L}* dos veces/iu, /pay(ing)? twice/i, /pagar dos veces/i];

describe("cada acción × cada idioma: un correo de UnTwice entero y sano", () => {
  for (const idioma of IDIOMAS) {
    it(`${idioma}: las ${TODAS.length} acciones, con enlace y con código`, () => {
      for (const accion of TODAS) {
        for (const sinEnlace of [false, true]) {
          const c = correo(accion, idioma, sinEnlace);
          const donde = `${accion}/${idioma}/${sinEnlace ? "código" : "enlace"}`;
          for (const parte of [c.asunto, c.html, c.texto]) {
            expect(parte, donde).toBeTruthy();
            expect(parte, donde).not.toContain("undefined");
            expect(parte, donde).not.toContain("[object");
            for (const p of PROHIBIDAS) expect(parte, donde).not.toMatch(p);
          }
          // Ninguna cifra que parezca un dato: ni porcentajes ni importes (en lo
          // que se lee; el HTML lleva «100%» en sus estilos).
          for (const parte of [c.asunto, c.texto]) expect(parte, donde).not.toMatch(/\d\s?%|[€$]\s?\d|\d\s?[€$]/);
          // Gmail corta a partir de 102 KB; el margen es enorme a propósito.
          expect(Buffer.byteLength(c.html), donde).toBeLessThan(102 * 1024);
          expect(Buffer.byteLength(c.html), donde).toBeLessThan(20 * 1024);
          // Documento con idioma, tablas de maquetación y alt en cada imagen.
          expect(c.html.startsWith("<!DOCTYPE html>"), donde).toBe(true);
          expect(c.html, donde).toContain(`<html lang="${idioma}" dir="ltr"`);
          for (const tabla of c.html.match(/<table\b[^>]*>/g) ?? []) expect(tabla, donde).toContain('role="presentation"');
          for (const img of c.html.match(/<img\b[^>]*>/g) ?? []) expect(img, donde).toMatch(/ alt="[^"]*"/);
          // La marca: el logo de UnTwice, nunca el de Savings ni su dominio.
          expect(c.html, donde).toContain(`src="${LOGO_UNTWICE}"`);
          expect(c.html, donde).not.toContain("logo-savings.png");
          expect(c.html, donde).not.toMatch(/Savings/);
          expect(c.texto, donde).not.toMatch(/Savings/);
          expect(conEinPlano(c.html), donde).toContain(enHtml(PROPIEDAD[idioma]));
          expect(c.html, donde).toContain('<span style="white-space:nowrap">EIN 35-2973094</span>');
          expect(c.texto, donde).toContain(PROPIEDAD[idioma]);
          // El enlace, tal cual lo construye el hook: en el href (escapado) y en el texto plano.
          if (sinEnlace) {
            expect(c.html, donde).toContain("123456");
            expect(c.texto, donde).toContain("123456");
            expect(c.html, donde).not.toContain("token_hash");
          } else {
            expect(c.enlace, donde).toBe(
              `https://app.untwice.com/auth/callback?next=%2F${idioma}%2Fdashboard&token_hash=th_prueba&type=${accion}`,
            );
            expect(c.html, donde).toContain(`href="${enHtml(c.enlace)}"`);
            expect(c.texto, donde).toContain(c.enlace);
          }
        }
      }
    });
  }

  it("el único enlace que lleva a la cuenta es el del hook; los demás, al sitio público", () => {
    const c = correo("signup", "es");
    const hrefs = [...c.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    const otros = hrefs.filter((h) => h !== enHtml(c.enlace));
    expect(hrefs.filter((h) => h === enHtml(c.enlace)).length).toBe(1); // solo el botón
    expect(new Set(otros)).toEqual(new Set(["https://untwice.com/es/"]));
  });

  it("el logo, «untwice.com» del pie y la línea del sitio en el texto plano llevan a la portada de untwice.com en el idioma del correo: en, es, ca y fr a la suya (OK del CEO, 11-12-2026); los demás, a la inglesa", () => {
    for (const idioma of IDIOMAS) {
      const portada = `https://untwice.com/${["en", "es", "ca", "fr"].includes(idioma) ? idioma : "en"}/`;
      const alta = correo("signup", idioma);
      for (const [c, enlace] of [
        [alta, alta.enlace],
        [invitacion(idioma), INVITACION.enlace],
      ] as const) {
        const hrefs = [...c.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]).filter((h) => h !== enHtml(enlace));
        expect(new Set(hrefs), idioma).toEqual(new Set([portada]));
        expect(c.texto.split("\n"), idioma).toContain(portada);
      }
    }
  });
});

describe("es y en: la copy de UnTwice", () => {
  it("los asuntos, por acción", () => {
    const asuntos = Object.fromEntries(
      (["es", "en"] as const).map((l) => [l, Object.fromEntries(TODAS.map((a) => [a, correo(a, l).asunto]))]),
    );
    expect(asuntos).toMatchInlineSnapshot(`
      {
        "en": {
          "algo_nuevo": "Action pending on your UnTwice account",
          "email": "Action pending on your UnTwice account",
          "email_change": "Confirm your email change on UnTwice",
          "invite": "You're invited to UnTwice",
          "magiclink": "Your sign-in link for UnTwice",
          "reauthentication": "Confirm it's you on UnTwice",
          "recovery": "Reset your UnTwice password",
          "signup": "Confirm your email to start using UnTwice",
        },
        "es": {
          "algo_nuevo": "Acción pendiente en tu cuenta de UnTwice",
          "email": "Acción pendiente en tu cuenta de UnTwice",
          "email_change": "Confirma el cambio de correo en UnTwice",
          "invite": "Te han invitado a UnTwice",
          "magiclink": "Tu enlace para entrar en UnTwice",
          "reauthentication": "Confirma que eres tú en UnTwice",
          "recovery": "Restablece tu contraseña de UnTwice",
          "signup": "Confirma tu correo para entrar en UnTwice",
        },
      }
    `);
  });

  for (const idioma of ["es", "en"] as const) {
    it(`${idioma}: preencabezado, título, botón, enlace en texto, lema una vez`, () => {
      const k = COMUNES_UNTWICE[idioma];
      for (const accion of TODAS) {
        const t = TEXTOS_AUTH_UNTWICE[idioma][accionUntwice(accion)];
        const c = correo(accion, idioma);
        // El preencabezado es lo primero del cuerpo, oculto, y no es el asunto repetido.
        const cuerpo = c.html.slice(c.html.indexOf("<body"));
        expect(cuerpo.indexOf(enHtml(t.preencabezado)), accion).toBeGreaterThan(0);
        expect(cuerpo.indexOf(enHtml(t.preencabezado)), accion).toBeLessThan(cuerpo.indexOf("<table"));
        expect(t.preencabezado).not.toBe(t.asunto);
        expect(c.html, accion).toContain(`<title>${enHtml(t.asunto)}</title>`);
        expect(c.html, accion).toContain(`>${enHtml(t.titulo)}</h1>`);
        expect(c.html, accion).toContain(enHtml(t.boton));
        // El enlace solo en el botón (pedido del dueño, 2026-08-27).
        expect(c.html, accion).not.toContain(enHtml(k.enlaceAlternativo));
        expect(c.html, accion).toContain(enHtml(k.seguridadEnlace));
        expect(c.html, accion).toContain(enHtml(t.ignorar));
        expect(c.html.split(enHtml(k.lema)).length - 1, accion).toBe(1);
        // El texto plano lleva lo mismo, en el mismo orden.
        const orden = [t.titulo, t.cuerpo, `${t.boton}:\n${c.enlace}`, k.seguridadEnlace, t.ignorar, k.lema, PROPIEDAD[idioma]];
        const posiciones = orden.map((p) => c.texto.indexOf(p));
        expect(posiciones.every((p) => p >= 0), accion).toBe(true);
        expect([...posiciones].sort((a, b) => a - b), accion).toEqual(posiciones);
      }
      // Con código: otro cuerpo, otro preencabezado y otra letra pequeña, sin enlace en texto.
      const codigo = correo("reauthentication", idioma, true);
      expect(codigo.html).toContain(enHtml(k.cuerpoCodigo));
      expect(codigo.html).toContain(enHtml(k.preencabezadoCodigo));
      expect(codigo.html).toContain(enHtml(k.seguridadCodigo));
      expect(codigo.html).not.toContain(enHtml(k.enlaceAlternativo));
    });
  }

  it("con enlace no se habla de un código, y con código no se habla de un botón (es, en)", () => {
    for (const accion of TODAS) {
      for (const idioma of ["es", "en"] as const) {
        const conEnlace = correo(accion, idioma);
        expect(`${conEnlace.asunto}\n${conEnlace.texto}`, `${accion}/${idioma}`).not.toMatch(/c[óo]digo|\bcode\b/i);
        const conCodigo = correo(accion, idioma, true);
        const pre = conCodigo.html.slice(conCodigo.html.indexOf("<body"), conCodigo.html.indexOf("<table"));
        expect(pre, `${accion}/${idioma}`).not.toMatch(/clic|click|Pulsa|button|botón/i);
        expect(conCodigo.texto, `${accion}/${idioma}`).not.toMatch(/clic|click|Pulsa|button|botón/i);
      }
    }
  });

  it("reautenticar: el asunto y la letra pequeña del código, solo cuando llega el código (doce idiomas)", () => {
    for (const idioma of IDIOMAS) {
      const t = TEXTOS_AUTH_UNTWICE[idioma].reautenticar;
      const conCodigo = correo("reauthentication", idioma, true);
      const conEnlace = correo("reauthentication", idioma);
      expect(conCodigo.asunto, idioma).toBe(t.soloCodigo!.asunto);
      expect(conCodigo.texto, idioma).toContain(t.soloCodigo!.ignorar!);
      expect(conEnlace.asunto, idioma).toBe(t.asunto);
      expect(conEnlace.asunto, idioma).not.toBe(t.soloCodigo!.asunto);
      expect(conEnlace.texto, idioma).toContain(t.ignorar);
      expect(conEnlace.texto, idioma).not.toContain(t.soloCodigo!.ignorar!);
      // Y el preencabezado del código, en cualquier acción que llegue sin enlace.
      expect(correo("signup", idioma, true).html, idioma).toContain(enHtml(COMUNES_UNTWICE[idioma].preencabezadoCodigo));
    }
  });

  it("⛔ el código nunca va en el asunto ni en el preencabezado", () => {
    for (const idioma of IDIOMAS) {
      for (const accion of TODAS) {
        const c = correo(accion, idioma, true, undefined, "987654");
        expect(c.asunto, `${accion}/${idioma}`).not.toContain("987654");
        const pre = c.html.slice(c.html.indexOf("<body"), c.html.indexOf("<table"));
        expect(pre, `${accion}/${idioma}`).not.toContain("987654");
      }
    }
  });

  it("es: de tú, como untwice.com; nada del usted de la plantilla de la plataforma", () => {
    for (const accion of TODAS) {
      const { asunto, texto } = correo(accion, "es");
      expect(`${asunto}\n${texto}`, accion).not.toMatch(/\busted\b|\bsu cuenta\b|\bPulse\b|\bConfirme\b|\bignore este\b|\bha creado\b/);
    }
    const inv = invitacion("es");
    expect(`${inv.asunto}\n${inv.texto}`).not.toMatch(/\busted\b|\ble ha invitado\b|\besperaba\b/);
    expect(inv.texto).toContain("te ha invitado");
  });

  it("no promete que la misma cuenta abre Shield o Privacy (la web lo dice tras un interruptor; un correo enviado no se puede retirar)", () => {
    for (const idioma of IDIOMAS) {
      for (const accion of TODAS) {
        for (const sinEnlace of [false, true]) {
          const { html, texto } = correo(accion, idioma, sinEnlace);
          expect(`${html}${texto}`, `${accion}/${idioma}`).not.toMatch(/Shield|Privacy|suite/i);
        }
      }
      const inv = invitacion(idioma);
      expect(`${inv.html}${inv.texto}`, idioma).not.toMatch(/Shield|Privacy|suite/i);
    }
  });
});

describe("los doce idiomas hablan como UnTwice (ninguno con la copy vieja de BiVelio)", () => {
  // Lo que el dueño recibió el 10-12 («Confirme su correo en BiVelio») no puede
  // salir en ningún idioma: ni en el asunto, ni en el título, ni en el cuerpo.
  const VIEJO = /BiVelio(?! Inc)|Savings/;

  it("cada acción × cada idioma: asunto, título y cuerpo de UnTwice, y no los de la plataforma", () => {
    for (const idioma of IDIOMAS) {
      for (const accion of TODAS) {
        for (const sinEnlace of [false, true]) {
          const c = correo(accion, idioma, sinEnlace);
          const donde = `${accion}/${idioma}/${sinEnlace ? "código" : "enlace"}`;
          expect(c.asunto, donde).toContain("UnTwice");
          expect(`${c.asunto}\n${c.texto}`, donde).not.toMatch(VIEJO);
          expect(c.html, donde).not.toMatch(VIEJO);
          const plataforma = juegoPara(accion)[idioma];
          expect(c.asunto, donde).not.toBe(plataforma.asunto);
          expect(c.texto, donde).not.toContain(plataforma.cuerpo);
          // Lema y enlace en texto en su idioma: la carcasa entera, no a medias.
          expect(c.html, donde).toContain(enHtml(COMUNES_UNTWICE[idioma].lema));
          expect(c.html, donde).not.toContain(enHtml(COMUNES_UNTWICE[idioma].enlaceAlternativo));
        }
      }
      const inv = invitacion(idioma);
      expect(inv.asunto, idioma).toContain("UnTwice");
      expect(`${inv.asunto}\n${inv.html}\n${inv.texto}`, idioma).not.toMatch(VIEJO);
    }
  });

  it("los asuntos del alta y de la invitación, en los doce idiomas", () => {
    const asuntos = Object.fromEntries(IDIOMAS.map((l) => [l, [correo("signup", l).asunto, invitacion(l).asunto]]));
    expect(asuntos).toMatchInlineSnapshot(`
      {
        "ca": [
          "Confirma el teu correu per entrar a UnTwice",
          "T'han convidat a un equip a UnTwice",
        ],
        "de": [
          "Bestätige deine E-Mail-Adresse für UnTwice",
          "Du wurdest in ein Team bei UnTwice eingeladen",
        ],
        "en": [
          "Confirm your email to start using UnTwice",
          "You're invited to join a team on UnTwice",
        ],
        "es": [
          "Confirma tu correo para entrar en UnTwice",
          "Te han invitado a un equipo en UnTwice",
        ],
        "fr": [
          "Confirmez votre e-mail pour accéder à UnTwice",
          "Invitation à rejoindre une équipe sur UnTwice",
        ],
        "id": [
          "Konfirmasi email Anda untuk mulai memakai UnTwice",
          "Anda diundang ke sebuah tim di UnTwice",
        ],
        "it": [
          "Conferma la tua email per entrare in UnTwice",
          "Invito a unirti a un team su UnTwice",
        ],
        "nl": [
          "Bevestig je e-mailadres om UnTwice te gebruiken",
          "Je bent uitgenodigd voor een team op UnTwice",
        ],
        "pl": [
          "Potwierdź e-mail, aby wejść do UnTwice",
          "Zaproszenie do zespołu w UnTwice",
        ],
        "pt": [
          "Confirma o teu e-mail para entrares no UnTwice",
          "Tens um convite para uma equipa no UnTwice",
        ],
        "tr": [
          "UnTwice'a girmek için e-postanı doğrula",
          "UnTwice'ta bir ekibe davet edildin",
        ],
        "vi": [
          "Xác nhận email để bắt đầu dùng UnTwice",
          "Bạn được mời tham gia một nhóm trên UnTwice",
        ],
      }
    `);
  });

  it("ningún idioma toma prestado el lema ni el enlace en texto de otro", () => {
    for (const idioma of IDIOMAS) {
      const { html } = correo("signup", idioma, false, true);
      for (const otro of IDIOMAS.filter((o) => o !== idioma)) {
        const k = COMUNES_UNTWICE[otro];
        if (k.lema !== COMUNES_UNTWICE[idioma].lema) expect(html, `${idioma}←${otro}`).not.toContain(enHtml(k.lema));
        if (k.enlaceAlternativo !== COMUNES_UNTWICE[idioma].enlaceAlternativo) {
          expect(html, `${idioma}←${otro}`).not.toContain(enHtml(k.enlaceAlternativo));
        }
      }
    }
  });
});

describe("la estructura de los textos", () => {
  it("los doce idiomas tienen las tres piezas (el tipo ya lo exige; esto lo dice en voz alta)", () => {
    for (const idioma of IDIOMAS) {
      expect(TEXTOS_AUTH_UNTWICE[idioma], idioma).toBeTruthy();
      expect(COMUNES_UNTWICE[idioma], idioma).toBeTruthy();
      expect(INVITACION_UNTWICE[idioma], idioma).toBeTruthy();
    }
    expect(Object.keys(TEXTOS_AUTH_UNTWICE).sort()).toEqual([...IDIOMAS].sort());
  });

  it("ningún idioma tiene un campo vacío, y solo reautenticar cambia sin enlace", () => {
    for (const idioma of IDIOMAS) {
      for (const accion of ACCIONES_UNTWICE) {
        const { soloCodigo, ...campos } = TEXTOS_AUTH_UNTWICE[idioma][accion];
        for (const [campo, valor] of Object.entries({ ...campos, ...soloCodigo })) {
          expect(valor.trim(), `${idioma}/${accion}/${campo}`).not.toBe("");
        }
        expect(Boolean(soloCodigo), `${idioma}/${accion}`).toBe(accion === "reautenticar");
      }
      expect(TEXTOS_AUTH_UNTWICE[idioma].reautenticar.soloCodigo, idioma).toEqual({
        asunto: expect.any(String),
        ignorar: expect.any(String),
      });
      const k = COMUNES_UNTWICE[idioma];
      for (const [campo, valor] of Object.entries(k)) {
        if (typeof valor === "string") expect(valor.trim(), `${idioma}/${campo}`).not.toBe("");
      }
      for (const escena of new Set(Object.values(ESCENA_DE))) expect(k.arte[escena].trim(), `${idioma}/arte/${escena}`).not.toBe("");
      const inv = INVITACION_UNTWICE[idioma];
      for (const ficha of ["{quien}", "{org}", "{rol}"]) expect(inv.cuerpo.split(ficha).length - 1, `${idioma} ${ficha}`).toBe(1);
      expect(inv.caduca, idioma).toContain("{dias}");
      for (const rol of ["admin", "member", "billing"] as const) expect(inv.roles[rol].trim(), `${idioma}/${rol}`).not.toBe("");
    }
  });

  it("la línea legal es la del pie de la web, en los doce idiomas", () => {
    for (const idioma of IDIOMAS) {
      const m = JSON.parse(readFileSync(new URL(`messages/${idioma}.json`, WEB), "utf8")) as { landing: { footer: { ownership: string } } };
      expect(PROPIEDAD[idioma], idioma).toBe(m.landing.footer.ownership);
      expect(PROPIEDAD[idioma], idioma).toContain("BiVelio Inc");
      expect(PROPIEDAD[idioma], idioma).toContain("EIN 35-2973094");
    }
  });
});

describe("las imágenes", () => {
  it("el logo: dos PNG en public/correo, servidos tal cual en app.untwice.com y en savings.bivelio.com", () => {
    for (const url of [LOGO_UNTWICE, LOGO_UNTWICE_NOCHE]) {
      const ruta = new URL(url).pathname;
      expect(url.startsWith("https://app.untwice.com/correo/"), url).toBe(true);
      const png = readFileSync(new URL(`public${ruta}`, WEB));
      expect(png.subarray(1, 4).toString("latin1"), ruta).toBe("PNG");
      // 570 × 150: el triple de lo que se pinta (190 × 50), para pantallas retina.
      expect(png.readUInt32BE(16), ruta).toBe(570);
      expect(png.readUInt32BE(20), ruta).toBe(150);
      expect(png.length, ruta).toBeLessThan(15 * 1024);
      for (const host of ["app.untwice.com", "savings.bivelio.com", "bivelio-savings-web.vercel.app"]) {
        for (const cuentasEnApp of [false, true]) {
          expect(decidir({ host, pathname: ruta, search: "", cuentasEnApp }), `${host}${ruta}`).toEqual({ tipo: "servir" });
        }
      }
    }
  });

  it("modo oscuro: el logo de letras claras, oculto salvo con prefers-color-scheme: dark", () => {
    const { html } = correo("signup", "en");
    expect(html).toContain(`src="${LOGO_UNTWICE_NOCHE}"`);
    expect(html).toMatch(/<div class="ut-logo-noche" style="display:none;max-height:0;overflow:hidden;mso-hide:all">/);
    expect(html).toMatch(/<style>[^<]*@media \(prefers-color-scheme:dark\)\{[^<]*\.ut-logo-dia\{display:none!important\}[^<]*<\/style>/);
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    // Los dos con alt: con las imágenes bloqueadas se lee «UnTwice».
    expect(html.match(/alt="UnTwice"/g)).toHaveLength(2);
  });

  it(`las escenas de untwice.com: ${ARTE_PUBLICADO ? "ENCENDIDAS" : "apagadas"} por defecto; encendidas, decorativas (alt vacío) y fuera de Outlook`, () => {
    const porDefecto = correo("signup", "es");
    expect(porDefecto.html.includes("https://untwice.com/correo/")).toBe(ARTE_PUBLICADO);
    for (const idioma of ["es", "en", "ca"] as Idioma[]) {
      for (const accion of TODAS) {
        const { html } = correo(accion, idioma, false, true);
        const escena = ESCENA_DE[accionUntwice(accion)];
        // Con las imágenes bloqueadas no sale su descripción encima del título.
        expect(html, `${accion}/${idioma}`).toContain(
          `<!--[if !mso]><!--><img src="${urlDeEscena(escena)}" width="598" alt=""`,
        );
        expect(html, `${accion}/${idioma}`).not.toContain(enHtml(COMUNES_UNTWICE[idioma].arte[escena]));
      }
    }
    const inv = componerInvitacion({ org: "Acme", quienInvita: "a@b.example", rol: "admin", enlace: "https://x.example/i", dias: 7, idioma: "es" }, { arte: true });
    expect(inv.html).toContain(`src="${urlDeEscena("invitacion")}"`);
    expect(urlDeEscena("verificar")).toBe("https://untwice.com/correo/verificar.jpg");
  });
});

describe("la invitación a un equipo", () => {
  it("el enlace solo en el botón (pedido del dueño, 2026-08-27) y entero en el texto plano, en los doce idiomas", () => {
    for (const idioma of IDIOMAS) {
      const c = invitacion(idioma);
      expect(c.html.split(`href="${enHtml(INVITACION.enlace)}"`).length - 1, idioma).toBe(1);
      expect(c.html, idioma).not.toContain(enHtml(COMUNES_UNTWICE[idioma].enlaceAlternativo));
      expect(c.texto, idioma).toContain(INVITACION.enlace);
    }
  });

  it("el texto plano lleva los nombres tal cual: ni «&amp;» ni negritas", () => {
    const c = invitacion("en", { org: "Ruiz & Asoc", quienInvita: "o'neil@ruiz.example" });
    expect(c.html).toContain("<b>Ruiz &amp; Asoc</b>");
    expect(c.texto).toContain("o'neil@ruiz.example has invited you to join Ruiz & Asoc on UnTwice as a member.");
    expect(c.texto).not.toMatch(/&amp;|&quot;|<\/?b>/);
  });

  it("⛔ lo que escribe quien invita no se vuelve a sustituir ni se lee como patrón", () => {
    const c = invitacion("es", { org: "Acme $& $' $` Co", quienInvita: "{org}{rol}@x.example" });
    expect(c.texto).toContain("{org}{rol}@x.example te ha invitado a unirte a Acme $& $' $` Co en UnTwice con el rol de miembro.");
    expect(c.html).toContain("{org}{rol}@x.example te ha invitado a unirte a <b>Acme $&amp; $' $` Co</b>");
  });

  it("los textos de caducidad están en plural: la invitación dura más de un día", () => {
    expect(DIAS_DE_VIGENCIA).toBeGreaterThan(1);
  });

  it("las huellas de es y en (cualquier cambio en la carcasa o en su copy se ve aquí)", () => {
    const huella = (idioma: Idioma) => {
      const c = invitacion(idioma);
      return createHash("sha256").update(JSON.stringify([c.asunto, c.html, c.texto])).digest("hex");
    };
    expect({ es: huella("es"), en: huella("en") }).toMatchInlineSnapshot(`
      {
        "en": "ded1aa488089d17c3316ce91f301dae50824e5acdb96f4482fa3949dc4780f9e",
        "es": "04c762cb5a0e3e4696d90483f3a000cbbb7b480362041d89b7afe990e1db254c",
      }
    `);
  });
});

describe("la carcasa aguanta lo que no controla", () => {
  it("una dirección larguísima de quien invita se parte en vez de ensanchar el correo", () => {
    const larga = `${"administracion.general.compras".padEnd(48, "x")}@construcciones.example`;
    expect(larga.length).toBeGreaterThanOrEqual(60);
    for (const idioma of ["es", "en", "de"] as Idioma[]) {
      const { html } = invitacion(idioma, { quienInvita: larga });
      expect(estiloDe(html, "p", larga), idioma).toContain("overflow-wrap:anywhere;word-break:break-word");
      expect(estiloDe(html, "h1", enHtml(INVITACION_UNTWICE[idioma].titulo)), idioma).toContain("overflow-wrap:anywhere");
    }
  });

  it("un código de 10 cifras cabe: 26 px sin el <style> del móvil, 22 px con él", () => {
    const { html } = correo("reauthentication", "es", true, undefined, "1234567890");
    const estilo = estiloDe(html, "p", "1234567890");
    expect(estilo).toContain("font-size:26px");
    expect(estilo).toContain("letter-spacing:0.16em");
    expect(html).toMatch(/<p class="ut-tinta ut-codigo" /);
    expect(html).toContain(".ut-codigo{font-size:22px!important;letter-spacing:0.12em!important}");
    // Ancho estimado (monoespaciada ≈ 0,6 em por cifra): bandeja + tarjeta + márgenes.
    const ancho = (px: number, em: number, caja: number, exterior: number) => 10 * (0.6 + em) * px + 44 + 2 + caja + 2 + exterior;
    expect(ancho(26, 0.16, 80, 32)).toBeLessThanOrEqual(375); // sin <style>
    expect(ancho(22, 0.12, 44, 20)).toBeLessThanOrEqual(320); // con el del móvil
  });

  it("Outlook: el botón con su relleno de mso-text-raise y la pastilla con la altura exacta", () => {
    const { html } = correo("signup", "es");
    expect(html).toContain('<!--[if mso]><i style="mso-font-width:150%;mso-text-raise:30pt" hidden>&emsp;</i><span style="mso-text-raise:15pt;"><![endif]-->');
    expect(html).toContain("mso-padding-alt:0");
    expect(html).toMatch(/<td width="44" height="6"[^>]*font-size:0;line-height:0;mso-line-height-rule:exactly;/);
    expect(html).toContain('<!--[if mso]><table role="presentation" width="600"');
  });

  it("modo oscuro: la tarjeta, el fondo y las letras cambian con prefers-color-scheme", () => {
    const { html } = correo("signup", "es");
    expect(html).toMatch(/<td class="ut-tarjeta" bgcolor="#FFFFFF"/);
    expect(html).toMatch(/<body class="ut-fondo"/);
    for (const regla of [".ut-fondo{background-color:#0A0F1F!important}", ".ut-tarjeta{background-color:#111A2E!important", ".ut-tinta{color:#F1F5FB!important}"]) {
      expect(html).toContain(regla);
    }
  });

  it("la letra pequeña y el pie se leen: contraste AA (≥ 4,5) sobre la tarjeta y sobre el cielo", () => {
    const { html } = correo("signup", "es");
    const colores = new Set([...html.matchAll(/class="ut-(?:tenue|suave)"[^>]*color:(#[0-9A-Fa-f]{6})/g)].map((m) => m[1]!));
    expect(colores.size).toBeGreaterThan(0);
    for (const color of colores) {
      expect(contraste(color, "#FFFFFF"), color).toBeGreaterThanOrEqual(4.5);
      expect(contraste(color, "#E6F2FB"), color).toBeGreaterThanOrEqual(4.5);
    }
  });
});
