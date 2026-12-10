import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";

import { locales } from "@/i18n/config";

import { CABECERA_DESTINO, conDestino, destinoDeLaPeticion, pagoDelDestino, rutaDeAccesoSinSesion } from "./destino";

/**
 * El enlace de compra con el código pre-aplicado tiene que sobrevivir a una
 * sesión ausente: pedir /es/dashboard/account?codigo=X sin sesión, pasar por el
 * acceso y aterrizar en ESA url, con su consulta. Antes se perdía dos veces.
 */
const ENLACE = "/es/dashboard/account?codigo=PROBADORES-SEPT";

describe("conDestino — el middleware pone la ruta pedida en la cabecera", () => {
  it("ruta + consulta, tal cual las pidió el navegador", () => {
    const r = conDestino(new NextRequest(`https://savings.bivelio.com${ENLACE}`, { headers: { cookie: "a=1" } }));
    expect(r.headers.get(CABECERA_DESTINO)).toBe(ENLACE);
    expect(r.headers.get("cookie")).toBe("a=1");
    expect(r.url).toBe(`https://savings.bivelio.com${ENLACE}`);
    expect(r.method).toBe("GET");
  });
  it("una cabecera que trajera el cliente se sobrescribe: no se confía en ella", () => {
    const r = conDestino(new NextRequest("https://savings.bivelio.com/es/dashboard", { headers: { [CABECERA_DESTINO]: "//evil.com" } }));
    expect(r.headers.get(CABECERA_DESTINO)).toBe("/es/dashboard");
  });
});

describe("destinoDeLaPeticion — la guardia del panel lee la cabecera", () => {
  it("devuelve la ruta pedida con su consulta", () => {
    expect(destinoDeLaPeticion(new Headers({ [CABECERA_DESTINO]: ENLACE }))).toBe(ENLACE);
  });
  it("sin cabecera, o con una fuera del origen, cae al panel (misma verja que ?next=)", () => {
    expect(destinoDeLaPeticion(new Headers())).toBe("/dashboard");
    expect(destinoDeLaPeticion(new Headers({ [CABECERA_DESTINO]: "//evil.com/x" }))).toBe("/dashboard");
    expect(destinoDeLaPeticion(new Headers({ [CABECERA_DESTINO]: "https://evil.com" }))).toBe("/dashboard");
  });
});

describe("rutaDeAccesoSinSesion — el refresco sin sesión no tira el destino", () => {
  it("lleva el destino en ?next=, codificado, para que AuthForm vuelva a él", () => {
    expect(rutaDeAccesoSinSesion(ENLACE)).toBe(`/es/login?next=${encodeURIComponent(ENLACE)}`);
    expect(decodeURIComponent(rutaDeAccesoSinSesion(ENLACE).split("next=")[1] ?? "")).toBe(ENLACE);
  });
  it("BILL-1 · al acceso EN EL IDIOMA DEL DESTINO: quien pagó en español no cae en /login (que elegiría por el navegador)", () => {
    for (const loc of locales) {
      const destino = `/${loc}/dashboard/account?checkout=success`;
      expect(rutaDeAccesoSinSesion(destino), loc).toBe(`/${loc}/login?next=${encodeURIComponent(destino)}`);
      expect(rutaDeAccesoSinSesion(`/${loc}/dashboard`), loc).toBe(`/${loc}/login?next=${encodeURIComponent(`/${loc}/dashboard`)}`);
    }
    // Sin idioma (o con uno que no es de la lista), /login a secas: elige next-intl, como siempre.
    expect(rutaDeAccesoSinSesion("/dashboard/install")).toBe(`/login?next=${encodeURIComponent("/dashboard/install")}`);
    expect(rutaDeAccesoSinSesion("/xx/dashboard")).toBe(`/login?next=${encodeURIComponent("/xx/dashboard")}`);
  });
  it("el destino por defecto no se arrastra: /login a secas", () => {
    expect(rutaDeAccesoSinSesion("/dashboard")).toBe("/login");
  });
  it("un destino fabricado fuera del origen se sanea antes de viajar", () => {
    expect(rutaDeAccesoSinSesion("//evil.com")).toBe("/login");
    expect(rutaDeAccesoSinSesion("//evil.com/es/dashboard")).toBe("/login");
  });
});

describe("pagoDelDestino — el acceso sabe si quien llega vuelve de Stripe (BILL-1, H5)", () => {
  it("la vuelta de Stripe a Cuenta, en cualquier idioma: success o cancelled, el valor tal cual", () => {
    for (const loc of locales) {
      expect(pagoDelDestino(`/${loc}/dashboard/account?checkout=success`), loc).toBe("success");
      expect(pagoDelDestino(`/${loc}/dashboard/account?checkout=cancelled`), loc).toBe("cancelled");
      expect(pagoDelDestino(`/${loc}/dashboard/account?plan=pro&checkout=success`), loc).toBe("success");
    }
    expect(pagoDelDestino("/dashboard/account?checkout=success")).toBe("success");
    // Si el parámetro llega repetido, cuenta el primero (como `searchParams.get`).
    expect(pagoDelDestino(["/es/dashboard/account?checkout=cancelled", "/es/dashboard/account?checkout=success"])).toBe("cancelled");
  });

  it("cualquier otra cosa no dice nada: otra página, otro valor, nada, o un destino que el guardián rechaza", () => {
    for (const next of [
      undefined,
      null,
      "",
      [],
      "/es/dashboard/account",
      "/es/dashboard/account?checkout=otra",
      "/es/dashboard?checkout=success",
      "/es/login?checkout=success",
      "/es/pricing?checkout=success",
      "/es/dashboard/account/x?checkout=success",
      "//evil.com/es/dashboard/account?checkout=success",
      "https://evil.com/es/dashboard/account?checkout=success",
      "/\t/evil.com/es/dashboard/account?checkout=success",
    ]) {
      expect(pagoDelDestino(next as string | string[] | undefined), JSON.stringify(next)).toBeNull();
    }
  });
});
