import { describe, expect, it } from "vitest";

import {
  CONSOLA,
  admiteSolicitudes,
  antesDeLaApertura,
  codigoDeFallo,
  codigoPedido,
  comprobarDatos,
  consolaEncendida,
  decidirEnvio,
  decidirSolicitud,
  dominioDelCorreo,
  dominioEnLista,
  dominiosDePrueba,
  enlaceDeSolicitud,
  envioAtascado,
  esCodigoDeComunidad,
  esDominioGratuito,
  esFormaDeToken,
  esValeDeLaConsola,
  estadoVisible,
  filaCsv,
  huellaDeToken,
  leerLote,
  limpiarTexto,
  listaDeDominios,
  mismaEmpresa,
  nuevoValeIdDeLaConsola,
  padresDelDominio,
  puedeReenviar,
  puedeRevocar,
  puedeUsarLaConsola,
  puedeUsarLosEnlacesAMano,
  siguienteVersion,
  startupsEnElRail,
  tokenDeSolicitud,
  tokenVigente,
  valorCsv,
  ESTADOS_DE_INVITACION,
} from "./consola";
import { firmarVale, huellaDelCorreo } from "@/lib/billing/startups";

/**
 * LAS REGLAS PURAS DE LA CONSOLA DE STARTUPS: el interruptor y la puerta, los
 * códigos, el enlace de solicitud, D8, D9, el lote, los estados y el CSV.
 */

const SECRETO = "secreto-de-pega-para-las-pruebas-0123456789";
const ID = "11111111-1111-4111-8111-111111111111";
const ENCENDIDA = {
  BVSALA_STARTUPS: "1",
  BVSALA_STARTUPS_CONSOLA: "1",
  BVSALA_STARTUPS_EMISORES: "ceo@example.com",
};

describe("el interruptor y la puerta", () => {
  it("solo «1» la enciende; vacío, «true» o «0» la dejan apagada", () => {
    expect(consolaEncendida({ BVSALA_STARTUPS_CONSOLA: "1" })).toBe(true);
    expect(consolaEncendida({ BVSALA_STARTUPS_CONSOLA: " 1 " })).toBe(true);
    for (const v of [undefined, "", "0", "true", "yes", "on"]) expect(consolaEncendida({ BVSALA_STARTUPS_CONSOLA: v })).toBe(false);
  });

  it("solo el emisor, con el correo verificado y las dos palancas encendidas", () => {
    const ceo = { email: "CEO@example.com", emailConfirmado: true };
    expect(puedeUsarLaConsola(ceo, ENCENDIDA)).toBe(true);
    expect(puedeUsarLaConsola({ ...ceo, emailConfirmado: false }, ENCENDIDA)).toBe(false);
    expect(puedeUsarLaConsola({ email: "otro@example.com", emailConfirmado: true }, ENCENDIDA)).toBe(false);
    expect(puedeUsarLaConsola(null, ENCENDIDA)).toBe(false);
    // Consola apagada: ni el emisor.
    expect(puedeUsarLaConsola(ceo, { ...ENCENDIDA, BVSALA_STARTUPS_CONSOLA: "" })).toBe(false);
    // Programa apagado (BVSALA_STARTUPS): tampoco, aunque la consola diga «1».
    expect(puedeUsarLaConsola(ceo, { ...ENCENDIDA, BVSALA_STARTUPS: "" })).toBe(false);
    // Lista de emisores vacía: nadie (fallo cerrado).
    expect(puedeUsarLaConsola(ceo, { ...ENCENDIDA, BVSALA_STARTUPS_EMISORES: "" })).toBe(false);
    // LICENSE_ISSUER_EMAILS no da permiso.
    expect(puedeUsarLaConsola({ email: "piloto@example.com", emailConfirmado: true }, { ...ENCENDIDA, LICENSE_ISSUER_EMAILS: "piloto@example.com" })).toBe(false);
  });

  it("los enlaces a mano: el emisor verificado con el programa encendido, con la consola o sin ella", () => {
    const ceo = { email: "CEO@example.com", emailConfirmado: true };
    const sinConsola = { ...ENCENDIDA, BVSALA_STARTUPS_CONSOLA: "" };
    expect(puedeUsarLosEnlacesAMano(ceo, ENCENDIDA)).toBe(true);
    expect(puedeUsarLosEnlacesAMano(ceo, sinConsola)).toBe(true);
    expect(puedeUsarLosEnlacesAMano({ ...ceo, emailConfirmado: false }, ENCENDIDA)).toBe(false);
    expect(puedeUsarLosEnlacesAMano({ email: "otro@example.com", emailConfirmado: true }, ENCENDIDA)).toBe(false);
    expect(puedeUsarLosEnlacesAMano(null, ENCENDIDA)).toBe(false);
    expect(puedeUsarLosEnlacesAMano(undefined, ENCENDIDA)).toBe(false);
    expect(puedeUsarLosEnlacesAMano(ceo, { ...ENCENDIDA, BVSALA_STARTUPS: "" })).toBe(false);
    expect(puedeUsarLosEnlacesAMano(ceo, { ...ENCENDIDA, BVSALA_STARTUPS_EMISORES: "" })).toBe(false);
    expect(puedeUsarLosEnlacesAMano({ email: "piloto@example.com", emailConfirmado: true }, { ...ENCENDIDA, LICENSE_ISSUER_EMAILS: "piloto@example.com" })).toBe(false);
  });

  it("el raíl: las dos puertas a la vez, y `null` para todos los demás", () => {
    const ceo = { email: "ceo@example.com", emailConfirmado: true };
    expect(startupsEnElRail(ceo, ENCENDIDA)).toEqual({ consola: true, enlacesAMano: true });
    expect(startupsEnElRail(ceo, { ...ENCENDIDA, BVSALA_STARTUPS_CONSOLA: "" })).toEqual({ consola: false, enlacesAMano: true });
    expect(startupsEnElRail({ ...ceo, emailConfirmado: false }, ENCENDIDA)).toBeNull();
    expect(startupsEnElRail({ email: "otro@example.com", emailConfirmado: true }, ENCENDIDA)).toBeNull();
    expect(startupsEnElRail(null, ENCENDIDA)).toBeNull();
    expect(startupsEnElRail(ceo, { ...ENCENDIDA, BVSALA_STARTUPS: "" })).toBeNull();
    expect(startupsEnElRail(ceo, {})).toBeNull();
  });
});

describe("los códigos de comunidad", () => {
  it("lo escribe SIEMPRE el emisor (su registro de socios): sin código, o sin forma, no hay comunidad", () => {
    expect(codigoPedido(" P14 ")).toBe("p14");
    expect(codigoPedido("p99")).toBe("p99");
    for (const c of ["", "   ", undefined, null, 14, "socio", "p1"]) expect(codigoPedido(c)).toBeNull();
  });

  it("el formato es el del `socio` del vale: p y de 2 a 4 cifras, nunca un nombre", () => {
    for (const c of ["p00", "p01", "p123", "p9999"]) expect(esCodigoDeComunidad(c)).toBe(true);
    for (const c of ["p1", "p12345", "P01", "zz", "p0a", "", null]) expect(esCodigoDeComunidad(c)).toBe(false);
  });
});

describe("el enlace privado de solicitud", () => {
  it("se deriva (no se guarda): el mismo para la misma comunidad y versión, otro al rotar", () => {
    const a = tokenDeSolicitud(SECRETO, ID, 1);
    expect(esFormaDeToken(a)).toBe(true);
    expect(tokenDeSolicitud(SECRETO, ID, 1)).toBe(a);
    expect(tokenDeSolicitud(SECRETO, ID, 2)).not.toBe(a);
    expect(tokenDeSolicitud(SECRETO, "22222222-2222-4222-8222-222222222222", 1)).not.toBe(a);
    expect(tokenDeSolicitud(`${SECRETO}x`, ID, 1)).not.toBe(a);
    expect(() => tokenDeSolicitud(SECRETO, ID, 0)).toThrow();
  });

  it("no sirve para fabricar la huella del correo del vale (otra clave derivada)", () => {
    const token = tokenDeSolicitud(SECRETO, ID, 1);
    expect(token).not.toBe(huellaDelCorreo(SECRETO, `${ID}.1`));
  });

  it("la base guarda su huella SHA-256 (hex 64), no el token", () => {
    const token = tokenDeSolicitud(SECRETO, ID, 1);
    const h = huellaDeToken(token);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain(token);
  });

  it("el vigente: null sin huella, el token si casa, «desincronizado» si cambió el secreto", () => {
    const huella = huellaDeToken(tokenDeSolicitud(SECRETO, ID, 3));
    expect(tokenVigente(SECRETO, { id: ID, enlace_version: 3, enlace_huella: huella })).toBe(tokenDeSolicitud(SECRETO, ID, 3));
    expect(tokenVigente(`${SECRETO}-otro`, { id: ID, enlace_version: 3, enlace_huella: huella })).toBe("desincronizado");
    expect(tokenVigente(SECRETO, { id: ID, enlace_version: 3, enlace_huella: null })).toBeNull();
  });

  it("la versión nunca se reutiliza: un enlace retirado no vuelve a valer", () => {
    expect(siguienteVersion(null)).toBe(1);
    expect(siguienteVersion(1)).toBe(2);
    expect(siguienteVersion(7)).toBe(8);
  });

  it("el enlace no nombra a la comunidad: solo el idioma y el token", () => {
    const token = tokenDeSolicitud(SECRETO, ID, 1);
    expect(enlaceDeSolicitud("https://app.untwice.com", "es", token)).toBe(`https://app.untwice.com/es/startups/solicitar/${token}`);
  });

  it("forma del token: 43 caracteres base64url y nada más", () => {
    expect(esFormaDeToken("a".repeat(43))).toBe(true);
    for (const t of ["a".repeat(42), "a".repeat(44), `${"a".repeat(42)}/`, `${"a".repeat(42)}.`, 7, null]) expect(esFormaDeToken(t)).toBe(false);
  });

  it("admite solicitudes: activa, con enlace y sin ser «solo invitación»", () => {
    const c = { activa: true, modo: "manual", enlace_huella: "f".repeat(64) };
    expect(admiteSolicitudes(c)).toBe(true);
    expect(admiteSolicitudes({ ...c, activa: false })).toBe(false);
    expect(admiteSolicitudes({ ...c, modo: "solo_invitacion" })).toBe(false);
    expect(admiteSolicitudes({ ...c, enlace_huella: null })).toBe(false);
  });
});

describe("los dominios", () => {
  it("una lista escrita a mano: normalizada, sin repetidos y con lo que no vale aparte", () => {
    expect(listaDeDominios("Acme.io, https://www.beta.dev/x\n acme.io ; gamma.co")).toEqual({ dominios: ["acme.io", "beta.dev", "gamma.co"], invalidos: [] });
    expect(listaDeDominios("acme.io, no es, @@").invalidos).toEqual(["no", "es", "@@"]);
    expect(listaDeDominios(["a.io", "b.io"]).dominios).toEqual(["a.io", "b.io"]);
    expect(listaDeDominios(null)).toEqual({ dominios: [], invalidos: [] });
  });

  it("en la lista: él o un subdominio suyo, nunca un dominio que solo lo contiene", () => {
    const lista = ["acme.io"];
    expect(dominioEnLista("acme.io", lista)).toBe(true);
    expect(dominioEnLista("eu.acme.io", lista)).toBe(true);
    expect(dominioEnLista("notacme.io", lista)).toBe(false);
    expect(dominioEnLista("acme.io.evil.com", lista)).toBe(false);
    expect(dominioEnLista("acme.io", [])).toBe(false);
  });

  it("modo auto + dominio EXACTO en la lista + primera de su empresa y sin trampa = se aprueba sola; si no, espera", () => {
    const auto = { modo: "auto", dominios: ["acme.io"] };
    expect(decidirSolicitud(auto, "acme.io")).toBe("aprobar");
    expect(decidirSolicitud(auto, "acme.io", { primeraDeSuEmpresa: true })).toBe("aprobar");
    expect(decidirSolicitud(auto, "beta.io")).toBe("pendiente");
    // Un subdominio NO se aprueba solo porque esté su padre (eu.acme.io sería otro año para acme).
    expect(decidirSolicitud(auto, "eu.acme.io")).toBe("pendiente");
    expect(decidirSolicitud(auto, "acme.io", { primeraDeSuEmpresa: false })).toBe("pendiente");
    expect(decidirSolicitud(auto, "acme.io", { trampa: true })).toBe("pendiente");
    expect(decidirSolicitud({ modo: "auto", dominios: [] }, "acme.io")).toBe("pendiente");
    expect(decidirSolicitud({ modo: "manual", dominios: ["acme.io"] }, "acme.io")).toBe("pendiente");
  });

  it("la familia de un dominio: sus padres (con dos etiquetas como mínimo) y la misma empresa en ambos sentidos", () => {
    expect(padresDelDominio("a.b.acme.io")).toEqual(["b.acme.io", "acme.io"]);
    expect(padresDelDominio("acme.io")).toEqual([]);
    expect(mismaEmpresa("acme.io", "acme.io")).toBe(true);
    expect(mismaEmpresa("eu.acme.io", "acme.io")).toBe(true);
    expect(mismaEmpresa("acme.io", "us.acme.io")).toBe(true);
    expect(mismaEmpresa("eu.acme.io", "us.acme.io")).toBe(false);
    expect(mismaEmpresa("notacme.io", "acme.io")).toBe(false);
    expect(mismaEmpresa("acme.io.evil.com", "acme.io")).toBe(false);
  });

  it("los correos gratuitos no son el dominio de una empresa", () => {
    for (const d of ["gmail.com", "outlook.com", "proton.me", "https://www.gmail.com/"]) expect(esDominioGratuito(d)).toBe(true);
    expect(esDominioGratuito("acme.io")).toBe(false);
  });
});

describe("la apertura (14-12-2026, «TIENE QUE ACTIVARSE YA»; sustituye a D8): antes solo salía lo de prueba", () => {
  const ANTES = Date.parse("2026-12-13T23:59:59Z");
  const APERTURA = Date.parse("2026-12-14T00:00:00Z");
  /** El día de la decisión, por la mañana, y la víspera de la fecha que ponía D8. */
  const HOY = Date.parse("2026-12-14T10:00:00Z");
  const VISPERA_DE_ENERO = Date.parse("2026-12-31T23:59:59Z");
  const PRUEBA = { BVSALA_STARTUPS_DOMINIOS_PRUEBA: "bivelio.com, example.org" };

  it("la apertura es la medianoche UTC del 14 de diciembre de 2026: ya no se espera al 1-1-2027", () => {
    expect(CONSOLA.aperturaMs).toBe(APERTURA);
    expect(antesDeLaApertura(ANTES)).toBe(true);
    expect(antesDeLaApertura(APERTURA)).toBe(false);
    expect(antesDeLaApertura(HOY)).toBe(false);
    expect(antesDeLaApertura(VISPERA_DE_ENERO)).toBe(false);
  });

  it("⛔ en diciembre de 2026 una empresa real sale ya, con o sin dominios de prueba puestos", () => {
    for (const cuando of [HOY, VISPERA_DE_ENERO]) {
      expect(decidirEnvio("acme.io", "ana@acme.io", cuando, PRUEBA)).toBe("enviar");
      expect(decidirEnvio("acme.io", "ana@acme.io", cuando, {})).toBe("enviar");
      expect(decidirEnvio("example.org", "ceo@realcorp.com", cuando, PRUEBA)).toBe("enviar");
    }
  });

  it("antes: una empresa real se programa; un dominio de prueba (o subdominio suyo), con un destinatario de prueba, sale ya", () => {
    expect(decidirEnvio("acme.io", "ana@acme.io", ANTES, PRUEBA)).toBe("programar");
    expect(decidirEnvio("example.org", "team+startup01@example.org", ANTES, PRUEBA)).toBe("enviar");
    expect(decidirEnvio("eu.bivelio.com", "ana@eu.bivelio.com", ANTES, PRUEBA)).toBe("enviar");
    expect(decidirEnvio("example.org", "ana@example.org", ANTES, {})).toBe("programar");
  });

  it("antes: la guarda mira también a quién le llega (una invitación suelta puede llevar otro dominio de correo)", () => {
    expect(decidirEnvio("example.org", "ceo@realcorp.com", ANTES, PRUEBA)).toBe("programar");
    expect(decidirEnvio("acme.io", "ceo@example.org", ANTES, PRUEBA)).toBe("programar");
    expect(decidirEnvio("example.org", "no-es-un-correo", ANTES, PRUEBA)).toBe("programar");
    expect(dominioDelCorreo("Ana@Example.ORG")).toBe("example.org");
    expect(dominioDelCorreo("nada")).toBeNull();
  });

  it("desde la apertura, todo sale", () => {
    expect(decidirEnvio("acme.io", "ana@acme.io", APERTURA, PRUEBA)).toBe("enviar");
    expect(decidirEnvio("acme.io", "ceo@realcorp.com", APERTURA, {})).toBe("enviar");
  });

  it("los dominios de prueba se leen normalizados", () => {
    expect(dominiosDePrueba({ BVSALA_STARTUPS_DOMINIOS_PRUEBA: " Bivelio.com ,https://example.org/, " })).toEqual(["bivelio.com", "example.org"]);
    expect(dominiosDePrueba({})).toEqual([]);
  });
});

describe("D9 y los datos de una invitación", () => {
  it("normaliza y acepta el correo del dominio (o de un subdominio suyo), con «+etiqueta»", () => {
    expect(comprobarDatos({ email: " Team+Startup01@Example.ORG ", dominio: "https://www.example.org/", empresa: "  Example   Labs " })).toEqual({
      ok: true,
      email: "team+startup01@example.org",
      dominio: "example.org",
      empresa: "Example Labs",
    });
    expect(comprobarDatos({ email: "ana@eu.acme.io", dominio: "acme.io", empresa: "Acme" }).ok).toBe(true);
  });

  it("rechaza en orden: correo, dominio, empresa, desechable, gratuito, dominio distinto", () => {
    const fallo = (e: Record<string, unknown>, o = {}) => {
      const r = comprobarDatos({ email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", ...e }, o);
      return r.ok ? null : r.fallo;
    };
    expect(fallo({ email: "no-es-un-correo" })).toBe("correo");
    // Nada que un servidor de correo lea como otra dirección o una cabecera.
    for (const email of ["a,b@acme.io", "a;b@acme.io", '"a"@acme.io', "a<b>@acme.io", "a..b@acme.io"]) expect(fallo({ email }), email).toBe("correo");
    expect(fallo({ email: "team+startup01@acme.io" })).toBeNull();
    expect(fallo({ dominio: "acme" })).toBe("dominio");
    expect(fallo({ empresa: "   " })).toBe("empresa");
    expect(fallo({ email: "ana@mailinator.com", dominio: "mailinator.com" })).toBe("correo_desechable");
    expect(fallo({ email: "ana@gmail.com", dominio: "gmail.com" })).toBe("correo_gratuito");
    expect(fallo({ email: "ana@acme.co" })).toBe("dominio_distinto");
    // A sabiendas, en una invitación suelta.
    expect(fallo({ email: "ana@acme.co" }, { permitirOtroDominio: true })).toBeNull();
    // Sin empresa, en un lote, se usa el dominio.
    expect(comprobarDatos({ email: "ana@acme.io", dominio: "acme.io", empresa: "" }, { empresaPorDefecto: true })).toMatchObject({ ok: true, empresa: "acme.io" });
  });

  it("el texto escrito por un tercero: sin controles ni marcas de dirección, cortado", () => {
    expect(limpiarTexto("A\u0000c\u202Eme\u200b  Inc\n", 120)).toBe("A c me Inc");
    expect(limpiarTexto("x".repeat(300), 120)).toHaveLength(120);
    expect(limpiarTexto(42, 10)).toBe("");
    // Relleno delante del corte: ni medio emoji ni el texto perdido.
    expect(limpiarTexto(" ".repeat(1479) + "😀", 120)).toBe("😀");
    expect(limpiarTexto("x".repeat(1479) + "😀", 2_000).isWellFormed()).toBe(true);
    // Con marcas apiladas, normalizar cuesta el cuadrado: se recorta antes (un mega tardaba minutos).
    const t0 = performance.now();
    limpiarTexto("a" + "\u0316\u0301".repeat(250_000), 120);
    expect(performance.now() - t0).toBeLessThan(2_000);
  });
});

describe("el lote: «email, dominio, empresa» por línea", () => {
  it("lee comas, punto y coma y tabuladores; la empresa puede llevar comas; se salta cabecera, vacías y #", () => {
    const r = leerLote(
      [
        "email, domain, company",
        "",
        "# comentario",
        "ana@acme.io, acme.io, Acme, Inc.",
        "bo@beta.dev; beta.dev; Beta",
        "cy@gamma.co\tgamma.co",
      ].join("\n"),
    );
    expect(r.demasiadas).toBe(false);
    expect(r.errores).toEqual([]);
    expect(r.filas).toEqual([
      { linea: 4, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme, Inc." },
      { linea: 5, email: "bo@beta.dev", dominio: "beta.dev", empresa: "Beta" },
      { linea: 6, email: "cy@gamma.co", dominio: "gamma.co", empresa: "gamma.co" },
    ]);
  });

  it("cada línea mala, con su número y su motivo; una empresa repetida, en su segunda aparición", () => {
    const r = leerLote(
      [
        "ana@acme.io, acme.io, Acme",
        "solo-texto",
        "ana2@acme.io, acme.io, Acme otra vez",
        "bo@beta.dev, gamma.co, Beta",
        "tmp@mailinator.com, mailinator.com, Temp",
        "x@gmail.com, gmail.com, Personal",
      ].join("\n"),
    );
    expect(r.filas.map((f) => f.linea)).toEqual([1]);
    expect(r.errores).toEqual([
      { linea: 2, fallo: "formato" },
      { linea: 3, fallo: "repetida" },
      { linea: 4, fallo: "dominio_distinto" },
      { linea: 5, fallo: "correo_desechable" },
      { linea: 6, fallo: "correo_gratuito" },
    ]);
  });

  it(`más de ${CONSOLA.maxLote} líneas útiles: no se lee nada`, () => {
    const texto = Array.from({ length: CONSOLA.maxLote + 1 }, (_, i) => `u${i}@d${i}.io, d${i}.io, D${i}`).join("\n");
    expect(leerLote(texto)).toEqual({ filas: [], errores: [], demasiadas: true });
    expect(leerLote(texto.split("\n").slice(1).join("\n")).filas).toHaveLength(CONSOLA.maxLote);
  });
});

describe("los estados de una invitación", () => {
  const AHORA = Date.parse("2027-01-10T00:00:00Z");

  it("«caducada» se deduce: enviada y con la caducidad del vale vigente pasada", () => {
    expect(estadoVisible({ estado: "enviada", caduca_en: "2027-01-09T00:00:00Z" }, AHORA)).toBe("caducada");
    expect(estadoVisible({ estado: "enviada", caduca_en: "2027-01-11T00:00:00Z" }, AHORA)).toBe("enviada");
    expect(estadoVisible({ estado: "activada", caduca_en: "2027-01-01T00:00:00Z" }, AHORA)).toBe("activada");
    expect(estadoVisible({ estado: "raro", caduca_en: null }, AHORA)).toBe("pendiente");
  });

  it("qué se puede hacer desde cada estado (un envío en curso solo se reenvía si se atascó)", () => {
    const tabla = Object.fromEntries(ESTADOS_DE_INVITACION.map((e) => [e, [puedeReenviar(e), puedeRevocar(e)]]));
    expect(tabla).toEqual({
      pendiente: [true, true],
      programada: [false, true],
      enviando: [false, true],
      enviada: [true, true],
      activada: [false, false],
      caducada: [true, true],
      revocada: [false, false],
    });
    expect(puedeReenviar("enviando", true)).toBe(true);
  });

  it("un envío atascado: `enviando` desde hace más de un cuarto de hora", () => {
    const reservado = (minutos: number) => ({ estado: "enviando", vale_emitido_en: new Date(AHORA - minutos * 60_000).toISOString() });
    expect(envioAtascado(reservado(1), AHORA)).toBe(false);
    expect(envioAtascado(reservado(16), AHORA)).toBe(true);
    expect(envioAtascado({ estado: "enviando", vale_emitido_en: null }, AHORA)).toBe(true);
    expect(envioAtascado({ ...reservado(60), estado: "enviada" }, AHORA)).toBe(false);
  });

  it("un motivo de fallo, como código corto para la base", () => {
    expect(codigoDeFallo("resend_429")).toBe("resend_429");
    expect(codigoDeFallo("TimeoutError")).toBe("timeouterror");
    expect(codigoDeFallo("a b/c")).toBe("a_b_c");
    expect(codigoDeFallo("")).toBe("desconocido");
    expect(codigoDeFallo("x".repeat(80))).toHaveLength(40);
  });

});

describe("los vales de la consola: un `vale_id` que no se confunde con el de un enlace a mano", () => {
  it("`consola_` y 22 al azar: lo firma el `firmarVale` de siempre; uno de la página a mano (22) nunca casa", () => {
    const id = nuevoValeIdDeLaConsola();
    expect(esValeDeLaConsola(id)).toBe(true);
    expect(id).toHaveLength(30);
    expect(nuevoValeIdDeLaConsola()).not.toBe(id);
    const firmado = firmarVale({ email: "ana@acme.io", socio: "p12", dominio: "acme.io", emisor: ID }, { secreto: SECRETO, ahora: Date.now(), valeId: id });
    expect(firmado.valeId).toBe(id);
    for (let i = 0; i < 200; i++) {
      const aMano = firmarVale({ email: "ana@acme.io", socio: "p12", dominio: "acme.io", emisor: ID }, { secreto: SECRETO, ahora: Date.now() }).valeId;
      expect(esValeDeLaConsola(aMano)).toBe(false);
    }
    for (const x of ["consola_corto", `consola_${"a".repeat(23)}`, `Consola_${"a".repeat(22)}`, null, 7]) expect(esValeDeLaConsola(x)).toBe(false);
  });
});

describe("el CSV que se exporta no se ejecuta al abrirlo", () => {
  it("lo que empieza por = + - @ (o tabulador o retorno) va con «'» delante", () => {
    expect(valorCsv("=HYPERLINK(\"http://x\")")).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(valorCsv("+1")).toBe("'+1");
    expect(valorCsv("-2")).toBe("'-2");
    expect(valorCsv("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(valorCsv("\tx")).toBe("'\tx");
  });

  it("comas, comillas y saltos, entre comillas; lo demás tal cual", () => {
    expect(valorCsv("Acme, Inc.")).toBe('"Acme, Inc."');
    expect(valorCsv('Dice "hola"')).toBe('"Dice ""hola"""');
    expect(valorCsv("una\nlínea")).toBe('"una\nlínea"');
    expect(valorCsv("acme.io")).toBe("acme.io");
    expect(valorCsv(null)).toBe("");
    expect(valorCsv(3)).toBe("3");
    expect(filaCsv(["a", "b,c", null, "=x"])).toBe('a,"b,c",,\'=x');
  });
});
