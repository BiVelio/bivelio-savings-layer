import { esCorreoValido, normalizarCorreo, secretoDeStartups } from "@/lib/billing/startups";

import type { Contexto } from "./acciones";
import {
  CONSOLA,
  codigoPedido,
  esModo,
  huellaDeToken,
  limpiarTexto,
  listaDeDominios,
  siguienteVersion,
  tokenDeSolicitud,
  type ModoDeComunidad,
} from "./consola";
import { Conflicto, type Comunidad } from "./datos";

/**
 * LAS COMUNIDADES (los socios del programa: aceleradoras, fondos,
 * incubadoras…). Crear, editar, pausar y reanudar, y su enlace privado de
 * solicitud: crearlo, rotarlo (el anterior deja de valer) o retirarlo.
 *
 * El nombre es PRIVADO: lo escribe el emisor y vive solo en la base. Lo que
 * viaja (en el vale, en Stripe, en el registro) es el código opaco, que el
 * emisor escribe SIEMPRE (el de su registro privado de socios: la consola no
 * reparte códigos por orden) y que se puede corregir mientras la comunidad no
 * tenga invitaciones; con una, ese código ya viajó en un vale y se queda.
 */

export type FalloDeComunidad = "nombre" | "codigo" | "codigo_fijo" | "contacto" | "modo" | "dominios" | "no_existe" | "sin_secreto";

export interface EntradaDeComunidad {
  nombre: unknown;
  codigo?: unknown;
  contacto?: unknown;
  modo: unknown;
  dominios?: unknown;
  notas?: unknown;
}

type Comprobada = {
  nombre: string;
  contacto_email: string | null;
  modo: ModoDeComunidad;
  dominios: string[];
  notas: string | null;
};

function comprobar(e: EntradaDeComunidad): { ok: true; datos: Comprobada } | { ok: false; fallo: FalloDeComunidad; invalidos?: string[] } {
  const nombre = limpiarTexto(e.nombre, CONSOLA.maxNombre);
  if (!nombre) return { ok: false, fallo: "nombre" };
  const contacto = normalizarCorreo(typeof e.contacto === "string" ? e.contacto : "");
  if (contacto && (!esCorreoValido(contacto) || contacto.length > 254)) return { ok: false, fallo: "contacto" };
  if (!esModo(e.modo)) return { ok: false, fallo: "modo" };
  const lista = listaDeDominios(typeof e.dominios === "string" || Array.isArray(e.dominios) ? (e.dominios as string | string[]) : "");
  if (lista.invalidos.length > 0) return { ok: false, fallo: "dominios", invalidos: lista.invalidos.slice(0, 5) };
  if (lista.dominios.length > CONSOLA.maxDominiosPorComunidad) return { ok: false, fallo: "dominios", invalidos: [] };
  const notas = typeof e.notas === "string" ? e.notas.trim().slice(0, CONSOLA.maxNotas) || null : null;
  return { ok: true, datos: { nombre, contacto_email: contacto || null, modo: e.modo, dominios: lista.dominios, notas } };
}

/** La huella de la versión siguiente del enlace, o `null` sin secreto. */
function enlaceNuevo(cx: Contexto, c: Pick<Comunidad, "id" | "enlace_version">): { enlace_version: number; enlace_huella: string } | null {
  const secreto = secretoDeStartups(cx.entorno);
  if (!secreto) return null;
  const version = siguienteVersion(c.enlace_version);
  return { enlace_version: version, enlace_huella: huellaDeToken(tokenDeSolicitud(secreto, c.id, version)) };
}

export async function crearComunidad(
  cx: Contexto,
  emisorId: string,
  e: EntradaDeComunidad,
): Promise<{ ok: true; comunidad: Comunidad } | { ok: false; fallo: FalloDeComunidad; invalidos?: string[] }> {
  const r = comprobar(e);
  if (!r.ok) return r;
  const codigo = codigoPedido(e.codigo);
  if (!codigo) return { ok: false, fallo: "codigo" };
  if ((await cx.repo.comunidades()).some((c) => c.codigo === codigo)) return { ok: false, fallo: "codigo" };
  let comunidad: Comunidad;
  try {
    comunidad = await cx.repo.crearComunidad({ codigo, ...r.datos, creada_por: emisorId });
  } catch (err) {
    if (err instanceof Conflicto) return { ok: false, fallo: "codigo" };
    throw err;
  }
  // El enlace de solicitud, salvo «solo invitación». Sin secreto la comunidad
  // se crea igual, sin enlace, y la consola lo dice.
  if (comunidad.modo !== "solo_invitacion") {
    const enlace = enlaceNuevo(cx, comunidad);
    if (enlace) comunidad = (await cx.repo.cambiarComunidad(comunidad.id, enlace)) ?? comunidad;
  }
  await cx.repo.registrar({
    actor: emisorId,
    accion: "comunidad_crear",
    comunidad_id: comunidad.id,
    detalle: { socio: codigo, modo: comunidad.modo, dominios: comunidad.dominios.length },
  });
  return { ok: true, comunidad };
}

export async function editarComunidad(
  cx: Contexto,
  emisorId: string,
  id: string,
  e: EntradaDeComunidad,
): Promise<{ ok: true; comunidad: Comunidad } | { ok: false; fallo: FalloDeComunidad; invalidos?: string[] }> {
  const actual = await cx.repo.comunidad(id);
  if (!actual) return { ok: false, fallo: "no_existe" };
  const r = comprobar(e);
  if (!r.ok) return r;
  // El código: el mismo, o uno nuevo (libre y con forma) si aún no hay invitaciones.
  let codigo: string | undefined;
  if (e.codigo !== undefined && e.codigo !== null && String(e.codigo).trim().toLowerCase() !== actual.codigo) {
    const pedido = codigoPedido(e.codigo);
    if (!pedido) return { ok: false, fallo: "codigo" };
    if ((await cx.repo.invitacionesDeLaComunidad(id)) > 0) return { ok: false, fallo: "codigo_fijo" };
    if ((await cx.repo.comunidades()).some((c) => c.codigo === pedido)) return { ok: false, fallo: "codigo" };
    codigo = pedido;
  }
  // Pasar a «solo invitación» retira el enlace; salir de ahí sin enlace crea uno.
  const enlace =
    r.datos.modo === "solo_invitacion"
      ? { enlace_huella: null }
      : actual.enlace_huella === null
        ? (enlaceNuevo(cx, actual) ?? {})
        : {};
  let comunidad: Comunidad | null;
  try {
    comunidad = await cx.repo.cambiarComunidad(id, { ...r.datos, ...enlace, ...(codigo ? { codigo } : {}) });
  } catch (err) {
    if (err instanceof Conflicto) return { ok: false, fallo: "codigo" };
    throw err;
  }
  if (!comunidad) return { ok: false, fallo: "no_existe" };
  await cx.repo.registrar({
    actor: emisorId,
    accion: "comunidad_editar",
    comunidad_id: id,
    detalle: { socio: comunidad.codigo, ...(codigo ? { socio_anterior: actual.codigo } : {}), modo: comunidad.modo, dominios: comunidad.dominios.length },
  });
  return { ok: true, comunidad };
}

/** Pausar: ni solicitudes por su enlace ni invitaciones nuevas. Reanudar: lo contrario. */
export async function pausarComunidad(
  cx: Contexto,
  emisorId: string,
  id: string,
  activa: boolean,
): Promise<{ ok: true; comunidad: Comunidad } | { ok: false; fallo: FalloDeComunidad }> {
  const comunidad = await cx.repo.cambiarComunidad(id, { activa });
  if (!comunidad) return { ok: false, fallo: "no_existe" };
  await cx.repo.registrar({
    actor: emisorId,
    accion: activa ? "comunidad_reanudar" : "comunidad_pausar",
    comunidad_id: id,
    detalle: { socio: comunidad.codigo },
  });
  return { ok: true, comunidad };
}

/** Un enlace nuevo (el anterior deja de valer en el acto) o, con `retirar`, ninguno. */
export async function cambiarEnlace(
  cx: Contexto,
  emisorId: string,
  id: string,
  retirar: boolean,
): Promise<{ ok: true; comunidad: Comunidad } | { ok: false; fallo: FalloDeComunidad | "modo" }> {
  const actual = await cx.repo.comunidad(id);
  if (!actual) return { ok: false, fallo: "no_existe" };
  if (!retirar && actual.modo === "solo_invitacion") return { ok: false, fallo: "modo" };
  const cambios = retirar ? { enlace_huella: null } : enlaceNuevo(cx, actual);
  if (!cambios) return { ok: false, fallo: "sin_secreto" };
  const comunidad = await cx.repo.cambiarComunidad(id, cambios);
  if (!comunidad) return { ok: false, fallo: "no_existe" };
  await cx.repo.registrar({
    actor: emisorId,
    accion: retirar ? "enlace_retirar" : "enlace_nuevo",
    comunidad_id: id,
    detalle: { socio: comunidad.codigo, version: comunidad.enlace_version },
  });
  return { ok: true, comunidad };
}
