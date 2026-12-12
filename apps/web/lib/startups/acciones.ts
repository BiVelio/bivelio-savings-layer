import { STARTUPS, firmarVale, secretoDeStartups } from "@/lib/billing/startups";
import { PARAMETRO_DEL_VALE } from "@/lib/billing/startups-barra";
import { IDIOMAS, type CorreoCompuesto, type Idioma, type ResultadoEnvio } from "@/lib/correo/invitacion";
import { componerAnoGratis } from "@/lib/correo/startups";

import {
  CONSOLA,
  admiteSolicitudes,
  antesDeLaApertura,
  codigoDeFallo,
  comprobarDatos,
  decidirEnvio,
  decidirSolicitud,
  envioAtascado,
  esFormaDeToken,
  estadoVisible,
  huellaDeToken,
  leerLote,
  limpiarTexto,
  nuevoValeIdDeLaConsola,
  puedeReenviar,
  puedeRevocar,
  type ErrorDeLote,
  type FalloDeDatos,
} from "./consola";
import { Conflicto, type Comunidad, type Invitacion, type Repo } from "./datos";
import type { Activacion } from "./stripe";

/**
 * LAS ACCIONES DE LA CONSOLA DE STARTUPS: invitar (una o en lote), reenviar,
 * revocar, aprobar o rechazar una solicitud, mandar las programadas y recibir
 * una solicitud del formulario público. Todo lo de fuera llega en `Contexto`
 * (la base, el correo, el reloj, el entorno), así que se prueban enteras sin
 * red (acciones.test.ts).
 *
 * EL VALE ES EL DE SIEMPRE: `firmarVale` de lib/billing/startups.ts, con el
 * código de la comunidad como `socio` y el emisor como `emisor`. EL EMISOR
 * SIEMPRE ES JMFISA (12-12-2026): quien pulsa en la consola es un emisor por
 * construcción, y lo que se aprueba solo lleva el id de quien creó la
 * comunidad, comprobado como emisor en ese momento (`emisorVigente`).
 *
 * D8: antes del 1-1-2027 solo sale lo que es de prueba (el dominio de la
 * empresa y el del destinatario); el resto queda `programada` hasta que el
 * emisor pulse «Enviar ahora» (`enviarProgramadas`).
 *
 * El registro (startups_eventos) apunta cada paso con códigos, dominios e ids;
 * nunca un correo.
 */

export interface Contexto {
  repo: Repo;
  enviar: (correo: CorreoCompuesto, destinatario: string, idempotencia: string) => Promise<ResultadoEnvio>;
  ahora: () => number;
  entorno: Record<string, string | undefined>;
  /** El origen de los enlaces de los correos (`https://app.untwice.com`). */
  origen: string;
  esperar: (ms: number) => Promise<void>;
  /** ¿Sigue siendo emisor este usuario (en la lista y con el correo verificado)? */
  emisorVigente: (userId: string) => Promise<boolean>;
}

export type Fallo =
  | FalloDeDatos
  | "comunidad"
  | "comunidad_pausada"
  | "dominio_usado"
  | "solicitud_pendiente"
  | "estado"
  | "no_existe"
  | "antes_de_la_apertura"
  | "demasiadas";

export type ResultadoDeEnvio =
  | { resultado: "enviada"; valeId: string; caduca: string }
  | { resultado: "programada" }
  | { resultado: "fallo"; motivo: string };

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * El idioma de la invitación, de la lista, o inglés. Solo decide el del ENLACE
 * (`/<l>/dashboard/account?vale=…`, la app se abre en el suyo): el correo sale
 * siempre en inglés (lib/correo/startups.ts, decisión del CEO del 12-12-2026).
 */
export function idiomaDeCorreo(x: unknown): Idioma {
  return typeof x === "string" && (IDIOMAS as string[]).includes(x) ? (x as Idioma) : "en";
}

/** El enlace personal que lleva el correo: el mismo que da la página de los enlaces manuales. */
export function enlaceDeActivacion(origen: string, idioma: string, vale: string): string {
  return `${origen}/${idioma}/dashboard/account?${PARAMETRO_DEL_VALE}=${encodeURIComponent(vale)}`;
}

// ── Mandar (o programar) una invitación ──────────────────────────────────────

/**
 * Emite un vale NUEVO para la invitación y manda el correo, o la deja
 * programada si D8 lo pide. Tres pasos, cada uno «si la invitación sigue
 * siendo la que leí» (su `version`):
 *
 *   1. RESERVAR: `enviando`, con el vale nuevo como VIGENTE. Desde este
 *      momento el vale anterior (si lo había) ya no activa nada: solo vale el
 *      vigente de una invitación no revocada (lib/startups/anulacion.ts). Si
 *      otro la cambió antes (dos pestañas, «Enviar ahora» pulsado dos veces,
 *      una revocación), no se reserva y NO SALE NINGÚN CORREO.
 *   2. MANDAR el correo.
 *   3. APUNTAR: `enviada`. Si el correo no salió, vuelve a `pendiente` SIN
 *      vale vigente (ningún enlace a medias sigue valiendo) y con el motivo,
 *      para pulsar «Reenviar». Si la revocaron mientras salía, se queda
 *      revocada: el correo salió, pero su vale no activa nada.
 */
export async function emitirYEnviar(
  cx: Contexto,
  inv: Invitacion,
  comunidad: Pick<Comunidad, "codigo">,
  emisorId: string,
  actor: string | null,
): Promise<ResultadoDeEnvio> {
  const ahora = cx.ahora();
  const base = { comunidad_id: inv.comunidad_id, invitacion_id: inv.id, solicitud_id: inv.solicitud_id };

  if (decidirEnvio(inv.dominio, inv.email, ahora, cx.entorno) === "programar") {
    if (inv.estado === "programada") return { resultado: "programada" };
    const cambiada = await cx.repo.cambiarInvitacion(inv.id, { estado: "programada", ultimo_error: null }, { estados: ["pendiente"], version: inv.version });
    if (!cambiada) return { resultado: "fallo", motivo: "estado" };
    await cx.repo.registrar({ ...base, actor, accion: "programar", detalle: { dominio: inv.dominio, socio: comunidad.codigo } });
    return { resultado: "programada" };
  }

  // Un fallo ANTES de reservar (sin secreto, datos que no firman): la invitación se queda como estaba, con el motivo.
  const fallarAntes = async (motivo: string): Promise<ResultadoDeEnvio> => {
    const codigo = codigoDeFallo(motivo);
    await cx.repo.cambiarInvitacion(
      inv.id,
      { ultimo_error: codigo, ...(inv.estado === "programada" ? { estado: "pendiente" as const } : {}) },
      { estados: ["pendiente", "programada", "enviada", "enviando"], version: inv.version },
    );
    await cx.repo.registrar({ ...base, actor, accion: "envio_fallido", detalle: { dominio: inv.dominio, motivo: codigo } });
    return { resultado: "fallo", motivo: codigo };
  };

  const secreto = secretoDeStartups(cx.entorno);
  if (!secreto) return fallarAntes("sin_secreto");

  let firmado: ReturnType<typeof firmarVale>;
  try {
    firmado = firmarVale(
      { email: inv.email, socio: comunidad.codigo, dominio: inv.dominio, emisor: emisorId },
      { secreto, ahora, valeId: nuevoValeIdDeLaConsola() },
    );
  } catch {
    return fallarAntes("datos");
  }
  const caduca = iso(firmado.caduca * 1000);

  // 1. Reservar.
  const reservada = await cx.repo.cambiarInvitacion(
    inv.id,
    { estado: "enviando", vale_id: firmado.valeId, vale_emitido_en: iso(ahora), caduca_en: caduca, ultimo_error: null },
    { estados: ["pendiente", "programada", "enviada", "enviando"], version: inv.version },
  );
  if (!reservada) return { resultado: "fallo", motivo: "estado" };

  // 2. Mandar. El correo, en inglés; el idioma de la invitación, solo en el enlace.
  const correo = componerAnoGratis({
    empresa: inv.empresa,
    enlace: enlaceDeActivacion(cx.origen, idiomaDeCorreo(inv.idioma), firmado.vale),
    dias: STARTUPS.diasDeValidez,
    asientos: STARTUPS.asientos,
    avisos: STARTUPS.diasDeAviso,
  });
  const envio = await cx.enviar(correo, inv.email, `bvsala-startups-${firmado.valeId}`);
  if (!envio.ok) {
    const codigo = codigoDeFallo(envio.motivo);
    await cx.repo.cambiarInvitacion(
      inv.id,
      { estado: "pendiente", vale_id: null, vale_emitido_en: null, caduca_en: null, ultimo_error: codigo },
      { estados: ["enviando"], version: reservada.version },
    );
    await cx.repo.registrar({ ...base, actor, accion: "envio_fallido", detalle: { dominio: inv.dominio, motivo: codigo } });
    return { resultado: "fallo", motivo: codigo };
  }

  // 3. Apuntar.
  const enviada = await cx.repo.cambiarInvitacion(
    inv.id,
    { estado: "enviada", enviada_en: iso(ahora), envios: reservada.envios + 1 },
    { estados: ["enviando"], version: reservada.version },
  );
  if (!enviada) {
    // La revocaron mientras salía el correo: su vale no es el vigente de una invitación viva, no activa nada.
    await cx.repo.registrar({ ...base, actor, accion: "envio_fallido", detalle: { dominio: inv.dominio, motivo: "revocada_al_enviar" } });
    return { resultado: "fallo", motivo: "estado" };
  }
  await cx.repo.registrar({
    ...base,
    actor,
    accion: "enviar",
    detalle: {
      dominio: inv.dominio,
      socio: comunidad.codigo,
      vale_id: firmado.valeId,
      caduca,
      envio: enviada.envios,
      ...(inv.vale_id && inv.vale_id !== firmado.valeId ? { vale_anterior: inv.vale_id } : {}),
    },
  });
  return { resultado: "enviada", valeId: firmado.valeId, caduca };
}

// ── Invitar ──────────────────────────────────────────────────────────────────

export interface EntradaDeInvitacion {
  comunidadId: string;
  email: unknown;
  dominio: unknown;
  empresa: unknown;
  idioma: unknown;
  /** D9 a sabiendas: la empresa usa otro dominio de correo (solo invitaciones sueltas). */
  permitirOtroDominio?: boolean;
  solicitudId?: string | null;
  /** Para el registro: de dónde viene. */
  origen: "consola" | "lote" | "solicitud" | "auto";
}

/** Crea la invitación (sin mandar nada todavía). */
export async function crearInvitacion(
  cx: Contexto,
  actor: string | null,
  e: EntradaDeInvitacion,
): Promise<{ ok: true; invitacion: Invitacion; comunidad: Comunidad } | { ok: false; fallo: Fallo }> {
  const datos = comprobarDatos(
    { email: e.email, dominio: e.dominio, empresa: e.empresa },
    { permitirOtroDominio: Boolean(e.permitirOtroDominio), empresaPorDefecto: e.origen === "lote" },
  );
  if (!datos.ok) return { ok: false, fallo: datos.fallo };
  const comunidad = await cx.repo.comunidad(e.comunidadId);
  if (!comunidad) return { ok: false, fallo: "comunidad" };
  // Una comunidad en pausa no recibe invitaciones nuevas; lo que ya pidió por
  // su enlace antes de la pausa sí se puede aprobar.
  if (!comunidad.activa && !e.solicitudId) return { ok: false, fallo: "comunidad_pausada" };

  // Una vez por EMPRESA: la familia del dominio (eu.acme.com es acme.com).
  const ocupado = await cx.repo.ocupacionDelDominio(datos.dominio);
  if (ocupado.invitacionViva) return { ok: false, fallo: "dominio_usado" };
  // Una invitación directa a una empresa con una solicitud esperando: que se
  // apruebe la solicitud (aprobar una de varias de la misma empresa sí se puede).
  if (!e.solicitudId && ocupado.solicitudes.some((s) => s.estado === "pendiente")) return { ok: false, fallo: "solicitud_pendiente" };

  let invitacion: Invitacion;
  try {
    invitacion = await cx.repo.crearInvitacion({
      comunidad_id: comunidad.id,
      solicitud_id: e.solicitudId ?? null,
      empresa: datos.empresa,
      dominio: datos.dominio,
      email: datos.email,
      idioma: idiomaDeCorreo(e.idioma),
      creada_por: actor,
    });
  } catch (err) {
    if (err instanceof Conflicto) return { ok: false, fallo: "dominio_usado" };
    throw err;
  }
  await cx.repo.registrar({
    actor,
    accion: "invitar",
    comunidad_id: comunidad.id,
    invitacion_id: invitacion.id,
    solicitud_id: invitacion.solicitud_id,
    detalle: { dominio: datos.dominio, socio: comunidad.codigo, origen: e.origen },
  });
  return { ok: true, invitacion, comunidad };
}

/** Una invitación desde la consola: crearla y mandarla (o programarla). */
export async function invitar(
  cx: Contexto,
  emisorId: string,
  e: Omit<EntradaDeInvitacion, "origen" | "solicitudId">,
): Promise<{ ok: true; invitacion: Invitacion; envio: ResultadoDeEnvio } | { ok: false; fallo: Fallo }> {
  const r = await crearInvitacion(cx, emisorId, { ...e, origen: "consola" });
  if (!r.ok) return r;
  const envio = await emitirYEnviar(cx, r.invitacion, r.comunidad, emisorId, emisorId);
  return { ok: true, invitacion: r.invitacion, envio };
}

export interface ResultadoDelLote {
  enviadas: number;
  programadas: number;
  fallidas: number;
  /** Las líneas que no se crearon, con su motivo (y las que se crearon pero cuyo correo no salió). */
  errores: { linea: number; fallo: Fallo | ErrorDeLote["fallo"] | "envio" }[];
}

/**
 * EL LOTE: «email, dominio, empresa» por línea, una comunidad y un idioma para
 * todas. Cada línea es una invitación como las sueltas (sin poder saltarse
 * D9). Los correos salen de uno en uno, con una pausa entre dos para no pasar
 * del ritmo de Resend.
 */
export async function invitarEnLote(
  cx: Contexto,
  emisorId: string,
  e: { comunidadId: string; idioma: unknown; texto: unknown },
): Promise<{ ok: true; resultado: ResultadoDelLote } | { ok: false; fallo: Fallo }> {
  const lote = leerLote(typeof e.texto === "string" ? e.texto : "");
  if (lote.demasiadas) return { ok: false, fallo: "demasiadas" };
  const comunidad = await cx.repo.comunidad(e.comunidadId);
  if (!comunidad) return { ok: false, fallo: "comunidad" };
  if (!comunidad.activa) return { ok: false, fallo: "comunidad_pausada" };

  const resultado: ResultadoDelLote = { enviadas: 0, programadas: 0, fallidas: 0, errores: [...lote.errores] };
  let mandadoAntes = false;
  for (const fila of lote.filas) {
    const r = await crearInvitacion(cx, emisorId, {
      comunidadId: comunidad.id,
      email: fila.email,
      dominio: fila.dominio,
      empresa: fila.empresa,
      idioma: e.idioma,
      origen: "lote",
    });
    if (!r.ok) {
      resultado.errores.push({ linea: fila.linea, fallo: r.fallo });
      continue;
    }
    if (mandadoAntes && decidirEnvio(fila.dominio, fila.email, cx.ahora(), cx.entorno) === "enviar") await cx.esperar(CONSOLA.pausaEntreEnviosMs);
    const envio = await emitirYEnviar(cx, r.invitacion, r.comunidad, emisorId, emisorId);
    if (envio.resultado === "enviada") {
      resultado.enviadas++;
      mandadoAntes = true;
    } else if (envio.resultado === "programada") {
      resultado.programadas++;
    } else {
      resultado.fallidas++;
      mandadoAntes = true;
      resultado.errores.push({ linea: fila.linea, fallo: "envio" });
    }
  }
  resultado.errores.sort((a, b) => a.linea - b.linea);
  return { ok: true, resultado };
}

// ── Reenviar y revocar ───────────────────────────────────────────────────────

/**
 * Un vale NUEVO por correo. Desde que se reserva el envío, solo vale el nuevo.
 * Un envío atascado (`enviando` de hace más de un cuarto de hora) también se
 * puede reenviar.
 */
export async function reenviar(
  cx: Contexto,
  emisorId: string,
  id: string,
): Promise<{ ok: true; envio: ResultadoDeEnvio } | { ok: false; fallo: Fallo }> {
  const inv = await cx.repo.invitacion(id);
  if (!inv) return { ok: false, fallo: "no_existe" };
  const ahora = cx.ahora();
  if (!puedeReenviar(estadoVisible(inv, ahora), envioAtascado(inv, ahora))) return { ok: false, fallo: "estado" };
  const comunidad = await cx.repo.comunidad(inv.comunidad_id);
  if (!comunidad) return { ok: false, fallo: "comunidad" };
  await cx.repo.registrar({
    actor: emisorId,
    accion: "reenviar",
    comunidad_id: inv.comunidad_id,
    invitacion_id: inv.id,
    detalle: { dominio: inv.dominio, vale_anterior: inv.vale_id },
  });
  return { ok: true, envio: await emitirYEnviar(cx, inv, comunidad, emisorId, emisorId) };
}

/**
 * Revocar: la invitación, revocada (su vale vigente ya no activa nada, y los
 * anteriores ya no lo hacían) y el dominio libre. Con la versión leída: si un
 * envío la cambió entre medias, se vuelve a leer y se revoca igual.
 */
export async function revocar(cx: Contexto, emisorId: string, id: string): Promise<{ ok: true } | { ok: false; fallo: Fallo }> {
  for (let intento = 0; intento < 3; intento++) {
    const inv = await cx.repo.invitacion(id);
    if (!inv) return { ok: false, fallo: "no_existe" };
    if (!puedeRevocar(estadoVisible(inv, cx.ahora()))) return { ok: false, fallo: "estado" };
    const hecha = await cx.repo.cambiarInvitacion(
      id,
      { estado: "revocada", revocada_en: iso(cx.ahora()) },
      { estados: ["pendiente", "programada", "enviando", "enviada"], version: inv.version },
    );
    if (!hecha) continue;
    await cx.repo.registrar({
      actor: emisorId,
      accion: "revocar",
      comunidad_id: inv.comunidad_id,
      invitacion_id: inv.id,
      detalle: { dominio: inv.dominio, vale_id: inv.vale_id },
    });
    return { ok: true };
  }
  return { ok: false, fallo: "estado" };
}

// ── Las solicitudes ──────────────────────────────────────────────────────────

/** Aprobar: la invitación y su correo (o su programación), y la solicitud resuelta. */
export async function aprobar(
  cx: Contexto,
  emisorId: string,
  id: string,
): Promise<{ ok: true; envio: ResultadoDeEnvio } | { ok: false; fallo: Fallo }> {
  const sol = await cx.repo.solicitud(id);
  if (!sol) return { ok: false, fallo: "no_existe" };
  if (sol.estado !== "pendiente") return { ok: false, fallo: "estado" };
  const r = await crearInvitacion(cx, emisorId, {
    comunidadId: sol.comunidad_id,
    email: sol.email,
    dominio: sol.dominio,
    empresa: sol.empresa,
    idioma: sol.idioma,
    solicitudId: sol.id,
    origen: "solicitud",
  });
  if (!r.ok) return r;
  await cx.repo.cambiarSolicitud(sol.id, { estado: "aprobada", resuelta_por: emisorId, resuelta_en: iso(cx.ahora()) }, "pendiente");
  await cx.repo.registrar({
    actor: emisorId,
    accion: "aprobar",
    comunidad_id: sol.comunidad_id,
    solicitud_id: sol.id,
    invitacion_id: r.invitacion.id,
    detalle: { dominio: sol.dominio, socio: r.comunidad.codigo },
  });
  return { ok: true, envio: await emitirYEnviar(cx, r.invitacion, r.comunidad, emisorId, emisorId) };
}

/**
 * Rechazar, con un motivo opcional que solo ve el emisor. NO SE MANDA NINGÚN
 * CORREO: el OK del CEO del 12-12-2026 cubre un solo correo nuevo, el del año
 * gratis. Un aviso de rechazo necesitaría su propio OK.
 */
export async function rechazar(
  cx: Contexto,
  emisorId: string,
  id: string,
  e: { motivo?: unknown },
): Promise<{ ok: true } | { ok: false; fallo: Fallo }> {
  const sol = await cx.repo.solicitud(id);
  if (!sol) return { ok: false, fallo: "no_existe" };
  const motivo = limpiarTexto(e.motivo, CONSOLA.maxMotivo) || null;
  const hecha = await cx.repo.cambiarSolicitud(
    id,
    { estado: "rechazada", motivo_rechazo: motivo, resuelta_por: emisorId, resuelta_en: iso(cx.ahora()) },
    "pendiente",
  );
  if (!hecha) return { ok: false, fallo: "estado" };
  await cx.repo.registrar({
    actor: emisorId,
    accion: "rechazar",
    comunidad_id: sol.comunidad_id,
    solicitud_id: sol.id,
    // El motivo NO va al registro: lo escribe una persona y puede llevar un correo.
    detalle: { dominio: sol.dominio, con_motivo: motivo !== null },
  });
  return { ok: true };
}

// ── Las programadas (D8) ─────────────────────────────────────────────────────

/**
 * «ENVIAR AHORA»: desde el 1-1-2027, las programadas salen de
 * `CONSOLA.maxPorPulsacion` en `CONSOLA.maxPorPulsacion`, a ritmo de Resend.
 * Antes de esa fecha, no (D8). No hay cron: lo pulsa el emisor. Cada una se
 * RESERVA antes de mandarla (`emitirYEnviar`): si se pulsa otra vez mientras
 * tanto (o tras un corte), la segunda pulsación se salta las que ya tiene la
 * primera y ninguna empresa recibe dos correos.
 */
export async function enviarProgramadas(
  cx: Contexto,
  emisorId: string,
): Promise<{ ok: true; enviadas: number; fallidas: number; restantes: number } | { ok: false; fallo: Fallo }> {
  if (antesDeLaApertura(cx.ahora())) return { ok: false, fallo: "antes_de_la_apertura" };
  const lista = await cx.repo.programadas(CONSOLA.maxPorPulsacion);
  const comunidades = new Map((await cx.repo.comunidades()).map((c) => [c.id, c]));
  let enviadas = 0;
  let fallidas = 0;
  let mandadoAntes = false;
  for (const inv of lista) {
    const comunidad = comunidades.get(inv.comunidad_id);
    if (!comunidad) {
      fallidas++;
      continue;
    }
    if (mandadoAntes) await cx.esperar(CONSOLA.pausaEntreEnviosMs);
    const envio = await emitirYEnviar(cx, inv, comunidad, emisorId, emisorId);
    if (envio.resultado === "enviada") {
      enviadas++;
      mandadoAntes = true;
    } else if (envio.resultado === "fallo" && envio.motivo !== "estado") {
      fallidas++;
      mandadoAntes = true;
    }
    // `estado`: otra pulsación la reservó antes (o la revocaron): ni se manda ni cuenta como fallo.
  }
  const restantes = await cx.repo.contarProgramadas();
  await cx.repo.registrar({ actor: emisorId, accion: "enviar_programadas", detalle: { enviadas, fallidas, restantes } });
  return { ok: true, enviadas, fallidas, restantes };
}

// ── El formulario público ────────────────────────────────────────────────────

export interface EntradaDeSolicitud {
  token: unknown;
  empresa: unknown;
  web: unknown;
  email: unknown;
  nota: unknown;
  idioma: unknown;
  /** El campo trampa llegó relleno (un robot, o un autorrelleno del navegador). */
  trampa?: boolean;
}

/**
 * UNA SOLICITUD DESDE EL ENLACE DE UNA COMUNIDAD. Lo que no existe (token sin
 * forma, comunidad retirada, en pausa o «solo invitación») es `no_existe`: la
 * ruta responde 404, igual que a un token inventado.
 *
 * `limitar(correo, dominio)`: los límites por correo y por dominio de la ruta,
 * que se gastan SOLO con un enlace de verdad y datos válidos (sin enlace nadie
 * puede agotar el cupo de una empresa).
 *
 * NADIE RESERVA UNA EMPRESA SIN SU BUZÓN. El correo no se verifica aquí (el
 * vale va atado a esa dirección: solo quien la controla activa algo), así que
 * una solicitud no le quita el sitio a otra: la misma empresa puede tener
 * varias, de direcciones distintas, y el emisor las ve juntas en la cola. Solo
 * se ignora (misma respuesta, nada guardado) la misma dirección para el mismo
 * dominio.
 *
 * En modo `auto` se aprueba sola si `decidirSolicitud` lo dice (dominio exacto
 * de la lista, sin trampa, primera de su empresa) y su creador sigue siendo
 * emisor; la invitación sale (o se programa, D8).
 */
export async function solicitar(
  cx: Contexto,
  e: EntradaDeSolicitud,
  opciones: { limitar?: (email: string, dominio: string) => boolean } = {},
): Promise<{ resultado: "recibida" } | { resultado: "no_existe" } | { resultado: "limite" } | { resultado: "invalida"; fallo: FalloDeDatos }> {
  if (!esFormaDeToken(e.token)) return { resultado: "no_existe" };
  const comunidad = await cx.repo.comunidadPorHuella(huellaDeToken(e.token));
  if (!comunidad || !admiteSolicitudes(comunidad)) return { resultado: "no_existe" };

  const datos = comprobarDatos({ email: e.email, dominio: e.web, empresa: e.empresa });
  if (!datos.ok) return { resultado: "invalida", fallo: datos.fallo };
  if (opciones.limitar && !opciones.limitar(datos.email, datos.dominio)) return { resultado: "limite" };
  const web = limpiarTexto(e.web, 255);
  const nota = limpiarTexto(e.nota, CONSOLA.maxNota) || null;
  const idioma = idiomaDeCorreo(e.idioma);
  const trampa = e.trampa === true;

  const ocupado = await cx.repo.ocupacionDelDominio(datos.dominio);
  if (ocupado.solicitudes.some((s) => s.dominio === datos.dominio && s.email === datos.email)) {
    await cx.repo.registrar({ actor: null, accion: "solicitud_repetida", comunidad_id: comunidad.id, detalle: { dominio: datos.dominio } });
    return { resultado: "recibida" };
  }
  let sol;
  try {
    sol = await cx.repo.crearSolicitud({
      comunidad_id: comunidad.id,
      empresa: datos.empresa,
      web,
      dominio: datos.dominio,
      email: datos.email,
      nota,
      idioma,
      trampa,
    });
  } catch (err) {
    if (err instanceof Conflicto) return { resultado: "recibida" };
    throw err;
  }
  const otras = ocupado.solicitudes.filter((s) => s.estado !== "rechazada").length;
  await cx.repo.registrar({
    actor: null,
    accion: "solicitud",
    comunidad_id: comunidad.id,
    solicitud_id: sol.id,
    detalle: {
      dominio: datos.dominio,
      socio: comunidad.codigo,
      ...(trampa ? { trampa: true } : {}),
      ...(ocupado.invitacionViva ? { ya_invitada: true } : {}),
      ...(otras > 0 ? { otras_de_la_empresa: otras } : {}),
    },
  });

  const primeraDeSuEmpresa = !ocupado.invitacionViva && otras === 0;
  if (decidirSolicitud(comunidad, datos.dominio, { trampa, primeraDeSuEmpresa }) !== "aprobar") return { resultado: "recibida" };
  if (!(await cx.emisorVigente(comunidad.creada_por))) {
    await cx.repo.registrar({ actor: null, accion: "auto_sin_emisor", comunidad_id: comunidad.id, solicitud_id: sol.id, detalle: { dominio: datos.dominio } });
    return { resultado: "recibida" };
  }
  const r = await crearInvitacion(cx, null, {
    comunidadId: comunidad.id,
    email: datos.email,
    dominio: datos.dominio,
    empresa: datos.empresa,
    idioma,
    solicitudId: sol.id,
    origen: "auto",
  });
  if (!r.ok) return { resultado: "recibida" };
  await cx.repo.cambiarSolicitud(sol.id, { estado: "aprobada", resuelta_por: null, resuelta_en: iso(cx.ahora()) }, "pendiente");
  await cx.repo.registrar({
    actor: null,
    accion: "aprobar_auto",
    comunidad_id: comunidad.id,
    solicitud_id: sol.id,
    invitacion_id: r.invitacion.id,
    detalle: { dominio: datos.dominio, socio: comunidad.codigo },
  });
  await emitirYEnviar(cx, r.invitacion, comunidad, comunidad.creada_por, null);
  return { resultado: "recibida" };
}

// ── Las activaciones (Stripe, solo lectura) ──────────────────────────────────

/**
 * Marca `activada` cada invitación enviada cuya empresa abrió una suscripción
 * del programa: por su vale vigente o, si fue con uno anterior (un reenvío
 * tardío) o con un enlace hecho a mano, por su dominio (una vez por empresa).
 * Devuelve la lista con los cambios ya aplicados.
 */
export async function anotarActivaciones(cx: Contexto, invitaciones: Invitacion[], activaciones: Map<string, Activacion>): Promise<Invitacion[]> {
  const candidatas = invitaciones.filter((i) => i.estado === "enviada");
  if (candidatas.length === 0 || activaciones.size === 0) return invitaciones;
  const porDominio = new Map<string, { valeId: string; activacion: Activacion }>();
  for (const [valeId, activacion] of activaciones) {
    if (activacion.dominio && !porDominio.has(activacion.dominio)) porDominio.set(activacion.dominio, { valeId, activacion });
  }
  const porId = new Map(invitaciones.map((i) => [i.id, i]));
  for (const inv of candidatas) {
    const vigente = inv.vale_id ? activaciones.get(inv.vale_id) : undefined;
    const hallada = vigente ? { valeId: inv.vale_id!, activacion: vigente } : porDominio.get(inv.dominio);
    if (!hallada) continue;
    const hecha = await cx.repo.cambiarInvitacion(inv.id, { estado: "activada", activada_en: iso(hallada.activacion.creada * 1000) }, { estados: ["enviada"] });
    if (!hecha) continue;
    porId.set(inv.id, hecha);
    await cx.repo.registrar({
      actor: null,
      accion: "activada",
      comunidad_id: inv.comunidad_id,
      invitacion_id: inv.id,
      detalle: { dominio: inv.dominio, vale_id: hallada.valeId },
    });
  }
  return invitaciones.map((i) => porId.get(i.id) ?? i);
}
