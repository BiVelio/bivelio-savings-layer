import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it } from "vitest";

import { textoDeErrorDeAuth } from "@/lib/auth/error-de-auth";

import { AccesoEnviado } from "./AccesoEstado";
import { avisoDeCuentaExistente, esAltaDeCuentaExistente, subvistaDeEnvio } from "./alta-con-cuenta";

/**
 * EL ALTA DE QUIEN YA TENÍA CUENTA (13-12-2026).
 *
 * Con un correo que ya tiene cuenta, el alta no crea nada: dice «Ya tienes una
 * cuenta» y manda un enlace para entrar (decisión del dueño del 2026-11-16,
 * #569). Eso se mantiene. Lo que se fija aquí es lo que lo rodeaba:
 *
 *  · si ese segundo envío choca con el límite de correo de Supabase, la
 *    pantalla decía «Demasiados intentos seguidos» y callaba que la cuenta
 *    existía. Ahora sale la misma tarjeta, con otra frase. Ese límite tiene dos
 *    causas con el MISMO código: la espera por dirección (salió un correo hace
 *    menos de un minuto) y el tope por hora de todo el proyecto (no salió
 *    nada). La frase es verdad en las dos: no afirma que se haya enviado nada;
 *  · la tarjeta no decía qué pasaba con la contraseña recién escrita: no se
 *    guarda, y ahora lo dice («Tu contraseña no ha cambiado»);
 *  · cualquier otro error del segundo paso sigue saliendo como error.
 *
 * El envío vive en AuthForm (un componente de cliente que aquí no se puede
 * pulsar: vitest corre en node, sin DOM). Se prueban las funciones puras que
 * deciden —¿es una cuenta existente?, qué frase toca, qué subvista— con los
 * mensajes reales de los 12 idiomas, y, por el texto de la fuente, que AuthForm
 * las usa en ese orden. El formulario entero no se ejercita aquí.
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

/**
 * Lo que hace el alta con la respuesta del segundo paso, igual que AuthForm:
 * el aviso de éxito con la frase que toque, o el error en el `catch`.
 */
function trasElSegundoPaso(loc: string, errorDelEnlace: unknown) {
  const t = traductor(loc);
  let msg: { type: "error" | "info"; text: string };
  try {
    msg = { type: "info", text: t(avisoDeCuentaExistente(errorDelEnlace)) };
  } catch (err) {
    msg = { type: "error", text: textoDeErrorDeAuth(err, t) };
  }
  return { msg, subvista: subvistaDeEnvio(msg, t), t };
}

/** El texto tal como lo escapa React en el HTML. */
const enHtml = (s: string) => renderToStaticMarkup(createElement("span", null, s)).slice("<span>".length, -"</span>".length);

describe("el segundo paso del alta choca con el límite de envío de correo", () => {
  for (const loc of LOCALES) {
    it(`${loc}: sale la tarjeta «${mensajesDe(loc).auth.sentTitleExisting}», no «${mensajesDe(loc).auth.errors.rateLimit}»`, () => {
      const a = mensajesDe(loc).auth;
      // Las dos causas del límite dan lo mismo: el `message` no cuenta.
      expect(trasElSegundoPaso(loc, TOPE_DEL_PROYECTO).msg).toEqual(trasElSegundoPaso(loc, LIMITE_DE_CORREO).msg);
      const { msg, subvista, t } = trasElSegundoPaso(loc, LIMITE_DE_CORREO);
      expect(msg.type).toBe("info");
      expect(msg.text).toBe(a.existingAccountLinkRecent);
      expect(msg.text).not.toBe(a.errors.rateLimit);
      expect(subvista).toBe("existente");
      // La tarjeta que pinta AuthForm con esa subvista: el título de la cuenta
      // existente y la frase nueva; ni el error ni la frase del enlace recién enviado.
      const html = renderToStaticMarkup(
        createElement(AccesoEnviado, { icono: "correo", nivel: 1, titulo: t("sentTitleExisting"), correo: "ana@empresa.es" }, msg.text),
      );
      expect(html).toContain(`>${enHtml(a.sentTitleExisting!)}</h1>`);
      expect(html).toContain(enHtml(a.existingAccountLinkRecent!));
      expect(html).not.toContain(enHtml(a.errors.rateLimit!));
      expect(html).not.toContain(enHtml(a.existingAccountLoginLink!));
    });
  }

  it("sin error, la tarjeta de siempre: el enlace salió ahora", () => {
    for (const loc of LOCALES) {
      for (const sinError of [null, undefined]) {
        const { msg, subvista } = trasElSegundoPaso(loc, sinError);
        expect(msg, loc).toEqual({ type: "info", text: mensajesDe(loc).auth.existingAccountLoginLink });
        expect(subvista, loc).toBe("existente");
      }
    }
  });

  it("cualquier otro error del segundo paso sigue saliendo como error, sin tarjeta", () => {
    for (const error of OTROS_ERRORES) {
      expect(() => avisoDeCuentaExistente(error), error.message).toThrow(error);
      const { msg, subvista } = trasElSegundoPaso("es", error);
      expect(msg.type, error.message).toBe("error");
      expect(subvista, error.message).toBeNull();
    }
    const es = mensajesDe("es").auth;
    // El otro límite (de peticiones, no de correo) no prueba que saliera un correo: «Demasiados intentos».
    expect(trasElSegundoPaso("es", OTROS_ERRORES[0]).msg.text).toBe(es.errors.rateLimit);
    expect(trasElSegundoPaso("es", OTROS_ERRORES[3]).msg.text).toBe(es.errors.network);
    // El código tiene que ser ese, exacto, y venir en `code`: el mensaje no cuenta.
    for (const casi of [{ code: "OVER_EMAIL_SEND_RATE_LIMIT" }, { code: 429 }, { message: "over_email_send_rate_limit" }, "over_email_send_rate_limit"]) {
      expect(() => avisoDeCuentaExistente(casi), JSON.stringify(casi)).toThrow();
    }
  });
});

describe("qué subvista toca según el aviso", () => {
  it("las dos frases de la cuenta existente dan «existente»; el alta nueva y la recuperación, las suyas; un error o un texto ajeno, ninguna", () => {
    for (const loc of LOCALES) {
      const a = mensajesDe(loc).auth;
      const t = traductor(loc);
      const de = (type: "error" | "info" | "idle", text: string) => subvistaDeEnvio({ type, text }, t);
      expect(de("info", a.existingAccountLoginLink!), loc).toBe("existente");
      expect(de("info", a.existingAccountLinkRecent!), loc).toBe("existente");
      expect(de("info", a.checkEmail!), loc).toBe("nueva");
      expect(de("info", a.resetEmailSent!), loc).toBe("recuperacion");
      expect(de("info", "otra cosa"), loc).toBeNull();
      expect(de("error", a.existingAccountLinkRecent!), loc).toBeNull();
      expect(de("idle", ""), loc).toBeNull();
    }
  });
});

describe("los textos de la tarjeta «Ya tienes una cuenta», en los 12 idiomas", () => {
  /** «Tu contraseña no ha cambiado.», la última frase de las dos. */
  const frase = (loc: string) => {
    const reciente = mensajesDe(loc).auth.existingAccountLinkRecent!;
    return reciente.slice(reciente.lastIndexOf(". ", reciente.length - 2) + 2);
  };

  it("las dos frases acaban diciendo que la contraseña no ha cambiado, con las mismas palabras", () => {
    for (const loc of LOCALES) {
      const a = mensajesDe(loc).auth;
      expect(frase(loc).length, loc).toBeGreaterThan(10);
      expect(a.existingAccountLoginLink!.endsWith(` ${frase(loc)}`), loc).toBe(true);
      expect(a.existingAccountLinkRecent!.endsWith(` ${frase(loc)}`), loc).toBe(true);
      expect(a.existingAccountLinkRecent, loc).not.toBe(a.existingAccountLoginLink);
      // Ninguna nombra la casa ni otros productos.
      for (const texto of [a.existingAccountLoginLink!, a.existingAccountLinkRecent!]) {
        expect(texto, loc).not.toMatch(/UnTwice|BiVelio|Shield|Privacy|GPOS/);
      }
    }
    expect(frase("es")).toBe("Tu contraseña no ha cambiado.");
    expect(frase("en")).toBe("Your password hasn't changed.");
  });

  it("es/en: la frase del límite NO afirma que se haya enviado un correo, y da las dos salidas", () => {
    expect(mensajesDe("es").auth.existingAccountLinkRecent).toBe(
      "Este correo ya tiene una cuenta. Ahora mismo no podemos enviarte otro enlace: si acabas de recibir uno para entrar, úsalo; si no, inicia sesión con tu contraseña. Tu contraseña no ha cambiado.",
    );
    expect(mensajesDe("en").auth.existingAccountLinkRecent).toBe(
      "This email already has an account. We can't send you another link right now: if you've just received a sign-in link, use it; otherwise, sign in with your password. Your password hasn't changed.",
    );
    // Con el tope de todo el proyecto no ha salido nada: ni «te hemos enviado» ni «we sent».
    expect(mensajesDe("es").auth.existingAccountLinkRecent).not.toMatch(/hemos enviado|te enviamos/i);
    expect(mensajesDe("en").auth.existingAccountLinkRecent).not.toMatch(/we(?:'ve| have)? sent/i);
    expect(mensajesDe("es").auth.existingAccountLoginLink).toBe(
      "Este correo ya tiene una cuenta. Te hemos enviado un enlace para entrar directamente: revísalo (y la carpeta de spam) y entra sin contraseña. Tu contraseña no ha cambiado.",
    );
  });
});

describe("¿es el alta de una cuenta que ya existía?", () => {
  it("cuenta existente = `identities` VACÍO; ausente, nulo o con algo dentro es un alta normal", () => {
    expect(esAltaDeCuentaExistente({ user: { identities: [] } })).toBe(true);
    for (const normal of [{ user: { identities: [{ id: "i1" }] } }, { user: { identities: null } }, { user: {} }, { user: null }, {}, null, undefined]) {
      expect(esAltaDeCuentaExistente(normal), JSON.stringify(normal)).toBe(false);
    }
  });

  it("las dos causas del límite de correo dan la misma frase; el `message` no cuenta", () => {
    for (const limite of LIMITES_DE_CORREO) expect(avisoDeCuentaExistente(limite), limite.message).toBe("existingAccountLinkRecent");
  });
});

describe("AuthForm: dónde está enchufado", () => {
  const fuente = readFileSync(new URL("../AuthForm.tsx", import.meta.url), "utf8");

  it("el enlace de acceso se sigue mandando, sin crear cuentas, y su resultado pasa por `avisoDeCuentaExistente`", () => {
    const rama = fuente.slice(fuente.indexOf("if (esAltaDeCuentaExistente(data)) {"), fuente.indexOf('setMsg({ type: "info", text: t("checkEmail") });'));
    expect(rama).toMatch(/const \{ error: otpError \} = await supabase\.auth\.signInWithOtp\(\{\s*email,\s*options: \{\s*shouldCreateUser: false,/);
    expect(rama).toContain("const aviso = avisoDeCuentaExistente(otpError);");
    expect(rama).toContain(
      'setMsg({ type: "info", text: aviso === "existingAccountLinkRecent" ? t("existingAccountLinkRecent") : t("existingAccountLoginLink") });',
    );
    // Ya no se lanza el error a ciegas: lo decide la función (y lanza todos menos uno).
    expect(fuente).not.toContain("if (otpError) throw otpError;");
    // La condición vive en la función probada arriba, no copiada en el formulario.
    expect(fuente).not.toContain("identities.length");
    // Después del `signUp` y dentro del `try` cuyo `catch` pinta el error.
    const alta = fuente.indexOf("await supabase.auth.signUp({");
    const paso = fuente.indexOf("avisoDeCuentaExistente(otpError)");
    expect(alta).toBeGreaterThan(-1);
    expect(paso).toBeGreaterThan(alta);
    expect(paso).toBeLessThan(fuente.indexOf('setMsg({ type: "error", text: textoDeErrorDeAuth(err, t) });'));
  });

  it("la subvista sale de `subvistaDeEnvio`, y la de la cuenta existente ofrece «Iniciar sesión» con el destino", () => {
    expect(fuente).toContain("const enviado = subvistaDeEnvio(msg, t);");
    expect(fuente).toMatch(
      /\{enviado === "existente" \? \(\s*<EnlaceConDestino a="\/login" className="btn btn-ghost btn-block">\s*\{t\("signIn"\)\}\s*<\/EnlaceConDestino>\s*\) : null\}/,
    );
  });

  it("el comentario ya no dice que el alta no revela nada", () => {
    expect(fuente).not.toMatch(/ni saca más\s+\/\/\s+información de la que ya tenía/);
    expect(fuente).toMatch(/el alta SÍ deja ver que un correo\s+\/\/ tiene cuenta/);
  });
});
