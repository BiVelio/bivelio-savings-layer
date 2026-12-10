import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";

import {
  REMITENTE_ALERTAS_POR_DEFECTO,
  REMITENTE_POR_DEFECTO,
  REMITENTE_SAVINGS_POR_DEFECTO,
  RESPUESTAS_POR_DEFECTO,
  esRemitenteValido,
  remitente,
  remitenteDe,
  remitenteDeAlertas,
  responderA,
} from "./remitente";

/**
 * El remitente configurable (independencia de Privacy: Savings con su propia
 * cuenta de Resend). Lo primero que se fija es que SIN variables todo sale
 * exactamente como antes de este cambio.
 */

afterEach(() => vi.restoreAllMocks());

describe("remitente — apagado (hoy)", () => {
  it("sin variables, los valores que estaban escritos en el código", () => {
    expect(REMITENTE_POR_DEFECTO).toBe("BiVelio <no-reply@bivelio.com>");
    expect(RESPUESTAS_POR_DEFECTO).toBe("support@bivelio.com");
    // Savings es UnTwice desde el 10-12-2026: mismo buzón, otro nombre (antes
    // «BiVelio <no-reply@…>» y «BiVelio Savings <alertas@…>»).
    expect(REMITENTE_SAVINGS_POR_DEFECTO).toBe("UnTwice <no-reply@bivelio.com>");
    expect(REMITENTE_ALERTAS_POR_DEFECTO).toBe("UnTwice <alertas@bivelio.com>");
    expect(remitente({})).toBe(REMITENTE_POR_DEFECTO);
    expect(responderA({})).toBe(RESPUESTAS_POR_DEFECTO);
    expect(remitenteDeAlertas({})).toBe(REMITENTE_ALERTAS_POR_DEFECTO);
  });

  it("vacías o con espacios cuentan como no puestas", () => {
    const env = { BVSALA_CORREO_REMITENTE: "  ", BVSALA_CORREO_RESPONDER_A: "", BVSALA_CORREO_REMITENTE_ALERTAS: " " };
    expect(remitente(env)).toBe(REMITENTE_POR_DEFECTO);
    expect(responderA(env)).toBe(RESPUESTAS_POR_DEFECTO);
    expect(remitenteDeAlertas(env)).toBe(REMITENTE_ALERTAS_POR_DEFECTO);
  });
});

describe("remitente — encendido", () => {
  it("una dirección o «Nombre <dirección>» se usa tal cual", () => {
    expect(remitente({ BVSALA_CORREO_REMITENTE: "BiVelio Savings <no-reply@correo.savings.bivelio.com>" })).toBe(
      "BiVelio Savings <no-reply@correo.savings.bivelio.com>",
    );
    expect(responderA({ BVSALA_CORREO_RESPONDER_A: "soporte@savings.bivelio.com" })).toBe("soporte@savings.bivelio.com");
  });

  it("las alertas: su variable, si no la general, si no la de siempre", () => {
    expect(remitenteDeAlertas({ BVSALA_CORREO_REMITENTE_ALERTAS: "Alertas <a@x.example>", BVSALA_CORREO_REMITENTE: "b@y.example" })).toBe(
      "Alertas <a@x.example>",
    );
    expect(remitenteDeAlertas({ BVSALA_CORREO_REMITENTE: "b@y.example" })).toBe("b@y.example");
  });

  it("⛔ un valor inválido se ignora con aviso y deja el de siempre", () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const malo of [
      "no-reply@bivelio.com\r\nBcc: alguien@fuera.example", // inyección de cabeceras
      "sin-arroba.bivelio.com",
      "Nombre <no-reply@bivelio>", // dominio sin punto
      "a@b.example, c@d.example", // dos direcciones
      "Nombre sin dirección",
      `${"x".repeat(200)}@bivelio.com`,
    ]) {
      expect(esRemitenteValido(malo), malo).toBe(false);
      expect(remitente({ BVSALA_CORREO_REMITENTE: malo }), malo).toBe(REMITENTE_POR_DEFECTO);
    }
    expect(aviso).toHaveBeenCalled();
  });
});

describe("remitenteDe — el remitente de cada producto", () => {
  const PRODUCTOS = ["savings", "privacy", "gpos"] as const;
  const PROPIO = "UnTwice <no-reply@correo.untwice.example>";

  it("sin variables: Savings sale como UnTwice; Privacy/Shield y GPOS, como siempre", () => {
    expect(remitenteDe("savings", {})).toBe("UnTwice <no-reply@bivelio.com>");
    expect(remitenteDe("savings", { BVSALA_CORREO_REMITENTE_SAVINGS: "  " })).toBe(REMITENTE_SAVINGS_POR_DEFECTO);
    for (const p of ["privacy", "gpos"] as const) {
      expect(remitenteDe(p, {}), p).toBe(REMITENTE_POR_DEFECTO);
      expect(remitenteDe(p, { BVSALA_CORREO_REMITENTE_SAVINGS: "  " }), p).toBe(REMITENTE_POR_DEFECTO);
    }
  });

  it("con el general puesto, los tres salen con el general (lo mismo que devuelve `remitente()`)", () => {
    // El día de pasar a la clave propia de Savings (limitada a su subdominio), un
    // nombre por defecto en bivelio.com no saldría: manda lo que se configure.
    const env = { BVSALA_CORREO_REMITENTE: "b@y.example" };
    for (const p of PRODUCTOS) expect(remitenteDe(p, env), p).toBe(remitente(env));
  });

  it("con la variable de Savings, solo cambia Savings; Privacy/Shield y GPOS siguen con el general", () => {
    const env = { BVSALA_CORREO_REMITENTE_SAVINGS: PROPIO };
    expect(remitenteDe("savings", env)).toBe(PROPIO);
    expect(remitenteDe("privacy", env)).toBe(REMITENTE_POR_DEFECTO);
    expect(remitenteDe("gpos", env)).toBe(REMITENTE_POR_DEFECTO);

    const conGeneral = { ...env, BVSALA_CORREO_REMITENTE: "b@y.example" };
    expect(remitenteDe("savings", conGeneral)).toBe(PROPIO);
    expect(remitenteDe("privacy", conGeneral)).toBe("b@y.example");
    expect(remitenteDe("gpos", conGeneral)).toBe("b@y.example");
    // Y el remitente general y el de alertas no la leen.
    expect(remitente(env)).toBe(REMITENTE_POR_DEFECTO);
    expect(remitenteDeAlertas(env)).toBe(REMITENTE_ALERTAS_POR_DEFECTO);
  });

  it("⛔ un valor inválido se ignora con aviso: Savings queda con el general o, sin él, con UnTwice", () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const malo = "UnTwice <no-reply@bivelio.com>\r\nBcc: alguien@fuera.example";
    expect(remitenteDe("savings", { BVSALA_CORREO_REMITENTE_SAVINGS: malo })).toBe(REMITENTE_SAVINGS_POR_DEFECTO);
    expect(remitenteDe("savings", { BVSALA_CORREO_REMITENTE_SAVINGS: malo, BVSALA_CORREO_REMITENTE: "b@y.example" })).toBe("b@y.example");
    expect(aviso).toHaveBeenCalled();
  });
});

describe("los cuatro sitios que mandan correo usan el remitente configurable", () => {
  const WEB = new URL("../../", import.meta.url);
  it.each([
    ["app/api/auth/correo/route.ts", ["from: remitenteDe(producto)", "reply_to: responderA()"]],
    ["lib/correo/invitacion.ts", ["from: remitenteDe(\"savings\")", "reply_to: responderA()"]],
    ["app/api/contacto/route.ts", ["from: remitente()"]],
    ["lib/observabilidad/alerta.ts", ["from: remitenteDeAlertas()"]],
  ])("%s", (fichero, trozos) => {
    const fuente = readFileSync(new URL(fichero, WEB), "utf8");
    for (const t of trozos) expect(fuente).toContain(t);
    // Ni una dirección de remitente escrita a mano.
    expect(fuente).not.toMatch(/from:\s*["'`]/);
  });
});
