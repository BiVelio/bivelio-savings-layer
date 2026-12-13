import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it } from "vitest";

import { textoDeErrorDeAuth } from "@/lib/auth/error-de-auth";

import { AccesoEnviado } from "./AccesoEstado";
import {
  ESPERA_DEL_ENLACE_MS,
  avisoDelEnlacePedido,
  botonDelEnlaceApagado,
  esAltaDeCuentaExistente,
  fraseDeCuentaExistente,
  pasoAlVencerLaEspera,
  pedirEnlaceDeAcceso,
  subvistaDeEnvio,
  type AuthDelEnlace,
  type PasoDelEnlace,
} from "./alta-con-cuenta";

/**
 * EL ALTA DE QUIEN YA TENÍA CUENTA: OPCIÓN D (CEO, 13-12-2026).
 *
 * «LA OPCION D creo que es la mejor verdad? La otra es como que altera una
 * posible vulnerabilidad». Con un correo que ya tiene cuenta, el alta no crea
 * nada y lo dice («Ya tienes una cuenta», decisión del 2026-11-16, #569). Lo
 * que cambia: aquel día, además, el alta mandaba sola un enlace para entrar, y
 * con eso cualquiera que escribiera una dirección ajena hacía llegar un correo
 * a ese buzón. Ahora:
 *
 *  · el alta NO envía nada. La tarjeta dice que el correo ya tiene cuenta y
 *    que la contraseña no ha cambiado, sin afirmar que haya salido un correo;
 *  · lo principal es «Iniciar sesión», que lleva al login con el destino;
 *  · el enlace para entrar solo sale si la persona pulsa «Envíame un enlace
 *    para entrar»: sin crear cuentas (`shouldCreateUser: false`) y con el mismo
 *    `emailRedirectTo` de antes. Al salir, un aviso lo dice y el botón queda
 *    apagado 60 s (la ventana de Supabase);
 *  · si ese envío choca con el límite de correo de Supabase, sale la frase que
 *    no afirma que se haya enviado nada (ese código tiene dos causas: la espera
 *    por dirección —salió un correo hace menos de un minuto— y el tope por
 *    hora de todo el proyecto —no salió nada—);
 *  · cualquier otro error del envío sale como error, y se puede reintentar.
 *
 * AuthForm es un componente de cliente que aquí no se puede pulsar (vitest
 * corre en node, sin DOM). Se prueban las funciones que deciden —entre ellas
 * la única que llama a `signInWithOtp`, con un `auth` de mentira— con los
 * mensajes reales de los 12 idiomas, y, por el texto de la fuente, dónde las
 * enchufa AuthForm. El formulario entero no se ejercita aquí.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const mensajesDe = (loc: string) =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages & {
    auth: Record<string, string> & { errors: Record<string, string> };
  };
const lanzar = (e: Error) => {
  throw e;
};
const traductor = (loc: string) =>
  createTranslator({ locale: loc, messages: mensajesDe(loc), namespace: "auth" as never, onError: lanzar }) as unknown as (clave: string) => string;

/** Los errores con la forma que les da supabase-js (`AuthApiError`: `code`, `status`, `message`). */
const LIMITE_DE_CORREO = Object.assign(new Error("For security purposes, you can only request this after 52 seconds."), {
  name: "AuthApiError",
  status: 429,
  code: "over_email_send_rate_limit",
});
/** El otro caso con el MISMO código: el tope de correos por hora de todo el proyecto. Ahí no salió nada. */
const TOPE_DEL_PROYECTO = Object.assign(new Error("email rate limit exceeded"), {
  name: "AuthApiError",
  status: 429,
  code: "over_email_send_rate_limit",
});
const LIMITES_DE_CORREO = [LIMITE_DE_CORREO, TOPE_DEL_PROYECTO];
const OTROS_ERRORES = [
  Object.assign(new Error("Request rate limit reached"), { name: "AuthApiError", status: 429, code: "over_request_rate_limit" }),
  Object.assign(new Error("Signups not allowed for otp"), { name: "AuthApiError", status: 422, code: "otp_disabled" }),
  Object.assign(new Error("Unexpected failure, please check server logs"), { name: "AuthApiError", status: 500, code: "unexpected_failure" }),
  Object.assign(new Error("Failed to fetch"), { name: "AuthRetryableFetchError", status: 0 }),
  new Error("sin código"),
];

/** Un `supabase.auth` de mentira: apunta con qué se le llamó y contesta lo que se le diga. */
function authDeMentira(error: unknown = null) {
  const llamadas: unknown[] = [];
  const auth: AuthDelEnlace = {
    async signInWithOtp(credenciales) {
      llamadas.push(credenciales);
      return { error };
    },
  };
  return { auth, llamadas };
}

const CORREO = "ana@empresa.es";
const REDIRECT = "https://app.untwice.com/auth/callback?next=%2Fes%2Fdashboard%3Fplan%3Dpro%26period%3Dyearly";

/**
 * Lo que hace AuthForm al pulsar «Envíame un enlace para entrar», igual que
 * `pedirEnlace`: el paso nuevo de la tarjeta, o el error en el `catch`.
 */
async function trasPulsarElBoton(loc: string, errorDelEnlace: unknown) {
  const t = traductor(loc);
  const { auth, llamadas } = authDeMentira(errorDelEnlace);
  let enlace: { paso: PasoDelEnlace; error?: string };
  try {
    const aviso = await pedirEnlaceDeAcceso(auth, CORREO, REDIRECT);
    enlace = { paso: aviso === "existingAccountLinkRecent" ? "limite" : "enviado" };
  } catch (err) {
    enlace = { paso: "error", error: textoDeErrorDeAuth(err, t) };
  }
  return { enlace, frase: t(fraseDeCuentaExistente(enlace.paso)), llamadas, t };
}

/** El texto tal como lo escapa React en el HTML. */
const enHtml = (s: string) => renderToStaticMarkup(createElement("span", null, s)).slice("<span>".length, -"</span>".length);

/** La palabra con la que cada idioma dice «te hemos enviado» en esta tarjeta. */
const HEMOS_ENVIADO: Record<(typeof LOCALES)[number], RegExp> = {
  ca: /enviat/i,
  de: /geschickt/i,
  en: /\bsent\b/i,
  es: /enviado/i,
  fr: /envoyé/i,
  id: /telah mengirim/i,
  it: /inviato/i,
  nl: /gestuurd/i,
  pl: /wysłaliśmy/i,
  pt: /enviámos/i,
  tr: /gönderdik/i,
  vi: /đã gửi/i,
};

describe("el enlace para entrar solo sale cuando se pide: `pedirEnlaceDeAcceso`", () => {
  it("llama UNA vez a `signInWithOtp`, sin crear cuentas y con el `emailRedirectTo` que se le pasa, tal cual", async () => {
    const { auth, llamadas } = authDeMentira();
    await expect(pedirEnlaceDeAcceso(auth, CORREO, REDIRECT)).resolves.toBe("existingAccountLinkSent");
    expect(llamadas).toEqual([{ email: CORREO, options: { shouldCreateUser: false, emailRedirectTo: REDIRECT } }]);
  });

  it("con el límite de envío de correo (sus dos causas) devuelve la frase del límite; con otro error, lanza", async () => {
    for (const limite of LIMITES_DE_CORREO) {
      const { auth, llamadas } = authDeMentira(limite);
      await expect(pedirEnlaceDeAcceso(auth, CORREO, REDIRECT), limite.message).resolves.toBe("existingAccountLinkRecent");
      expect(llamadas).toHaveLength(1);
    }
    for (const error of OTROS_ERRORES) {
      await expect(pedirEnlaceDeAcceso(authDeMentira(error).auth, CORREO, REDIRECT), error.message).rejects.toBe(error);
    }
  });

  it("el código tiene que ser ese, exacto, y venir en `code`: el mensaje no cuenta", () => {
    for (const sinError of [null, undefined]) expect(avisoDelEnlacePedido(sinError)).toBe("existingAccountLinkSent");
    for (const limite of LIMITES_DE_CORREO) expect(avisoDelEnlacePedido(limite), limite.message).toBe("existingAccountLinkRecent");
    for (const error of OTROS_ERRORES) expect(() => avisoDelEnlacePedido(error), error.message).toThrow(error);
    for (const casi of [{ code: "OVER_EMAIL_SEND_RATE_LIMIT" }, { code: 429 }, { message: "over_email_send_rate_limit" }, "over_email_send_rate_limit"]) {
      expect(() => avisoDelEnlacePedido(casi), JSON.stringify(casi)).toThrow();
    }
  });
});

describe("al pulsar «Envíame un enlace para entrar»", () => {
  for (const loc of LOCALES) {
    it(`${loc}: si choca con el límite de envío, la tarjeta «${mensajesDe(loc).auth.sentTitleExisting}» cambia de frase; no sale «${mensajesDe(loc).auth.errors.rateLimit}»`, async () => {
      const a = mensajesDe(loc).auth;
      // Las dos causas del límite dan lo mismo: el `message` no cuenta.
      expect((await trasPulsarElBoton(loc, TOPE_DEL_PROYECTO)).enlace).toEqual((await trasPulsarElBoton(loc, LIMITE_DE_CORREO)).enlace);
      const { enlace, frase, t } = await trasPulsarElBoton(loc, LIMITE_DE_CORREO);
      expect(enlace).toEqual({ paso: "limite" });
      expect(frase).toBe(a.existingAccountLinkRecent);
      expect(frase).not.toBe(a.errors.rateLimit);
      // La tarjeta que pinta AuthForm en ese paso: el título de la cuenta
      // existente y la frase del límite; ni el error ni «te hemos enviado».
      const html = renderToStaticMarkup(createElement(AccesoEnviado, { icono: "correo", nivel: 1, titulo: t("sentTitleExisting"), correo: CORREO }, frase));
      expect(html).toContain(`>${enHtml(a.sentTitleExisting!)}</h1>`);
      expect(html).toContain(enHtml(a.existingAccountLinkRecent!));
      expect(html).not.toContain(enHtml(a.errors.rateLimit!));
      expect(html).not.toContain(enHtml(a.existingAccountLinkSent!));
      // Y el botón queda apagado la ventana de Supabase.
      expect(botonDelEnlaceApagado(enlace.paso, true)).toBe(true);
    });
  }

  it("si sale, el paso es «enviado»: la frase de la tarjeta no cambia y el aviso va aparte", async () => {
    for (const loc of LOCALES) {
      const a = mensajesDe(loc).auth;
      const { enlace, frase, llamadas } = await trasPulsarElBoton(loc, null);
      expect(enlace, loc).toEqual({ paso: "enviado" });
      expect(frase, loc).toBe(a.existingAccount);
      expect(llamadas, loc).toEqual([{ email: CORREO, options: { shouldCreateUser: false, emailRedirectTo: REDIRECT } }]);
    }
  });

  it("cualquier otro error sale como error, con el texto de siempre, y la frase de la tarjeta sigue siendo la de llegada", async () => {
    const es = mensajesDe("es").auth;
    for (const error of OTROS_ERRORES) {
      const { enlace, frase } = await trasPulsarElBoton("es", error);
      expect(enlace.paso, error.message).toBe("error");
      expect(enlace.error, error.message).toBe(textoDeErrorDeAuth(error, traductor("es")));
      expect(frase, error.message).toBe(es.existingAccount);
      // Tras un error que no es el límite se puede reintentar enseguida.
      expect(botonDelEnlaceApagado(enlace.paso, false), error.message).toBe(false);
    }
    // El otro límite (de peticiones, no de correo) no es el de envío: «Demasiados intentos».
    expect((await trasPulsarElBoton("es", OTROS_ERRORES[0])).enlace.error).toBe(es.errors.rateLimit);
    expect((await trasPulsarElBoton("es", OTROS_ERRORES[3])).enlace.error).toBe(es.errors.network);
  });
});

describe("el botón del enlace: cuándo está apagado y qué frase lleva la tarjeta", () => {
  it("apagado mientras envía y mientras dura la espera; encendido al llegar y tras un error", () => {
    expect(botonDelEnlaceApagado("sin-pedir", false)).toBe(false);
    expect(botonDelEnlaceApagado("enviando", false)).toBe(true);
    expect(botonDelEnlaceApagado("error", false)).toBe(false);
    for (const paso of ["sin-pedir", "enviando", "enviado", "limite", "error"] as const) expect(botonDelEnlaceApagado(paso, true), paso).toBe(true);
    // Pasada la espera, se puede pedir otro.
    expect(botonDelEnlaceApagado("enviado", false)).toBe(false);
    expect(botonDelEnlaceApagado("limite", false)).toBe(false);
  });

  it("la espera es, como poco, la ventana de Supabase: 60 s", () => {
    expect(ESPERA_DEL_ENLACE_MS).toBeGreaterThanOrEqual(60_000);
  });

  it("al vencer la espera, el límite vuelve a «sin pedir» (y con él la frase de llegada); lo demás se queda", () => {
    expect(pasoAlVencerLaEspera("limite")).toBe("sin-pedir");
    expect(fraseDeCuentaExistente(pasoAlVencerLaEspera("limite"))).toBe("existingAccount");
    for (const paso of ["sin-pedir", "enviando", "enviado", "error"] as const) expect(pasoAlVencerLaEspera(paso), paso).toBe(paso);
    // Con el botón encendido no queda nunca la frase «ahora no podemos enviarte otro».
    for (const paso of ["sin-pedir", "enviando", "enviado", "limite", "error"] as const) {
      const despues = pasoAlVencerLaEspera(paso);
      if (!botonDelEnlaceApagado(despues, false)) expect(fraseDeCuentaExistente(despues), paso).toBe("existingAccount");
    }
  });

  it("solo el límite cambia la frase de la tarjeta", () => {
    expect(fraseDeCuentaExistente("limite")).toBe("existingAccountLinkRecent");
    for (const paso of ["sin-pedir", "enviando", "enviado", "error"] as const) expect(fraseDeCuentaExistente(paso), paso).toBe("existingAccount");
  });
});

describe("qué subvista toca según el aviso", () => {
  it("la frase de la cuenta existente da «existente»; el alta nueva y la recuperación, las suyas; un error o un texto ajeno, ninguna", () => {
    for (const loc of LOCALES) {
      const a = mensajesDe(loc).auth;
      const t = traductor(loc);
      const de = (type: "error" | "info" | "idle", text: string) => subvistaDeEnvio({ type, text }, t);
      expect(de("info", a.existingAccount!), loc).toBe("existente");
      expect(de("info", a.checkEmail!), loc).toBe("nueva");
      expect(de("info", a.resetEmailSent!), loc).toBe("recuperacion");
      expect(de("info", "otra cosa"), loc).toBeNull();
      expect(de("error", a.existingAccount!), loc).toBeNull();
      expect(de("idle", ""), loc).toBeNull();
      // El aviso de «enviado» y la frase del límite no abren la tarjeta: la abre el alta.
      expect(de("info", a.existingAccountLinkSent!), loc).toBeNull();
      expect(de("info", a.existingAccountLinkRecent!), loc).toBeNull();
    }
  });
});

describe("los textos de la tarjeta «Ya tienes una cuenta», en los 12 idiomas", () => {
  /** «Tu contraseña no ha cambiado.», la última frase de las dos. */
  const frase = (loc: string) => {
    const reciente = mensajesDe(loc).auth.existingAccountLinkRecent!;
    return reciente.slice(reciente.lastIndexOf(". ", reciente.length - 2) + 2);
  };

  it("la frase de llegada y la del límite acaban diciendo que la contraseña no ha cambiado, con las mismas palabras", () => {
    for (const loc of LOCALES) {
      const a = mensajesDe(loc).auth;
      expect(frase(loc).length, loc).toBeGreaterThan(10);
      expect(a.existingAccount!.endsWith(` ${frase(loc)}`), loc).toBe(true);
      expect(a.existingAccountLinkRecent!.endsWith(` ${frase(loc)}`), loc).toBe(true);
      expect(a.existingAccountLinkRecent, loc).not.toBe(a.existingAccount);
      // Las dos empiezan igual: «Este correo ya tiene una cuenta.»
      const primera = a.existingAccount!.slice(0, a.existingAccount!.indexOf(". ") + 1);
      expect(primera.length, loc).toBeGreaterThan(10);
      expect(a.existingAccountLinkRecent!.startsWith(`${primera} `), loc).toBe(true);
      // Ninguna nombra la casa ni otros productos.
      for (const texto of [a.existingAccount!, a.existingAccountLinkRecent!, a.existingAccountSendLink!, a.existingAccountLinkSent!]) {
        expect(texto, loc).not.toMatch(/UnTwice|BiVelio|Shield|Privacy|GPOS/);
      }
      // La clave del envío automático ya no existe.
      expect(a.existingAccountLoginLink, loc).toBeUndefined();
    }
    expect(frase("es")).toBe("Tu contraseña no ha cambiado.");
    expect(frase("en")).toBe("Your password hasn't changed.");
  });

  it("al llegar, la tarjeta NO dice que se haya enviado nada; solo el aviso de después de pulsar lo dice", () => {
    for (const loc of LOCALES) {
      const a = mensajesDe(loc).auth;
      expect(a.existingAccount, loc).not.toMatch(HEMOS_ENVIADO[loc]);
      expect(a.existingAccountLinkRecent, loc).not.toMatch(HEMOS_ENVIADO[loc]);
      expect(a.existingAccountSendLink, loc).not.toMatch(HEMOS_ENVIADO[loc]);
      // La búsqueda ve lo que busca (si no, lo de arriba no probaría nada).
      expect(a.existingAccountLinkSent, loc).toMatch(HEMOS_ENVIADO[loc]);
    }
  });

  it("es/en: los textos, literales", () => {
    const es = mensajesDe("es").auth;
    const en = mensajesDe("en").auth;
    expect(es.existingAccount).toBe(
      "Este correo ya tiene una cuenta. Inicia sesión con tu contraseña o pide un enlace para entrar sin ella. Tu contraseña no ha cambiado.",
    );
    expect(es.existingAccountSendLink).toBe("Envíame un enlace para entrar");
    expect(es.existingAccountLinkSent).toBe("Te hemos enviado un enlace para entrar: revisa tu correo (y la carpeta de spam).");
    expect(es.existingAccountLinkRecent).toBe(
      "Este correo ya tiene una cuenta. Ahora mismo no podemos enviarte otro enlace: si acabas de recibir uno para entrar, úsalo; si no, inicia sesión con tu contraseña. Tu contraseña no ha cambiado.",
    );
    expect(en.existingAccount).toBe(
      "This email already has an account. Sign in with your password, or ask for a link to sign in without it. Your password hasn't changed.",
    );
    expect(en.existingAccountSendLink).toBe("Email me a sign-in link");
    expect(en.existingAccountLinkSent).toBe("We've sent you a sign-in link: check your inbox (and your spam folder).");
    expect(en.existingAccountLinkRecent).toBe(
      "This email already has an account. We can't send you another link right now: if you've just received a sign-in link, use it; otherwise, sign in with your password. Your password hasn't changed.",
    );
    // Con el tope de todo el proyecto no ha salido nada: ni «te hemos enviado» ni «we sent».
    expect(es.existingAccountLinkRecent).not.toMatch(/hemos enviado|te enviamos/i);
    expect(en.existingAccountLinkRecent).not.toMatch(/we(?:'ve| have)? sent/i);
  });
});

describe("¿es el alta de una cuenta que ya existía?", () => {
  it("cuenta existente = `identities` VACÍO; ausente, nulo o con algo dentro es un alta normal", () => {
    expect(esAltaDeCuentaExistente({ user: { identities: [] } })).toBe(true);
    for (const normal of [{ user: { identities: [{ id: "i1" }] } }, { user: { identities: null } }, { user: {} }, { user: null }, {}, null, undefined]) {
      expect(esAltaDeCuentaExistente(normal), JSON.stringify(normal)).toBe(false);
    }
  });
});

describe("AuthForm: dónde está enchufado", () => {
  const fuente = readFileSync(new URL("../AuthForm.tsx", import.meta.url), "utf8");
  /** Todo `onSubmit`: desde su cabecera hasta la función siguiente. */
  const alEnviar = fuente.slice(fuente.indexOf("async function onSubmit(e: React.FormEvent) {"), fuente.indexOf("function reiniciarEnlace() {"));
  /** La rama del alta con una cuenta que ya existía. */
  const rama = fuente.slice(fuente.indexOf("if (esAltaDeCuentaExistente(data)) {"), fuente.indexOf('setMsg({ type: "info", text: t("checkEmail") });'));
  /** Todo `pedirEnlace`, lo que hace el botón. */
  const alPulsar = fuente.slice(fuente.indexOf("async function pedirEnlace() {"), fuente.indexOf('const enReset = view === "reset";'));

  it("EL ALTA NO ENVÍA EL ENLACE: en todo `onSubmit` no hay ni `signInWithOtp` ni `pedirEnlace`", () => {
    expect(alEnviar.length).toBeGreaterThan(1000);
    expect(rama.length).toBeGreaterThan(100);
    expect(alEnviar).toContain(rama);
    expect(alEnviar).not.toMatch(/signInWithOtp|pedirEnlace\(|pedirEnlaceDeAcceso/);
    // AuthForm no llama a `signInWithOtp` en ningún sitio: solo a través de la función probada arriba…
    expect(fuente).not.toContain("signInWithOtp");
    // …y esa función solo se llama una vez, dentro de `pedirEnlace`.
    expect(fuente.match(/pedirEnlaceDeAcceso\(/g)).toHaveLength(1);
    expect(alPulsar).toContain("const aviso = await pedirEnlaceDeAcceso(createClient().auth, email, redirectDelEnlace);");
    // Lo que hace la rama: guardar adónde llevaría el enlace y abrir la tarjeta. Nada que espere a la red.
    expect(rama).toContain('setMsg({ type: "info", text: t("existingAccount") });');
    expect(rama).not.toMatch(/\bawait\b/);
    // La condición vive en la función probada arriba, no copiada en el formulario.
    expect(fuente).not.toContain("identities.length");
  });

  it("en toda la web, `signInWithOtp` solo se llama desde `pedirEnlaceDeAcceso`", () => {
    const WEB = fileURLToPath(new URL("../../../", import.meta.url));
    const conLaLlamada: string[] = [];
    const recorrer = (dir: string) => {
      for (const e of readdirSync(dir)) {
        if (e === "node_modules" || e === ".next" || e === "vendor" || e === "messages") continue;
        const p = join(dir, e);
        if (statSync(p).isDirectory()) recorrer(p);
        else if (/\.tsx?$/.test(e) && !e.includes(".test.") && /\.signInWithOtp\(/.test(readFileSync(p, "utf8"))) conLaLlamada.push(p.slice(WEB.length));
      }
    };
    recorrer(WEB);
    expect(conLaLlamada).toEqual(["app/components/acceso/alta-con-cuenta.ts"]);
  });

  it("`pedirEnlace` solo sale del botón «Envíame un enlace para entrar»", () => {
    // Una definición y un único uso: el `onClick` del botón. Ningún efecto ni otra función lo llama.
    expect(fuente.match(/\bpedirEnlace\(/g)).toHaveLength(1);
    expect(fuente.match(/=\{pedirEnlace\}/g)).toHaveLength(1);
    expect(fuente).toMatch(
      /<button\s+type="button"\s+className="btn btn-ghost btn-block"\s+aria-disabled=\{enlaceApagado \|\| undefined\}\s+aria-busy=\{enlace\.paso === "enviando" \|\| undefined\}\s+onClick=\{pedirEnlace\}\s*>[^]*?\{enlace\.paso === "enviando" \? t\("working"\) : t\("existingAccountSendLink"\)\}\s*<\/button>/,
    );
    expect(fuente).toContain("const enlaceApagado = botonDelEnlaceApagado(enlace.paso, enlaceEnEspera);");
    // Apagado de verdad: `pedirEnlace` no hace nada si no toca.
    expect(alPulsar).toContain("if (!redirectDelEnlace || pidiendoEnlace.current || botonDelEnlaceApagado(enlace.paso, enlaceEnEspera)) return;");
  });

  it("el enlace lleva al MISMO sitio que antes: el `next` saneado y en el idioma de la página, sin los identificadores del anuncio", () => {
    expect(rama).toContain("setRedirectDelEnlace(`${window.location.origin}/auth/callback?next=${nextSignup}`);");
    expect(alEnviar).toContain("const nextSignup = encodeURIComponent(destino ? nextEnElIdioma(destino, locale) : `/${locale}/dashboard`);");
    expect(alEnviar.indexOf("const nextSignup = ")).toBeLessThan(alEnviar.indexOf("setRedirectDelEnlace("));
    // Solo esa línea lo escribe (y «Usar otro correo» no lo necesita borrar: el alta siguiente lo pisa).
    expect(fuente.match(/setRedirectDelEnlace\(/g)).toHaveLength(1);
  });

  it("tras «enviado» o «límite», el botón queda apagado la ventana de Supabase; tras otro error, no", () => {
    expect(alPulsar).toMatch(
      /setEnlaceEnEspera\(true\);[^]*?relojDelEnlace\.current = setTimeout\(\(\) => \{\s*setEnlaceEnEspera\(false\);\s*setEnlace\(\(antes\) => \(\{ \.\.\.antes, paso: pasoAlVencerLaEspera\(antes\.paso\) \}\)\);\s*\}, ESPERA_DEL_ENLACE_MS\);\s*setEnlace\(\{ paso: aviso === "existingAccountLinkRecent" \? "limite" : "enviado" \}\);/,
    );
    const elCatch = alPulsar.slice(alPulsar.indexOf("} catch (err) {"));
    expect(elCatch).toContain('setEnlace({ paso: "error", error: textoDeErrorDeAuth(err, t) });');
    expect(elCatch).not.toContain("setEnlaceEnEspera(true)");
  });

  it("la tarjeta: la frase sale de `fraseDeCuentaExistente`, el aviso de «enviado» solo en ese paso, e «Iniciar sesión» es lo principal y conserva el destino", () => {
    expect(fuente).toContain("const enviado = subvistaDeEnvio(msg, t);");
    expect(fuente).toContain('{enviado === "existente" ? t(fraseDeCuentaExistente(enlace.paso)) : msg.text}');
    expect(fuente).toContain('{enlace.paso === "enviado" ? <MensajeDeAcceso tipo="info">{t("existingAccountLinkSent")}</MensajeDeAcceso> : null}');
    expect(fuente).toContain('{enlace.paso === "error" && enlace.error ? <MensajeDeAcceso tipo="error">{enlace.error}</MensajeDeAcceso> : null}');
    expect(fuente).toMatch(/<EnlaceConDestino a="\/login" className="btn btn-primary btn-block">\s*\{t\("signIn"\)\}\s*<\/EnlaceConDestino>/);
    // «Iniciar sesión» va antes que el botón del enlace, y «Usar otro correo» sigue ahí.
    expect(fuente.indexOf('<EnlaceConDestino a="/login" className="btn btn-primary btn-block">')).toBeLessThan(fuente.indexOf("onClick={pedirEnlace}"));
    expect(fuente).toContain('{enviado === "recuperacion" ? t("backToLogin") : t("useAnotherEmail")}');
    // El destino: el enlace al login lleva el `next` saneado, y el login navega a él al entrar.
    const enlace = readFileSync(new URL("./EnlaceConDestino.tsx", import.meta.url), "utf8");
    expect(enlace).toContain("const limpio = safeNextPath(pedido);");
    expect(enlace).toContain("href={next ? { pathname: a, query: { next } } : a}");
    expect(fuente).toMatch(/await supabase\.auth\.signInWithPassword\(\{ email, password \}\);\s*if \(error\) throw error;\s*if \(destino\) \{[^]*?window\.location\.assign\(destino\);/);
  });

  it("el comentario lleva la decisión del 13-12 con su frase, y ya no dice que se manda un enlace", () => {
    // Sin los saltos de línea del comentario, la frase entera.
    expect(fuente.replace(/\s*\n\s*\/\/ /g, " ")).toContain("«LA OPCION D creo que es la mejor verdad? La otra es como que altera una posible vulnerabilidad»");
    expect(fuente).toContain("AQUÍ YA NO SE ENVÍA NADA");
    expect(fuente).not.toMatch(/se le dice la\s+\/\/ verdad Y se le manda un enlace de acceso/);
    expect(fuente).not.toMatch(/el alta manda un enlace para entrar/);
  });
});
