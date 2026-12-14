import { describe, expect, it } from "vitest";

import { verificarVale } from "@/lib/billing/startups";
import { IDIOMAS, type CorreoCompuesto, type ResultadoEnvio } from "@/lib/correo/invitacion";

import {
  anotarActivaciones,
  aprobar,
  enlaceDeActivacion,
  enviarProgramadas,
  invitar,
  invitarEnLote,
  rechazar,
  reenviar,
  revocar,
  solicitar,
  type Contexto,
} from "./acciones";
import { valeAnuladoEnLaConsola } from "./anulacion";
import { cambiarEnlace, crearComunidad, editarComunidad, pausarComunidad } from "./comunidades";
import { esValeDeLaConsola, huellaDeToken, tokenDeSolicitud, tokenVigente } from "./consola";
import { repoEnMemoria } from "./repo-en-memoria";

/**
 * LAS ACCIONES DE LA CONSOLA, ENTERAS Y SIN RED: la base en memoria (con las
 * mismas restricciones que 0038, la versión de cada invitación incluida), un
 * correo de pega que apunta lo que «sale» y un reloj fijo. Lo que se mira: que
 * el correo salga solo con el enlace bueno (el vale de siempre, para ese
 * correo, con el código de la comunidad y el emisor), D8 (también por el
 * destinatario), reenviar y revocar (solo el vale vigente de una invitación
 * viva activa algo, también con dos pulsaciones a la vez), las solicitudes (la
 * familia del dominio, las que no se verifican, la trampa) y que el registro
 * nunca lleve un correo.
 */

const SECRETO = "secreto-de-pega-para-las-pruebas-0123456789";
const EMISOR = "33333333-3333-4333-8333-333333333333";
const OTRO = "44444444-4444-4444-8444-444444444444";
/** Antes de la apertura (14-12-2026): los dos días en que la guarda de D8 estuvo puesta. */
const ANTES = Date.parse("2026-12-12T10:00:00Z");
/** El día de la apertura: «TIENE QUE ACTIVARSE YA» (14-12-2026). */
const HOY = Date.parse("2026-12-14T10:00:00Z");
const DESPUES = Date.parse("2027-01-04T10:00:00Z");
const ORIGEN = "https://app.untwice.com";
const CENTINELA = "NOMBRE-PRIVADO-CENTINELA";

function montar(ahora = DESPUES, entorno: Record<string, string | undefined> = {}) {
  let reloj = ahora;
  const { repo, tablas, ganchos } = repoEnMemoria(() => reloj);
  const enviados: { correo: CorreoCompuesto; destinatario: string; idempotencia: string }[] = [];
  const esperas: number[] = [];
  let respuesta: ResultadoEnvio = { ok: true };
  let alEnviar: (() => Promise<void>) | null = null;
  let codigos = 10;
  const cx: Contexto = {
    repo,
    enviar: async (correo, destinatario, idempotencia) => {
      enviados.push({ correo, destinatario, idempotencia });
      if (alEnviar) {
        const f = alEnviar;
        alEnviar = null;
        await f();
      }
      return respuesta;
    },
    ahora: () => reloj,
    entorno: { BVSALA_STARTUPS_SECRETO: SECRETO, BVSALA_STARTUPS_DOMINIOS_PRUEBA: "example.org,bivelio.com", ...entorno },
    origen: ORIGEN,
    esperar: async (ms) => {
      esperas.push(ms);
    },
    emisorVigente: async (id) => id === EMISOR,
  };
  return {
    cx,
    tablas,
    ganchos,
    enviados,
    esperas,
    siguienteCodigo: () => `p${codigos++}`,
    /** Algo que pasa MIENTRAS sale el próximo correo (una revocación, otra pestaña…). */
    mientrasSale: (f: () => Promise<void>) => {
      alEnviar = f;
    },
    fallarCorreo: (motivo = "resend_500") => {
      respuesta = { ok: false, motivo };
    },
    arreglarCorreo: () => {
      respuesta = { ok: true };
    },
    avanzar: (ms: number) => {
      reloj += ms;
    },
  };
}

async function conComunidad(m: ReturnType<typeof montar>, extra: Record<string, unknown> = {}) {
  const r = await crearComunidad(m.cx, EMISOR, { nombre: "Socio privado", modo: "manual", codigo: m.siguienteCodigo(), ...extra });
  if (!r.ok) throw new Error(r.fallo);
  return r.comunidad;
}

/** El vale que lleva el enlace del correo (texto plano), sin el resto de la URL. */
function valeDelCorreo(c: CorreoCompuesto): { url: string; vale: string; valeId: string } {
  const url = c.texto.split("\n").find((l) => l.startsWith(`${ORIGEN}/`) && l.includes("?vale="))!;
  const vale = decodeURIComponent(url.split("?vale=")[1]!);
  const cuerpo = JSON.parse(Buffer.from(vale.split(".")[1]!, "base64url").toString("utf8")) as { i: string };
  return { url, vale, valeId: cuerpo.i };
}

/** ¿Activa algo este vale? (Lo que mira el checkout: el vigente de una invitación viva.) */
const activa = async (m: ReturnType<typeof montar>, valeId: string) => !(await valeAnuladoEnLaConsola(valeId, () => m.cx.repo));

/** Los `vale_id` de todos los correos que han salido. */
const valesEnviados = (m: ReturnType<typeof montar>) => m.enviados.map((e) => valeDelCorreo(e.correo).valeId);

const sinCorreos = (m: ReturnType<typeof montar>) => {
  for (const e of m.tablas.eventos) expect(JSON.stringify(e.detalle), e.accion).not.toContain("@");
};

describe("invitar: el correo sale solo, con el enlace personal de siempre", () => {
  it("emite el vale (socio = código de la comunidad, emisor = quien invita) y manda el correo a esa dirección", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "Team+Startup01@acme.io", dominio: "https://acme.io", empresa: "Acme", idioma: "es" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.envio.resultado).toBe("enviada");
    expect(m.enviados).toHaveLength(1);
    const { correo, destinatario, idempotencia } = m.enviados[0]!;
    expect(destinatario).toBe("team+startup01@acme.io");
    // Invitada en español: el correo, en inglés (decisión del CEO del 12-12-2026); su idioma, solo en el enlace.
    expect(correo.asunto).toBe("Your free year of UnTwice Cloud Team");
    expect(correo.html).toContain('lang="en"');
    const { url, vale } = valeDelCorreo(correo);
    expect(url.startsWith(`${ORIGEN}/es/dashboard/account?vale=`)).toBe(true);
    expect(url).toBe(enlaceDeActivacion(ORIGEN, "es", vale));
    const v = verificarVale(vale, "team+startup01@acme.io", { secreto: SECRETO, ahora: DESPUES });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.vale).toMatchObject({ p: c.codigo, d: "acme.io", r: EMISOR });
    // Un vale DE LA CONSOLA (el checkout lo reconoce por su id).
    expect(esValeDeLaConsola(v.vale.i)).toBe(true);
    // Para otro correo no vale.
    expect(verificarVale(vale, "otro@acme.io", { secreto: SECRETO, ahora: DESPUES })).toEqual({ ok: false, motivo: "otro_correo" });
    expect(idempotencia).toBe(`bvsala-startups-${v.vale.i}`);
    const inv = m.tablas.invitaciones[0]!;
    expect(inv).toMatchObject({ estado: "enviada", vale_id: v.vale.i, envios: 1, ultimo_error: null, creada_por: EMISOR });
    expect(await activa(m, v.vale.i)).toBe(true);
    sinCorreos(m);
  });

  it("cada idioma de la invitación recibe el MISMO correo en inglés: su idioma solo va en el enlace", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    for (const idioma of IDIOMAS) {
      const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: `ana@acme-${idioma}.io`, dominio: `acme-${idioma}.io`, empresa: "Acme", idioma });
      expect(r.ok && r.envio.resultado, idioma).toBe("enviada");
    }
    expect(m.enviados.map((e) => e.destinatario)).toEqual(IDIOMAS.map((l) => `ana@acme-${l}.io`));
    const sinEnlace = (e: (typeof m.enviados)[number]) => e.correo.texto.split(valeDelCorreo(e.correo).url).join("<enlace>");
    const ingles = m.enviados[IDIOMAS.indexOf("en")]!;
    for (const [i, idioma] of IDIOMAS.entries()) {
      const e = m.enviados[i]!;
      expect(e.correo.asunto, idioma).toBe("Your free year of UnTwice Cloud Team");
      expect(e.correo.html, idioma).toContain('lang="en"');
      expect(e.correo.texto.startsWith("Your free year of UnTwice Cloud Team\n"), idioma).toBe(true);
      const { url, vale } = valeDelCorreo(e.correo);
      expect(url, idioma).toBe(enlaceDeActivacion(ORIGEN, idioma, vale));
      expect(url.startsWith(`${ORIGEN}/${idioma}/dashboard/account?vale=`), idioma).toBe(true);
      expect(e.correo.html, idioma).toContain(`href="${url}"`);
      expect(sinEnlace(e), idioma).toBe(sinEnlace(ingles));
    }
  });

  it("⛔ desde la apertura (14-12-2026) una empresa real recibe su invitación YA, sin esperar a enero, y su vale vale hoy", async () => {
    // Sin dominios de prueba: lo que manda es la fecha, no la lista.
    const m = montar(HOY, { BVSALA_STARTUPS_DOMINIOS_PRUEBA: undefined });
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    expect(r.ok && r.envio.resultado).toBe("enviada");
    expect(m.enviados.map((e) => e.destinatario)).toEqual(["ana@acme.io"]);
    expect(m.tablas.invitaciones[0]).toMatchObject({ estado: "enviada" });
    expect(m.tablas.invitaciones[0]!.vale_id).not.toBeNull();
    const v = verificarVale(valeDelCorreo(m.enviados[0]!.correo).vale, "ana@acme.io", { secreto: SECRETO, ahora: HOY });
    expect(v.ok).toBe(true);
  });

  it("antes de la apertura una empresa real quedaba programada y no salía nada", async () => {
    const m = montar(ANTES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    expect(r.ok && r.envio).toEqual({ resultado: "programada" });
    expect(m.enviados).toHaveLength(0);
    expect(m.tablas.invitaciones[0]).toMatchObject({ estado: "programada", vale_id: null });
  });

  it("antes de la apertura un dominio de prueba con un destinatario de prueba salía ya", async () => {
    const m = montar(ANTES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "team+startup01@example.org", dominio: "example.org", empresa: "Example", idioma: "es" });
    expect(r.ok && r.envio.resultado).toBe("enviada");
    expect(m.enviados.map((e) => e.destinatario)).toEqual(["team+startup01@example.org"]);
  });

  it("antes de la apertura la guarda mira al destinatario: dominio de prueba hacia el correo de una empresa real (a sabiendas) se programa", async () => {
    const m = montar(ANTES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, {
      comunidadId: c.id,
      email: "ceo@realcorp.com",
      dominio: "example.org",
      empresa: "Real",
      idioma: "en",
      permitirOtroDominio: true,
    });
    expect(r.ok && r.envio).toEqual({ resultado: "programada" });
    expect(m.enviados).toHaveLength(0);
  });

  it("si el correo no sale: la invitación queda pendiente con el motivo y SIN vale vigente (el que no llegó no activa nada)", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    m.fallarCorreo("resend_429");
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    expect(r.ok && r.envio).toEqual({ resultado: "fallo", motivo: "resend_429" });
    expect(m.tablas.invitaciones[0]).toMatchObject({ estado: "pendiente", ultimo_error: "resend_429", vale_id: null });
    expect(await activa(m, valesEnviados(m)[0]!)).toBe(false);
  });

  it("sin secreto no se firma nada: falla con `sin_secreto` y no sale ningún correo", async () => {
    const m = montar(DESPUES, { BVSALA_STARTUPS_SECRETO: "" });
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    expect(r.ok && r.envio).toEqual({ resultado: "fallo", motivo: "sin_secreto" });
    expect(m.enviados).toHaveLength(0);
  });

  it("una empresa, una invitación viva (también por subdominio); una comunidad en pausa no invita; D9 salvo a sabiendas", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const base = { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" };
    expect((await invitar(m.cx, EMISOR, base)).ok).toBe(true);
    expect(await invitar(m.cx, EMISOR, { ...base, email: "bo@acme.io" })).toEqual({ ok: false, fallo: "dominio_usado" });
    // La misma empresa por un subdominio: también ocupada.
    expect(await invitar(m.cx, EMISOR, { ...base, email: "bo@eu.acme.io", dominio: "eu.acme.io" })).toEqual({ ok: false, fallo: "dominio_usado" });
    expect(await invitar(m.cx, EMISOR, { ...base, dominio: "beta.io" })).toEqual({ ok: false, fallo: "dominio_distinto" });
    expect((await invitar(m.cx, EMISOR, { ...base, dominio: "beta.io", permitirOtroDominio: true })).ok).toBe(true);
    await pausarComunidad(m.cx, EMISOR, c.id, false);
    expect(await invitar(m.cx, EMISOR, { ...base, email: "x@gamma.io", dominio: "gamma.io" })).toEqual({ ok: false, fallo: "comunidad_pausada" });
    expect(await invitar(m.cx, EMISOR, { ...base, comunidadId: OTRO })).toEqual({ ok: false, fallo: "comunidad" });
  });

  it("el nombre privado de la comunidad no sale nunca: ni en el correo, ni en el registro, ni en lo que ve quien solicita", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m, { nombre: CENTINELA, modo: "auto", dominios: "acme.io" });
    const token = tokenVigente(SECRETO, c) as string;
    const r = await solicitar(m.cx, { token, empresa: "Acme", web: "acme.io", email: "ana@acme.io", nota: null, idioma: "en" });
    expect(JSON.stringify(r)).not.toContain(CENTINELA);
    await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "bo@beta.io", dominio: "beta.io", empresa: "Beta", idioma: "es" });
    expect(m.enviados).toHaveLength(2);
    for (const e of m.enviados) {
      expect(e.correo.html).not.toContain(CENTINELA);
      expect(e.correo.texto).not.toContain(CENTINELA);
      expect(e.correo.asunto).not.toContain(CENTINELA);
    }
    expect(JSON.stringify(m.tablas.eventos)).not.toContain(CENTINELA);
  });
});

describe("reenviar y revocar: solo el vale VIGENTE de una invitación viva activa algo", () => {
  it("reenviar: un vale NUEVO por correo, el anterior ya no activa nada, y el contador sube", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    if (!r.ok) throw new Error("no");
    const viejo = m.tablas.invitaciones[0]!.vale_id!;
    m.avanzar(3_600_000);
    const otra = await reenviar(m.cx, EMISOR, r.invitacion.id);
    expect(otra.ok && otra.envio.resultado).toBe("enviada");
    const nuevo = m.tablas.invitaciones[0]!.vale_id!;
    expect(nuevo).not.toBe(viejo);
    expect(m.tablas.invitaciones[0]!.envios).toBe(2);
    expect(await activa(m, viejo)).toBe(false);
    expect(await activa(m, nuevo)).toBe(true);
    expect(m.enviados).toHaveLength(2);
    expect(m.tablas.eventos.find((e) => e.accion === "enviar" && e.detalle.vale_anterior === viejo)).toBeTruthy();
  });

  it("reenviar que falla: la invitación vuelve a pendiente, sin ningún enlace vivo, para volver a pulsar", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    if (!r.ok) throw new Error("no");
    const viejo = m.tablas.invitaciones[0]!.vale_id!;
    m.fallarCorreo();
    await reenviar(m.cx, EMISOR, r.invitacion.id);
    expect(m.tablas.invitaciones[0]).toMatchObject({ estado: "pendiente", vale_id: null, ultimo_error: "resend_500" });
    for (const v of [viejo, ...valesEnviados(m)]) expect(await activa(m, v), v).toBe(false);
    m.arreglarCorreo();
    expect((await reenviar(m.cx, EMISOR, r.invitacion.id)).ok).toBe(true);
    expect(await activa(m, m.tablas.invitaciones[0]!.vale_id!)).toBe(true);
  });

  it("una caducada se puede reenviar; una activada o revocada, no", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    if (!r.ok) throw new Error("no");
    m.avanzar(15 * 86_400_000);
    expect((await reenviar(m.cx, EMISOR, r.invitacion.id)).ok).toBe(true);
    expect((await revocar(m.cx, EMISOR, r.invitacion.id)).ok).toBe(true);
    expect(await reenviar(m.cx, EMISOR, r.invitacion.id)).toEqual({ ok: false, fallo: "estado" });
    expect(await revocar(m.cx, EMISOR, r.invitacion.id)).toEqual({ ok: false, fallo: "estado" });
    expect(await reenviar(m.cx, EMISOR, OTRO)).toEqual({ ok: false, fallo: "no_existe" });
  });

  it("revocar: ningún vale de la invitación activa nada (ni el vigente ni los anteriores) y el dominio queda libre", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const base = { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" };
    const r = await invitar(m.cx, EMISOR, base);
    if (!r.ok) throw new Error("no");
    await reenviar(m.cx, EMISOR, r.invitacion.id);
    expect(await revocar(m.cx, EMISOR, r.invitacion.id)).toEqual({ ok: true });
    expect(m.tablas.invitaciones[0]).toMatchObject({ estado: "revocada" });
    for (const v of valesEnviados(m)) expect(await activa(m, v), v).toBe(false);
    expect((await invitar(m.cx, EMISOR, base)).ok).toBe(true);
    sinCorreos(m);
  });

  it("⛔ dos «Reenviar» a la vez (dos pestañas): sale UN correo, queda UN vale vivo, y tras revocar, ninguno", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    if (!r.ok) throw new Error("no");
    const [a, b] = await Promise.all([reenviar(m.cx, EMISOR, r.invitacion.id), reenviar(m.cx, EMISOR, r.invitacion.id)]);
    const resultados = [a, b].map((x) => (x.ok ? x.envio.resultado : x.fallo)).sort();
    expect(resultados).toEqual(["enviada", "fallo"]);
    expect(m.enviados).toHaveLength(2); // el de invitar y UNO de los dos reenvíos
    const vivos = [];
    for (const v of valesEnviados(m)) if (await activa(m, v)) vivos.push(v);
    expect(vivos).toEqual([m.tablas.invitaciones[0]!.vale_id]);
    await revocar(m.cx, EMISOR, r.invitacion.id);
    for (const v of valesEnviados(m)) expect(await activa(m, v), v).toBe(false);
  });

  it("⛔ otro reenvío se cuela entre leer y reservar: el que llega tarde no reserva ni manda nada", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    if (!r.ok) throw new Error("no");
    let colado: Awaited<ReturnType<typeof reenviar>> | null = null;
    m.ganchos.antesDeCambiar = async () => {
      m.ganchos.antesDeCambiar = null;
      colado = await reenviar(m.cx, EMISOR, r.invitacion.id);
    };
    const tarde = await reenviar(m.cx, EMISOR, r.invitacion.id);
    expect(colado).toMatchObject({ ok: true, envio: { resultado: "enviada" } });
    expect(tarde).toEqual({ ok: true, envio: { resultado: "fallo", motivo: "estado" } });
    expect(m.enviados).toHaveLength(2);
    await revocar(m.cx, EMISOR, r.invitacion.id);
    for (const v of valesEnviados(m)) expect(await activa(m, v), v).toBe(false);
  });

  it("⛔ revocada MIENTRAS sale el correo: se queda revocada y el vale de ese correo no activa nada", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    if (!r.ok) throw new Error("no");
    m.mientrasSale(async () => {
      expect(await revocar(m.cx, EMISOR, r.invitacion.id)).toEqual({ ok: true });
    });
    const otra = await reenviar(m.cx, EMISOR, r.invitacion.id);
    expect(otra).toEqual({ ok: true, envio: { resultado: "fallo", motivo: "estado" } });
    expect(m.tablas.invitaciones[0]!.estado).toBe("revocada");
    for (const v of valesEnviados(m)) expect(await activa(m, v), v).toBe(false);
  });

  it("un envío atascado (`enviando` de hace más de un cuarto de hora) se puede reenviar, y su vale deja de valer", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const r = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    if (!r.ok) throw new Error("no");
    // La función se cortó después de reservar: la fila se quedó en `enviando`.
    const fila = m.tablas.invitaciones[0]!;
    fila.estado = "enviando";
    const atascado = fila.vale_id!;
    expect(await reenviar(m.cx, EMISOR, fila.id)).toEqual({ ok: false, fallo: "estado" });
    m.avanzar(16 * 60_000);
    const otra = await reenviar(m.cx, EMISOR, fila.id);
    expect(otra.ok && otra.envio.resultado).toBe("enviada");
    expect(await activa(m, atascado)).toBe(false);
    expect(await activa(m, m.tablas.invitaciones[0]!.vale_id!)).toBe(true);
  });
});

describe("el lote", () => {
  it("cada línea es una invitación; los fallos, con su línea; pausas entre correos; D8 programa las reales", async () => {
    const m = montar(ANTES);
    const c = await conComunidad(m);
    const r = await invitarEnLote(m.cx, EMISOR, {
      comunidadId: c.id,
      idioma: "en",
      texto: ["ana@example.org, example.org, Example", "bo@bivelio.com, bivelio.com, BiVelio", "cy@acme.io, acme.io, Acme", "mal", "dy@beta.io, gamma.io, Beta"].join("\n"),
    });
    expect(r).toEqual({
      ok: true,
      resultado: { enviadas: 2, programadas: 1, fallidas: 0, errores: [{ linea: 4, fallo: "formato" }, { linea: 5, fallo: "dominio_distinto" }] },
    });
    expect(m.enviados.map((e) => e.destinatario)).toEqual(["ana@example.org", "bo@bivelio.com"]);
    // Una pausa ANTES del segundo correo, ninguna antes del primero ni de una programada.
    expect(m.esperas).toEqual([600]);
  });

  it("una empresa que ya está dentro, con su línea; demasiadas líneas o la comunidad mal, el lote entero", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    const r = await invitarEnLote(m.cx, EMISOR, { comunidadId: c.id, idioma: "en", texto: "bo@acme.io, acme.io, Acme\ncy@us.acme.io, us.acme.io, Acme US" });
    expect(r.ok && r.resultado.errores).toEqual([
      { linea: 1, fallo: "dominio_usado" },
      { linea: 2, fallo: "dominio_usado" },
    ]);
    const muchas = Array.from({ length: 51 }, (_, i) => `u@d${i}.io, d${i}.io`).join("\n");
    expect(await invitarEnLote(m.cx, EMISOR, { comunidadId: c.id, idioma: "en", texto: muchas })).toEqual({ ok: false, fallo: "demasiadas" });
    expect(await invitarEnLote(m.cx, EMISOR, { comunidadId: OTRO, idioma: "en", texto: "a@b.io, b.io" })).toEqual({ ok: false, fallo: "comunidad" });
  });
});

describe("las programadas: «Enviar ahora» desde la apertura (14-12-2026), sin cron", () => {
  it("⛔ las que quedaron programadas el 12-12 se pueden mandar HOY (14-12-2026), sin esperar a enero", async () => {
    const m = montar(ANTES);
    const c = await conComunidad(m);
    await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    expect(m.tablas.invitaciones[0]).toMatchObject({ estado: "programada", vale_id: null });
    m.avanzar(HOY - ANTES);
    expect(await enviarProgramadas(m.cx, EMISOR)).toEqual({ ok: true, enviadas: 1, fallidas: 0, restantes: 0 });
    expect(m.enviados.map((e) => e.destinatario)).toEqual(["ana@acme.io"]);
    expect(m.tablas.invitaciones[0]).toMatchObject({ estado: "enviada" });
    expect(m.tablas.eventos.map((e) => e.accion)).toContain("enviar_programadas");
  });

  it("antes de la apertura no sale nada; desde ella salen todas, con sus vales recién emitidos", async () => {
    const m = montar(ANTES);
    const c = await conComunidad(m);
    for (const d of ["acme.io", "beta.io"]) {
      await invitar(m.cx, EMISOR, { comunidadId: c.id, email: `ana@${d}`, dominio: d, empresa: d, idioma: "en" });
    }
    expect(await enviarProgramadas(m.cx, EMISOR)).toEqual({ ok: false, fallo: "antes_de_la_apertura" });
    expect(m.enviados).toHaveLength(0);
    m.avanzar(DESPUES - ANTES);
    expect(await enviarProgramadas(m.cx, EMISOR)).toEqual({ ok: true, enviadas: 2, fallidas: 0, restantes: 0 });
    expect(m.enviados).toHaveLength(2);
    expect(m.tablas.invitaciones.every((i) => i.estado === "enviada")).toBe(true);
    // El vale nace HOY: dura 14 días desde el envío, no desde que se programó.
    const v = verificarVale(valeDelCorreo(m.enviados[0]!.correo).vale, m.enviados[0]!.destinatario, { secreto: SECRETO, ahora: DESPUES + 13 * 86_400_000 });
    expect(v.ok).toBe(true);
    expect(m.esperas).toEqual([600]);
  });

  it("⛔ «Enviar ahora» pulsado dos veces a la vez (o tras un corte): cada empresa recibe UN correo y tiene UN vale vivo", async () => {
    const m = montar(ANTES);
    const c = await conComunidad(m);
    const dominios = ["acme.io", "beta.io", "gamma.io"];
    for (const d of dominios) await invitar(m.cx, EMISOR, { comunidadId: c.id, email: `ana@${d}`, dominio: d, empresa: d, idioma: "en" });
    m.avanzar(DESPUES - ANTES);
    const [a, b] = await Promise.all([enviarProgramadas(m.cx, EMISOR), enviarProgramadas(m.cx, EMISOR)]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.enviadas + b.enviadas).toBe(3);
    expect(a.fallidas + b.fallidas).toBe(0);
    expect(m.enviados.map((e) => e.destinatario).sort()).toEqual(dominios.map((d) => `ana@${d}`).sort());
    for (const inv of m.tablas.invitaciones) {
      const suyos = m.enviados.filter((e) => e.destinatario === inv.email).map((e) => valeDelCorreo(e.correo).valeId);
      expect(suyos).toEqual([inv.vale_id]);
    }
  });
});

describe("las solicitudes", () => {
  async function conEnlace(m: ReturnType<typeof montar>, extra: Record<string, unknown> = {}) {
    const c = await conComunidad(m, extra);
    const token = tokenVigente(SECRETO, c);
    if (!token || token === "desincronizado") throw new Error("sin enlace");
    return { c, token };
  }
  const datos = (token: string, extra: Record<string, unknown> = {}) => ({
    token,
    empresa: "Acme",
    web: "https://www.acme.io/",
    email: "Ana@Acme.io",
    nota: "Batch W27",
    idioma: "fr",
    ...extra,
  });

  it("una solicitud nueva queda pendiente, sin correo; aprobarla crea la invitación y manda el correo", async () => {
    const m = montar(DESPUES);
    const { token } = await conEnlace(m);
    expect(await solicitar(m.cx, datos(token))).toEqual({ resultado: "recibida" });
    expect(m.tablas.solicitudes[0]).toMatchObject({ estado: "pendiente", dominio: "acme.io", email: "ana@acme.io", idioma: "fr", nota: "Batch W27", trampa: false });
    expect(m.enviados).toHaveLength(0);
    const r = await aprobar(m.cx, EMISOR, m.tablas.solicitudes[0]!.id);
    expect(r.ok && r.envio.resultado).toBe("enviada");
    expect(m.tablas.solicitudes[0]).toMatchObject({ estado: "aprobada", resuelta_por: EMISOR });
    expect(m.tablas.invitaciones[0]).toMatchObject({ solicitud_id: m.tablas.solicitudes[0]!.id, estado: "enviada" });
    // Pedida desde la página en francés: el correo, en inglés; el enlace, en francés.
    expect(m.enviados[0]!.correo.asunto).toBe("Your free year of UnTwice Cloud Team");
    expect(valeDelCorreo(m.enviados[0]!.correo).url.startsWith(`${ORIGEN}/fr/dashboard/account?vale=`)).toBe(true);
    expect(await aprobar(m.cx, EMISOR, m.tablas.solicitudes[0]!.id)).toEqual({ ok: false, fallo: "estado" });
    sinCorreos(m);
  });

  it("rechazar no manda NINGÚN correo (el OK del CEO cubre solo el del año gratis); el motivo no va al registro", async () => {
    const m = montar(DESPUES);
    const { token } = await conEnlace(m);
    await solicitar(m.cx, datos(token));
    const id = m.tablas.solicitudes[0]!.id;
    expect(await rechazar(m.cx, EMISOR, id, { motivo: "No sale en la cartera" })).toEqual({ ok: true });
    expect(m.enviados).toHaveLength(0);
    expect(m.tablas.solicitudes[0]).toMatchObject({ estado: "rechazada", motivo_rechazo: "No sale en la cartera" });
    expect(JSON.stringify(m.tablas.eventos)).not.toContain("cartera");
    expect(await rechazar(m.cx, EMISOR, id, {})).toEqual({ ok: false, fallo: "estado" });
  });

  it("la misma dirección para el mismo dominio: la misma respuesta y nada guardado", async () => {
    const m = montar(DESPUES);
    const { token } = await conEnlace(m);
    await solicitar(m.cx, datos(token));
    expect(await solicitar(m.cx, datos(token, { empresa: "Acme bis" }))).toEqual({ resultado: "recibida" });
    expect(m.tablas.solicitudes).toHaveLength(1);
    expect(m.tablas.eventos.map((e) => e.accion)).toContain("solicitud_repetida");
  });

  it("⛔ nadie reserva una empresa sin su buzón: tras «nadie@victima.io», la de verdad entra en la cola y se puede aprobar", async () => {
    const m = montar(DESPUES);
    const { token } = await conEnlace(m);
    await solicitar(m.cx, datos(token, { web: "victima.io", email: "nadie@victima.io", empresa: "Víctima" }));
    expect(await solicitar(m.cx, datos(token, { web: "victima.io", email: "ceo@victima.io", empresa: "Víctima" }))).toEqual({ resultado: "recibida" });
    expect(m.tablas.solicitudes.map((s) => [s.email, s.estado])).toEqual([
      ["nadie@victima.io", "pendiente"],
      ["ceo@victima.io", "pendiente"],
    ]);
    expect(m.tablas.eventos.find((e) => e.accion === "solicitud" && e.detalle.otras_de_la_empresa === 1)).toBeTruthy();
    // El emisor aprueba la de verdad; la otra ya no puede tener un año aparte.
    const real = m.tablas.solicitudes.find((s) => s.email === "ceo@victima.io")!;
    const r = await aprobar(m.cx, EMISOR, real.id);
    expect(r.ok && r.envio.resultado).toBe("enviada");
    expect(m.enviados.map((e) => e.destinatario)).toEqual(["ceo@victima.io"]);
    expect(await aprobar(m.cx, EMISOR, m.tablas.solicitudes[0]!.id)).toEqual({ ok: false, fallo: "dominio_usado" });
    // Y una rechazada no bloquea a otra dirección.
    const otra = await conEnlace(m);
    await solicitar(m.cx, datos(otra.token, { web: "zeta.io", email: "x@zeta.io" }));
    await rechazar(m.cx, EMISOR, m.tablas.solicitudes.find((s) => s.dominio === "zeta.io")!.id, {});
    await solicitar(m.cx, datos(otra.token, { web: "zeta.io", email: "y@zeta.io" }));
    expect(m.tablas.solicitudes.filter((s) => s.dominio === "zeta.io").map((s) => s.estado)).toEqual(["rechazada", "pendiente"]);
  });

  it("datos que no valen: `invalida` con el motivo (D9, gratuito, desechable)", async () => {
    const m = montar(DESPUES);
    const { token } = await conEnlace(m);
    expect(await solicitar(m.cx, datos(token, { email: "ana@acme.co" }))).toEqual({ resultado: "invalida", fallo: "dominio_distinto" });
    expect(await solicitar(m.cx, datos(token, { web: "gmail.com", email: "ana@gmail.com" }))).toEqual({ resultado: "invalida", fallo: "correo_gratuito" });
    expect(await solicitar(m.cx, datos(token, { web: "mailinator.com", email: "a@mailinator.com" }))).toEqual({ resultado: "invalida", fallo: "correo_desechable" });
    expect(await solicitar(m.cx, datos(token, { empresa: "" }))).toEqual({ resultado: "invalida", fallo: "empresa" });
    expect(m.tablas.solicitudes).toHaveLength(0);
  });

  it("los límites por correo y por dominio solo se gastan con un enlace de verdad y datos válidos", async () => {
    const m = montar(DESPUES);
    const { token } = await conEnlace(m);
    const llamadas: string[] = [];
    const limitar = (email: string, dominio: string) => {
      llamadas.push(`${email} ${dominio}`);
      return false;
    };
    expect(await solicitar(m.cx, datos("x".repeat(43)), { limitar })).toEqual({ resultado: "no_existe" });
    expect(await solicitar(m.cx, datos(token, { email: "ana@acme.co" }), { limitar })).toEqual({ resultado: "invalida", fallo: "dominio_distinto" });
    expect(llamadas).toEqual([]);
    expect(await solicitar(m.cx, datos(token), { limitar })).toEqual({ resultado: "limite" });
    expect(llamadas).toEqual(["ana@acme.io acme.io"]);
    expect(m.tablas.solicitudes).toHaveLength(0);
  });

  it("el campo trampa relleno: se guarda igual, marcada, y nunca se aprueba sola", async () => {
    const m = montar(DESPUES);
    const { token } = await conEnlace(m, { modo: "auto", dominios: "acme.io" });
    expect(await solicitar(m.cx, { ...datos(token), trampa: true })).toEqual({ resultado: "recibida" });
    expect(m.tablas.solicitudes[0]).toMatchObject({ estado: "pendiente", trampa: true });
    expect(m.tablas.invitaciones).toHaveLength(0);
    expect(m.enviados).toHaveLength(0);
    expect(m.tablas.eventos.find((e) => e.accion === "solicitud")!.detalle.trampa).toBe(true);
  });

  it("no existe: token inventado, comunidad en pausa, «solo invitación» o enlace retirado o rotado", async () => {
    const m = montar(DESPUES);
    const { c, token } = await conEnlace(m);
    expect(await solicitar(m.cx, datos("x".repeat(43)))).toEqual({ resultado: "no_existe" });
    expect(await solicitar(m.cx, datos("corto"))).toEqual({ resultado: "no_existe" });
    await pausarComunidad(m.cx, EMISOR, c.id, false);
    expect(await solicitar(m.cx, datos(token))).toEqual({ resultado: "no_existe" });
    await pausarComunidad(m.cx, EMISOR, c.id, true);
    await cambiarEnlace(m.cx, EMISOR, c.id, false);
    expect(await solicitar(m.cx, datos(token))).toEqual({ resultado: "no_existe" });
    const solo = await conComunidad(m, { nombre: "Solo invitación", modo: "solo_invitacion" });
    expect(solo.enlace_huella).toBeNull();
    expect(m.tablas.solicitudes).toHaveLength(0);
  });

  it("modo auto + dominio EXACTO en la lista: se aprueba sola y el correo sale (o se programa antes del 1-1-2027)", async () => {
    const m = montar(DESPUES);
    const { token } = await conEnlace(m, { modo: "auto", dominios: "acme.io" });
    expect(await solicitar(m.cx, datos(token))).toEqual({ resultado: "recibida" });
    expect(m.tablas.solicitudes[0]).toMatchObject({ estado: "aprobada", resuelta_por: null });
    expect(m.tablas.invitaciones[0]).toMatchObject({ estado: "enviada", creada_por: null });
    // El emisor del vale es quien creó la comunidad.
    const v = verificarVale(valeDelCorreo(m.enviados[0]!.correo).vale, "ana@acme.io", { secreto: SECRETO, ahora: DESPUES });
    expect(v.ok && v.vale.r).toBe(EMISOR);
    // Un dominio fuera de la lista espera al emisor.
    await solicitar(m.cx, datos(token, { web: "beta.io", email: "bo@beta.io" }));
    expect(m.tablas.solicitudes.find((s) => s.dominio === "beta.io")).toMatchObject({ estado: "pendiente" });

    const antes = montar(ANTES);
    const { token: t2 } = await conEnlace(antes, { modo: "auto", dominios: "acme.io" });
    await solicitar(antes.cx, datos(t2));
    expect(antes.tablas.invitaciones[0]).toMatchObject({ estado: "programada" });
    expect(antes.enviados).toHaveLength(0);
  });

  it("⛔ modo auto: los subdominios no dan más años (acme.io, eu.acme.io y us.acme.io → UNA invitación; el resto, a la cola)", async () => {
    const m = montar(DESPUES);
    const { token } = await conEnlace(m, { modo: "auto", dominios: "acme.io, eu.acme.io, us.acme.io" });
    for (const d of ["acme.io", "eu.acme.io", "us.acme.io"]) {
      expect(await solicitar(m.cx, datos(token, { web: d, email: `ceo@${d}` }))).toEqual({ resultado: "recibida" });
    }
    expect(m.tablas.invitaciones).toHaveLength(1);
    expect(m.enviados).toHaveLength(1);
    expect(m.tablas.solicitudes.map((s) => [s.dominio, s.estado])).toEqual([
      ["acme.io", "aprobada"],
      ["eu.acme.io", "pendiente"],
      ["us.acme.io", "pendiente"],
    ]);
    expect(m.tablas.eventos.filter((e) => e.accion === "solicitud" && e.detalle.ya_invitada === true)).toHaveLength(2);
    // Y aprobarlas a mano tampoco da otro año.
    expect(await aprobar(m.cx, EMISOR, m.tablas.solicitudes[1]!.id)).toEqual({ ok: false, fallo: "dominio_usado" });
  });

  it("modo auto, un subdominio solo con su padre en la lista: espera al emisor", async () => {
    const m = montar(DESPUES);
    const { token } = await conEnlace(m, { modo: "auto", dominios: "acme.io" });
    await solicitar(m.cx, datos(token, { web: "eu.acme.io", email: "ceo@eu.acme.io" }));
    expect(m.tablas.solicitudes[0]).toMatchObject({ estado: "pendiente" });
    expect(m.tablas.invitaciones).toHaveLength(0);
  });

  it("modo auto, pero quien creó la comunidad ya no es emisor: no se aprueba sola", async () => {
    const m = montar(DESPUES);
    const r = await crearComunidad(m.cx, OTRO, { nombre: "Socio", modo: "auto", dominios: "acme.io", codigo: "p50" });
    if (!r.ok) throw new Error(r.fallo);
    const token = tokenVigente(SECRETO, r.comunidad) as string;
    await solicitar(m.cx, datos(token));
    expect(m.tablas.solicitudes[0]).toMatchObject({ estado: "pendiente" });
    expect(m.tablas.invitaciones).toHaveLength(0);
    expect(m.tablas.eventos.map((e) => e.accion)).toContain("auto_sin_emisor");
  });

  it("una invitación directa a una empresa con una solicitud esperando: que se apruebe la solicitud", async () => {
    const m = montar(DESPUES);
    const { c, token } = await conEnlace(m);
    await solicitar(m.cx, datos(token));
    expect(await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" })).toEqual({
      ok: false,
      fallo: "solicitud_pendiente",
    });
  });
});

describe("las comunidades y su enlace", () => {
  it("el código lo escribe SIEMPRE el emisor (libre y con forma); sin código no hay comunidad", async () => {
    const m = montar();
    expect(await crearComunidad(m.cx, EMISOR, { nombre: "A", modo: "manual" })).toEqual({ ok: false, fallo: "codigo" });
    expect((await crearComunidad(m.cx, EMISOR, { nombre: "B", modo: "manual", codigo: "P07" })).ok).toBe(true);
    expect(m.tablas.comunidades.map((c) => c.codigo)).toEqual(["p07"]);
    expect(await crearComunidad(m.cx, EMISOR, { nombre: "C", modo: "manual", codigo: "p07" })).toEqual({ ok: false, fallo: "codigo" });
    expect(await crearComunidad(m.cx, EMISOR, { nombre: "C", modo: "manual", codigo: "zz" })).toEqual({ ok: false, fallo: "codigo" });
  });

  it("el código se corrige mientras no hay invitaciones; con una, se queda (ya viajó en un vale)", async () => {
    const m = montar();
    const c = await conComunidad(m, { codigo: "p01" });
    const otra = await conComunidad(m, { codigo: "p02" });
    const editar = (codigo: string) => editarComunidad(m.cx, EMISOR, c.id, { nombre: "Socio privado", modo: "manual", codigo });
    expect(await editar("p02")).toEqual({ ok: false, fallo: "codigo" });
    expect(await editar("no")).toEqual({ ok: false, fallo: "codigo" });
    const r = await editar("p14");
    expect(r.ok && r.comunidad.codigo).toBe("p14");
    expect(m.tablas.eventos.find((e) => e.accion === "comunidad_editar")!.detalle).toMatchObject({ socio: "p14", socio_anterior: "p01" });
    await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    expect(await editar("p15")).toEqual({ ok: false, fallo: "codigo_fijo" });
    // Sin tocar el código (el mismo, o sin él), editar sigue funcionando.
    expect((await editar("p14")).ok).toBe(true);
    expect((await editarComunidad(m.cx, EMISOR, c.id, { nombre: "Otro nombre", modo: "manual" })).ok).toBe(true);
    expect(otra.codigo).toBe("p02");
  });

  it("los datos: nombre, contacto, modo y dominios comprobados", async () => {
    const m = montar();
    const base = { codigo: "p20" };
    expect(await crearComunidad(m.cx, EMISOR, { ...base, nombre: " ", modo: "manual" })).toEqual({ ok: false, fallo: "nombre" });
    expect(await crearComunidad(m.cx, EMISOR, { ...base, nombre: "A", modo: "manual", contacto: "no" })).toEqual({ ok: false, fallo: "contacto" });
    expect(await crearComunidad(m.cx, EMISOR, { ...base, nombre: "A", modo: "otro" })).toEqual({ ok: false, fallo: "modo" });
    expect(await crearComunidad(m.cx, EMISOR, { ...base, nombre: "A", modo: "auto", dominios: "acme.io, no-es" })).toEqual({ ok: false, fallo: "dominios", invalidos: ["no-es"] });
    const r = await crearComunidad(m.cx, EMISOR, { ...base, nombre: "A", modo: "auto", dominios: "Acme.io\nhttps://beta.dev", contacto: "Deals@Socio.example", notas: " nota " });
    expect(r.ok && r.comunidad).toMatchObject({ dominios: ["acme.io", "beta.dev"], contacto_email: "deals@socio.example", notas: "nota" });
  });

  it("rotar: el enlace anterior deja de valer; retirar y volver a crear NUNCA resucita uno viejo", async () => {
    const m = montar();
    const c = await conComunidad(m);
    const v1 = tokenVigente(SECRETO, c) as string;
    expect(c.enlace_version).toBe(1);
    const rotada = await cambiarEnlace(m.cx, EMISOR, c.id, false);
    if (!rotada.ok) throw new Error("no");
    const v2 = tokenVigente(SECRETO, rotada.comunidad) as string;
    expect(v2).not.toBe(v1);
    expect(await m.cx.repo.comunidadPorHuella(huellaDeToken(v1))).toBeNull();
    const retirada = await cambiarEnlace(m.cx, EMISOR, c.id, true);
    expect(retirada.ok && retirada.comunidad.enlace_huella).toBeNull();
    const otra = await cambiarEnlace(m.cx, EMISOR, c.id, false);
    if (!otra.ok) throw new Error("no");
    expect(otra.comunidad.enlace_version).toBe(3);
    const v3 = tokenVigente(SECRETO, otra.comunidad) as string;
    expect([v1, v2]).not.toContain(v3);
    expect(v3).toBe(tokenDeSolicitud(SECRETO, c.id, 3));
  });

  it("sin secreto: la comunidad se crea sin enlace, y crear uno dice `sin_secreto`", async () => {
    const m = montar(DESPUES, { BVSALA_STARTUPS_SECRETO: "" });
    const c = await conComunidad(m);
    expect(c.enlace_huella).toBeNull();
    expect(await cambiarEnlace(m.cx, EMISOR, c.id, false)).toEqual({ ok: false, fallo: "sin_secreto" });
  });

  it("pasar a «solo invitación» retira el enlace; volver a manual crea uno nuevo", async () => {
    const m = montar();
    const c = await conComunidad(m);
    const e1 = await editarComunidad(m.cx, EMISOR, c.id, { nombre: "Socio", modo: "solo_invitacion" });
    expect(e1.ok && e1.comunidad.enlace_huella).toBeNull();
    const e2 = await editarComunidad(m.cx, EMISOR, c.id, { nombre: "Socio", modo: "manual" });
    expect(e2.ok && e2.comunidad.enlace_version).toBe(2);
    expect(await cambiarEnlace(m.cx, EMISOR, (await conComunidad(m, { nombre: "X", modo: "solo_invitacion" })).id, false)).toEqual({ ok: false, fallo: "modo" });
    expect(await editarComunidad(m.cx, EMISOR, OTRO, { nombre: "X", modo: "manual" })).toEqual({ ok: false, fallo: "no_existe" });
    sinCorreos(m);
  });
});

describe("las activaciones, leídas de Stripe", () => {
  it("una enviada cuya empresa abrió una suscripción del programa pasa a activada: por su vale vigente o por su dominio", async () => {
    const m = montar(DESPUES);
    const c = await conComunidad(m);
    const a = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "ana@acme.io", dominio: "acme.io", empresa: "Acme", idioma: "en" });
    const b = await invitar(m.cx, EMISOR, { comunidadId: c.id, email: "bo@beta.io", dominio: "beta.io", empresa: "Beta", idioma: "en" });
    if (!a.ok || !b.ok) throw new Error("no");
    const valeA = m.tablas.invitaciones.find((i) => i.id === a.invitacion.id)!.vale_id!;
    const valeViejoB = m.tablas.invitaciones.find((i) => i.id === b.invitacion.id)!.vale_id!;
    // B se activó con su primer vale justo antes de un reenvío: se casa por el dominio.
    await reenviar(m.cx, EMISOR, b.invitacion.id);
    const creada = Math.floor(DESPUES / 1000) + 60;
    const lista = await m.cx.repo.invitaciones(10);
    const despues = await anotarActivaciones(
      m.cx,
      lista,
      new Map([
        [valeA, { creada, estado: "trialing", dominio: "acme.io", suscripcion: "sub_A" }],
        [valeViejoB, { creada, estado: "trialing", dominio: "beta.io", suscripcion: "sub_B" }],
      ]),
    );
    expect(despues.map((i) => i.estado).sort()).toEqual(["activada", "activada"]);
    expect(despues[0]!.activada_en).toBe(new Date(creada * 1000).toISOString());
    // Sin nada en Stripe, nada cambia.
    expect(await anotarActivaciones(m.cx, lista, new Map())).toBe(lista);
  });
});
