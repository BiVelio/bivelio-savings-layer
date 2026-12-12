import type { AdminClient } from "@/lib/supabase/admin";

import { padresDelDominio } from "./consola";

/**
 * LA BASE DE LA CONSOLA DE STARTUPS (0038), detrás de una interfaz pequeña.
 *
 * Las acciones (acciones.ts) solo hablan con `Repo`: en producción es
 * `repoDeSupabase` (el cliente de servicio, esquema `bvsala`, que solo se crea
 * DESPUÉS de comprobar que quien pide es el emisor o, en el formulario público,
 * que la comunidad del enlace existe); en las pruebas, `repoEnMemoria`.
 *
 * NADA DE ESTO SE LEE CON LA CONSOLA APAGADA: las páginas y las rutas dan 404
 * antes de llegar aquí, así que fusionar sin haber aplicado 0038 no rompe nada.
 *
 * Los correos se guardan donde hacen falta para mandar (solicitudes e
 * invitaciones) y nunca en el registro: `registrar` rechaza un detalle con «@»
 * (y la base también, con un CHECK).
 *
 * CUATRO TABLAS, las que aprobó el CEO el 12-12-2026: comunidades,
 * solicitudes, invitaciones y eventos. Los vales NO tienen tabla: la
 * invitación guarda su vale VIGENTE (`vale_id`) y solo ese activa algo
 * (`estadoDelVale`, que el checkout mira para los vales de la consola).
 *
 * CARRERAS: cada cambio de una invitación lleva `version` y se hace «si la
 * versión sigue siendo la que leí» (`cambiarInvitacion(…, { version })`). Dos
 * pulsaciones a la vez (dos pestañas, «Enviar ahora» dos veces) no pueden
 * reservar el mismo envío: la segunda no encuentra la fila y no manda nada.
 */

export interface Comunidad {
  id: string;
  codigo: string;
  nombre: string;
  contacto_email: string | null;
  modo: "manual" | "auto" | "solo_invitacion";
  dominios: string[];
  notas: string | null;
  activa: boolean;
  enlace_version: number | null;
  enlace_huella: string | null;
  creada_por: string;
  creada_en: string;
  actualizada_en: string;
}

export interface Solicitud {
  id: string;
  comunidad_id: string;
  empresa: string;
  web: string;
  dominio: string;
  email: string;
  nota: string | null;
  idioma: string;
  estado: "pendiente" | "aprobada" | "rechazada";
  motivo_rechazo: string | null;
  /** Llegó con el campo trampa relleno: quizá un robot, quizá un autorrelleno. Nunca se aprueba sola. */
  trampa: boolean;
  resuelta_por: string | null;
  resuelta_en: string | null;
  creada_en: string;
}

export interface Invitacion {
  id: string;
  comunidad_id: string;
  solicitud_id: string | null;
  empresa: string;
  dominio: string;
  email: string;
  idioma: string;
  estado: "pendiente" | "programada" | "enviando" | "enviada" | "activada" | "caducada" | "revocada";
  /** El vale VIGENTE (su id): el único de esta invitación que activa algo. */
  vale_id: string | null;
  /** Cuándo se emitió el vale vigente (= cuándo se reservó su envío). */
  vale_emitido_en: string | null;
  caduca_en: string | null;
  enviada_en: string | null;
  envios: number;
  ultimo_error: string | null;
  activada_en: string | null;
  revocada_en: string | null;
  creada_por: string | null;
  creada_en: string;
  /** Sube con cada cambio: la condición de las escrituras que compiten. */
  version: number;
}

export interface Evento {
  id: number;
  creado_en: string;
  actor: string | null;
  accion: string;
  comunidad_id: string | null;
  solicitud_id: string | null;
  invitacion_id: string | null;
  detalle: Record<string, string | number | boolean | null>;
}

export type NuevaComunidad = Pick<Comunidad, "codigo" | "nombre" | "contacto_email" | "modo" | "dominios" | "notas" | "creada_por"> &
  Partial<Pick<Comunidad, "enlace_version" | "enlace_huella" | "activa">>;
export type CambiosDeComunidad = Partial<
  Pick<Comunidad, "codigo" | "nombre" | "contacto_email" | "modo" | "dominios" | "notas" | "activa" | "enlace_version" | "enlace_huella">
>;
export type NuevaSolicitud = Pick<Solicitud, "comunidad_id" | "empresa" | "web" | "dominio" | "email" | "nota" | "idioma" | "trampa">;
export type CambiosDeSolicitud = Partial<Pick<Solicitud, "estado" | "motivo_rechazo" | "resuelta_por" | "resuelta_en">>;
export type NuevaInvitacion = Pick<Invitacion, "comunidad_id" | "solicitud_id" | "empresa" | "dominio" | "email" | "idioma" | "creada_por">;
export type CambiosDeInvitacion = Partial<
  Pick<
    Invitacion,
    "estado" | "vale_id" | "vale_emitido_en" | "caduca_en" | "enviada_en" | "envios" | "ultimo_error" | "activada_en" | "revocada_en"
  >
>;
/** La condición de un cambio de invitación: su estado sigue en `estados` y su versión es `version`. */
export interface CondicionDeInvitacion {
  estados?: readonly Invitacion["estado"][];
  version?: number;
}
/** Lo que ya hay de una empresa (la familia de su dominio, `padresDelDominio`/`mismaEmpresa`). */
export interface OcupacionDelDominio {
  invitacionViva: boolean;
  solicitudes: Pick<Solicitud, "id" | "estado" | "dominio" | "email">[];
}
export type NuevoEvento = Omit<Evento, "id" | "creado_en" | "comunidad_id" | "solicitud_id" | "invitacion_id"> &
  Partial<Pick<Evento, "comunidad_id" | "solicitud_id" | "invitacion_id">>;

/** Un índice único saltó (otro dominio, otro código): lo decide quien llama. */
export class Conflicto extends Error {
  constructor(public readonly que: string) {
    super(`conflicto: ${que}`);
  }
}

/** La base no contestó o rechazó algo: la ruta responde 503 sin detalles. */
export class FalloDeBase extends Error {
  constructor(
    public readonly op: string,
    public readonly codigo: string | null,
  ) {
    super(`base: ${op}${codigo ? ` (${codigo})` : ""}`);
  }
}

export interface Repo {
  comunidades(): Promise<Comunidad[]>;
  comunidad(id: string): Promise<Comunidad | null>;
  comunidadPorHuella(huella: string): Promise<Comunidad | null>;
  crearComunidad(fila: NuevaComunidad): Promise<Comunidad>;
  cambiarComunidad(id: string, cambios: CambiosDeComunidad): Promise<Comunidad | null>;
  /** Cuántas invitaciones tiene (con una, su código ya viajó en un vale y no se cambia). */
  invitacionesDeLaComunidad(id: string): Promise<number>;

  solicitudes(limite: number): Promise<Solicitud[]>;
  contarSolicitudes(): Promise<number>;
  solicitud(id: string): Promise<Solicitud | null>;
  crearSolicitud(fila: NuevaSolicitud): Promise<Solicitud>;
  /** Solo si sigue en `siEstado` (si se da): dos pulsaciones no resuelven dos veces. */
  cambiarSolicitud(id: string, cambios: CambiosDeSolicitud, siEstado?: Solicitud["estado"]): Promise<Solicitud | null>;

  /**
   * ¿Está ya la empresa en el programa? Mira la FAMILIA del dominio (él, sus
   * padres y sus subdominios): una invitación viva (no revocada) y las
   * solicitudes que haya.
   */
  ocupacionDelDominio(dominio: string): Promise<OcupacionDelDominio>;

  invitaciones(limite: number): Promise<Invitacion[]>;
  contarInvitaciones(): Promise<number>;
  /** Todas, por páginas (la exportación): sin el tope de filas de la API. */
  todasLasInvitaciones(): Promise<Invitacion[]>;
  invitacion(id: string): Promise<Invitacion | null>;
  programadas(limite: number): Promise<Invitacion[]>;
  contarProgramadas(): Promise<number>;
  crearInvitacion(fila: NuevaInvitacion): Promise<Invitacion>;
  /**
   * Cambia la invitación SOLO si cumple la condición (estado y versión), y le
   * sube la versión. `null` = no la cumplía (otro la cambió antes): quien llama
   * no sigue como si nada.
   */
  cambiarInvitacion(id: string, cambios: CambiosDeInvitacion, condicion?: CondicionDeInvitacion): Promise<Invitacion | null>;
  /** El estado de la invitación cuyo vale VIGENTE es este, o `null` si no es el vigente de ninguna. */
  estadoDelVale(valeId: string): Promise<Invitacion["estado"] | null>;

  /** Apunta una acción. No lanza: si el registro falla, se dice en el log (sin correos) y la acción sigue. */
  registrar(evento: NuevoEvento): Promise<void>;
  eventos(limite: number): Promise<Evento[]>;
}

/** ¿Lleva este detalle algo con forma de correo? El registro no lo admite. */
export function detalleSinCorreos(detalle: Record<string, unknown>): boolean {
  return !JSON.stringify(detalle).includes("@");
}

const COLUMNAS_COMUNIDAD =
  "id, codigo, nombre, contacto_email, modo, dominios, notas, activa, enlace_version, enlace_huella, creada_por, creada_en, actualizada_en";
const COLUMNAS_SOLICITUD =
  "id, comunidad_id, empresa, web, dominio, email, nota, idioma, estado, motivo_rechazo, trampa, resuelta_por, resuelta_en, creada_en";
const COLUMNAS_INVITACION =
  "id, comunidad_id, solicitud_id, empresa, dominio, email, idioma, estado, vale_id, vale_emitido_en, caduca_en, enviada_en, envios, ultimo_error, activada_en, revocada_en, creada_por, creada_en, version";
/** Lo que la API de datos devuelve como mucho por consulta (el ajuste por defecto de Supabase). */
const PAGINA = 1000;

type Respuesta<T> = { data: T | null; error: { code?: string; message?: string } | null; count?: number | null };

function comprobar<T>(op: string, r: Respuesta<T>): T | null {
  if (r.error) {
    if (r.error.code === "23505") throw new Conflicto(op);
    throw new FalloDeBase(op, r.error.code ?? null);
  }
  return r.data;
}

function contar(op: string, r: Respuesta<unknown>): number {
  comprobar(op, r);
  return r.count ?? 0;
}

/** La implementación de verdad: el cliente de servicio, esquema `bvsala`. */
export function repoDeSupabase(db: AdminClient): Repo {
  // El tipo generado no conoce estas tablas (no hay tipos generados del
  // esquema): se trabaja con el constructor sin tipos y se comprueba cada fila.
  const t = (tabla: string) => (db as unknown as { from: (t: string) => any }).from(tabla); // eslint-disable-line @typescript-eslint/no-explicit-any

  return {
    async comunidades() {
      return (comprobar("comunidades", await t("startups_comunidades").select(COLUMNAS_COMUNIDAD).order("codigo")) ?? []) as Comunidad[];
    },
    async comunidad(id) {
      return comprobar("comunidad", await t("startups_comunidades").select(COLUMNAS_COMUNIDAD).eq("id", id).maybeSingle()) as Comunidad | null;
    },
    async comunidadPorHuella(huella) {
      return comprobar(
        "comunidad_por_huella",
        await t("startups_comunidades").select(COLUMNAS_COMUNIDAD).eq("enlace_huella", huella).maybeSingle(),
      ) as Comunidad | null;
    },
    async crearComunidad(fila) {
      return comprobar("crear_comunidad", await t("startups_comunidades").insert(fila).select(COLUMNAS_COMUNIDAD).single()) as Comunidad;
    },
    async cambiarComunidad(id, cambios) {
      return comprobar(
        "cambiar_comunidad",
        await t("startups_comunidades").update(cambios).eq("id", id).select(COLUMNAS_COMUNIDAD).maybeSingle(),
      ) as Comunidad | null;
    },
    async invitacionesDeLaComunidad(id) {
      return contar("invitaciones_de_la_comunidad", await t("startups_invitaciones").select("id", { count: "exact", head: true }).eq("comunidad_id", id));
    },

    async solicitudes(limite) {
      return (comprobar(
        "solicitudes",
        await t("startups_solicitudes").select(COLUMNAS_SOLICITUD).order("creada_en", { ascending: false }).limit(limite),
      ) ?? []) as Solicitud[];
    },
    async contarSolicitudes() {
      return contar("contar_solicitudes", await t("startups_solicitudes").select("id", { count: "exact", head: true }));
    },
    async solicitud(id) {
      return comprobar("solicitud", await t("startups_solicitudes").select(COLUMNAS_SOLICITUD).eq("id", id).maybeSingle()) as Solicitud | null;
    },
    async crearSolicitud(fila) {
      return comprobar("crear_solicitud", await t("startups_solicitudes").insert(fila).select(COLUMNAS_SOLICITUD).single()) as Solicitud;
    },
    async cambiarSolicitud(id, cambios, siEstado) {
      let q = t("startups_solicitudes").update(cambios).eq("id", id);
      if (siEstado) q = q.eq("estado", siEstado);
      return comprobar("cambiar_solicitud", await q.select(COLUMNAS_SOLICITUD).maybeSingle()) as Solicitud | null;
    },

    async ocupacionDelDominio(dominio) {
      // El dominio ya viene normalizado ([a-z0-9.-]): ni «%» ni «_» que LIKE lea como comodín.
      if (!/^[a-z0-9.-]+$/.test(dominio)) throw new FalloDeBase("ocupacion", null);
      const familia = [dominio, ...padresDelDominio(dominio)];
      const subdominios = `%.${dominio}`;
      const [invA, invB, solA, solB] = await Promise.all([
        t("startups_invitaciones").select("id").in("dominio", familia).neq("estado", "revocada").limit(1),
        t("startups_invitaciones").select("id").like("dominio", subdominios).neq("estado", "revocada").limit(1),
        t("startups_solicitudes").select("id, estado, dominio, email").in("dominio", familia).limit(50),
        t("startups_solicitudes").select("id, estado, dominio, email").like("dominio", subdominios).limit(50),
      ]);
      const vivas = [...((comprobar("ocupacion_invitacion", invA) as unknown[] | null) ?? []), ...((comprobar("ocupacion_invitacion", invB) as unknown[] | null) ?? [])];
      const solicitudes = [
        ...((comprobar("ocupacion_solicitud", solA) as OcupacionDelDominio["solicitudes"] | null) ?? []),
        ...((comprobar("ocupacion_solicitud", solB) as OcupacionDelDominio["solicitudes"] | null) ?? []),
      ];
      return { invitacionViva: vivas.length > 0, solicitudes };
    },

    async invitaciones(limite) {
      return (comprobar(
        "invitaciones",
        await t("startups_invitaciones").select(COLUMNAS_INVITACION).order("creada_en", { ascending: false }).limit(limite),
      ) ?? []) as Invitacion[];
    },
    async contarInvitaciones() {
      return contar("contar_invitaciones", await t("startups_invitaciones").select("id", { count: "exact", head: true }));
    },
    async todasLasInvitaciones() {
      const todas: Invitacion[] = [];
      for (let desde = 0; ; desde += PAGINA) {
        const pagina = (comprobar(
          "todas_las_invitaciones",
          await t("startups_invitaciones")
            .select(COLUMNAS_INVITACION)
            .order("creada_en", { ascending: false })
            .order("id")
            .range(desde, desde + PAGINA - 1),
        ) ?? []) as Invitacion[];
        todas.push(...pagina);
        if (pagina.length < PAGINA) return todas;
      }
    },
    async invitacion(id) {
      return comprobar("invitacion", await t("startups_invitaciones").select(COLUMNAS_INVITACION).eq("id", id).maybeSingle()) as Invitacion | null;
    },
    async programadas(limite) {
      return (comprobar(
        "programadas",
        await t("startups_invitaciones").select(COLUMNAS_INVITACION).eq("estado", "programada").order("creada_en").limit(limite),
      ) ?? []) as Invitacion[];
    },
    async contarProgramadas() {
      return contar("contar_programadas", await t("startups_invitaciones").select("id", { count: "exact", head: true }).eq("estado", "programada"));
    },
    async crearInvitacion(fila) {
      return comprobar("crear_invitacion", await t("startups_invitaciones").insert(fila).select(COLUMNAS_INVITACION).single()) as Invitacion;
    },
    async cambiarInvitacion(id, cambios, condicion = {}) {
      // Sin la versión leída no se puede subir sin carrera: se lee y se cambia
      // «si sigue siendo esa» (una vuelta más si otro la cambió entre medias,
      // pero solo si la condición del llamante no fijaba la versión).
      for (let intento = 0; intento < 3; intento++) {
        let version = condicion.version;
        if (version === undefined) {
          const actual = comprobar("leer_version", await t("startups_invitaciones").select("version").eq("id", id).maybeSingle()) as {
            version: number;
          } | null;
          if (!actual) return null;
          version = actual.version;
        }
        let q = t("startups_invitaciones")
          .update({ ...cambios, version: version + 1 })
          .eq("id", id)
          .eq("version", version);
        if (condicion.estados && condicion.estados.length > 0) q = q.in("estado", [...condicion.estados]);
        const hecha = comprobar("cambiar_invitacion", await q.select(COLUMNAS_INVITACION).maybeSingle()) as Invitacion | null;
        if (hecha || condicion.version !== undefined) return hecha;
      }
      return null;
    },
    async estadoDelVale(valeId) {
      const fila = comprobar("estado_del_vale", await t("startups_invitaciones").select("estado").eq("vale_id", valeId).maybeSingle()) as Pick<
        Invitacion,
        "estado"
      > | null;
      return fila?.estado ?? null;
    },

    async registrar(evento) {
      if (!detalleSinCorreos(evento.detalle)) {
        console.error("[startups/consola] evento con un correo en el detalle: no se apunta", { accion: evento.accion });
        return;
      }
      try {
        const r = (await t("startups_eventos").insert(evento)) as Respuesta<unknown>;
        if (r.error) console.error("[startups/consola] no se pudo apuntar el evento", { accion: evento.accion, codigo: r.error.code ?? null });
      } catch (err) {
        console.error("[startups/consola] no se pudo apuntar el evento", { accion: evento.accion, error: err instanceof Error ? err.name : "desconocido" });
      }
    },
    async eventos(limite) {
      return (comprobar(
        "eventos",
        await t("startups_eventos")
          .select("id, creado_en, actor, accion, comunidad_id, solicitud_id, invitacion_id, detalle")
          .order("creado_en", { ascending: false })
          .limit(limite),
      ) ?? []) as Evento[];
    },
  };
}
