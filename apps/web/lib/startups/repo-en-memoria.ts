import { randomUUID } from "node:crypto";

import { mismaEmpresa } from "./consola";
import { Conflicto, detalleSinCorreos, type Comunidad, type Evento, type Invitacion, type Repo, type Solicitud } from "./datos";

/**
 * `Repo` EN MEMORIA, para las pruebas (y para pintar la consola sin base). Hace
 * cumplir lo mismo que 0038: código y huella únicos, una solicitud por dominio
 * y dirección, una invitación viva por dominio y por solicitud, un vale vigente
 * que no se repite, la versión de cada invitación (los cambios «si sigue siendo
 * la que leí») y un registro sin correos. Nunca lo importa el código de
 * producción.
 *
 * `ganchos.antesDeCambiar` deja a una prueba meter algo justo antes de que se
 * aplique un cambio de invitación: así se ensayan las carreras (dos pestañas,
 * «Enviar ahora» dos veces) sin hilos.
 */
export function repoEnMemoria(reloj: () => number = () => Date.now()) {
  const comunidades: Comunidad[] = [];
  const solicitudes: Solicitud[] = [];
  const invitaciones: Invitacion[] = [];
  const eventos: Evento[] = [];
  const ganchos: { antesDeCambiar: ((id: string) => Promise<void>) | null } = { antesDeCambiar: null };
  const ahora = () => new Date(reloj()).toISOString();
  const copia = <T>(x: T): T => structuredClone(x);
  const recientes = <T extends { creada_en: string }>(xs: T[]) =>
    // Las más nuevas primero; a igual hora, la última creada primero (el orden de inserción).
    xs
      .map((x, i) => ({ x, i }))
      .sort((a, b) => b.x.creada_en.localeCompare(a.x.creada_en) || b.i - a.i)
      .map(({ x }) => x);

  const repo: Repo = {
    async comunidades() {
      return copia([...comunidades].sort((a, b) => a.codigo.localeCompare(b.codigo)));
    },
    async comunidad(id) {
      return copia(comunidades.find((c) => c.id === id) ?? null);
    },
    async comunidadPorHuella(huella) {
      return copia(comunidades.find((c) => c.enlace_huella === huella) ?? null);
    },
    async crearComunidad(fila) {
      if (comunidades.some((c) => c.codigo === fila.codigo)) throw new Conflicto("crear_comunidad");
      if (fila.enlace_huella && comunidades.some((c) => c.enlace_huella === fila.enlace_huella)) throw new Conflicto("crear_comunidad");
      const c: Comunidad = {
        id: randomUUID(),
        activa: true,
        enlace_version: null,
        enlace_huella: null,
        ...fila,
        creada_en: ahora(),
        actualizada_en: ahora(),
      };
      comunidades.push(c);
      return copia(c);
    },
    async cambiarComunidad(id, cambios) {
      const c = comunidades.find((x) => x.id === id);
      if (!c) return null;
      if (cambios.codigo && comunidades.some((x) => x.id !== id && x.codigo === cambios.codigo)) throw new Conflicto("cambiar_comunidad");
      Object.assign(c, cambios, { actualizada_en: ahora() });
      return copia(c);
    },
    async invitacionesDeLaComunidad(id) {
      return invitaciones.filter((i) => i.comunidad_id === id).length;
    },

    async solicitudes(limite) {
      return copia(recientes(solicitudes).slice(0, limite));
    },
    async contarSolicitudes() {
      return solicitudes.length;
    },
    async solicitud(id) {
      return copia(solicitudes.find((s) => s.id === id) ?? null);
    },
    async crearSolicitud(fila) {
      if (solicitudes.some((s) => s.dominio === fila.dominio && s.email === fila.email)) throw new Conflicto("crear_solicitud");
      const s: Solicitud = {
        id: randomUUID(),
        estado: "pendiente",
        motivo_rechazo: null,
        resuelta_por: null,
        resuelta_en: null,
        ...fila,
        creada_en: ahora(),
      };
      solicitudes.push(s);
      return copia(s);
    },
    async cambiarSolicitud(id, cambios, siEstado) {
      const s = solicitudes.find((x) => x.id === id && (!siEstado || x.estado === siEstado));
      if (!s) return null;
      Object.assign(s, cambios);
      return copia(s);
    },

    async ocupacionDelDominio(dominio) {
      return {
        invitacionViva: invitaciones.some((i) => mismaEmpresa(i.dominio, dominio) && i.estado !== "revocada"),
        solicitudes: solicitudes
          .filter((s) => mismaEmpresa(s.dominio, dominio))
          .map((s) => ({ id: s.id, estado: s.estado, dominio: s.dominio, email: s.email })),
      };
    },

    async invitaciones(limite) {
      return copia(recientes(invitaciones).slice(0, limite));
    },
    async contarInvitaciones() {
      return invitaciones.length;
    },
    async todasLasInvitaciones() {
      return copia(recientes(invitaciones));
    },
    async invitacion(id) {
      return copia(invitaciones.find((i) => i.id === id) ?? null);
    },
    async programadas(limite) {
      return copia(invitaciones.filter((i) => i.estado === "programada").slice(0, limite));
    },
    async contarProgramadas() {
      return invitaciones.filter((i) => i.estado === "programada").length;
    },
    async crearInvitacion(fila) {
      if (invitaciones.some((i) => i.dominio === fila.dominio && i.estado !== "revocada")) throw new Conflicto("crear_invitacion");
      if (fila.solicitud_id && invitaciones.some((i) => i.solicitud_id === fila.solicitud_id && i.estado !== "revocada")) {
        throw new Conflicto("crear_invitacion");
      }
      const i: Invitacion = {
        id: randomUUID(),
        estado: "pendiente",
        vale_id: null,
        vale_emitido_en: null,
        caduca_en: null,
        enviada_en: null,
        envios: 0,
        ultimo_error: null,
        activada_en: null,
        revocada_en: null,
        version: 0,
        ...fila,
        creada_en: ahora(),
      };
      invitaciones.push(i);
      return copia(i);
    },
    async cambiarInvitacion(id, cambios, condicion = {}) {
      if (ganchos.antesDeCambiar) await ganchos.antesDeCambiar(id);
      const i = invitaciones.find((x) => x.id === id);
      if (!i) return null;
      if (condicion.estados && condicion.estados.length > 0 && !condicion.estados.includes(i.estado)) return null;
      if (condicion.version !== undefined && condicion.version !== i.version) return null;
      if (cambios.vale_id && invitaciones.some((x) => x.id !== id && x.vale_id === cambios.vale_id)) throw new Conflicto("cambiar_invitacion");
      Object.assign(i, cambios, { version: i.version + 1 });
      return copia(i);
    },
    async estadoDelVale(valeId) {
      return invitaciones.find((i) => i.vale_id === valeId)?.estado ?? null;
    },

    async registrar(evento) {
      if (!detalleSinCorreos(evento.detalle)) throw new Error("repoEnMemoria: un correo en el registro");
      eventos.push({
        id: eventos.length + 1,
        creado_en: ahora(),
        comunidad_id: null,
        solicitud_id: null,
        invitacion_id: null,
        ...copia(evento),
      });
    },
    async eventos(limite) {
      return copia([...eventos].reverse().slice(0, limite));
    },
  };

  return { repo, tablas: { comunidades, solicitudes, invitaciones, eventos }, ganchos };
}
