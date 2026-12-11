import type { ReactNode, Ref } from "react";

import { PERSONAJES_DE_UNTWICE, type PersonajeDeUntwice } from "@/app/components/piel";

/**
 * UN PERSONAJE DE UNTWICE, ENTERO Y QUIETO (pantallas de acceso, 10-12-2026).
 *
 * El dibujo es de untwice.com y se pide allí (piel.ts): este repositorio es
 * público y el arte, propietario. Decoración pura (`alt=""`): lo que cuenta la
 * pantalla lo dicen sus textos. `loading="lazy"` a propósito: donde la hoja de
 * acceso no lo enseña (el del titular, fuera del móvil; la tira, en escritorio)
 * no se descarga.
 *
 * Sin directiva: lo pintan igual una página de servidor y un componente de
 * cliente (la invitación, el formulario de acceso).
 */
export function PersonajeDeAcceso({ nombre, className }: { nombre: PersonajeDeUntwice; className?: string }) {
  const p = PERSONAJES_DE_UNTWICE[nombre];
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className={className} src={p.src} width={p.ancho} height={p.alto} alt="" loading="lazy" decoding="async" />
  );
}

/**
 * LA CABEZA DE LA TARJETA: el titular (el único `<h1>` de la pantalla), su
 * entradilla y, en el móvil, un personaje entero a la derecha que no suma
 * alto (acceso.css, `.acc-personaje`). `sub` llega ya pintado: la entradilla
 * de la entrada depende de un interruptor que solo lee el servidor
 * (cuentaCompartidaConLaSuite) y la del alta se retira con un plan elegido.
 *
 * El titular admite el foco por programa (`tabIndex={-1}`): al cambiar de
 * vista dentro de la misma página (la de «¿La olvidaste?»), el foco va a él.
 */
export function IntroDeAcceso({
  titulo,
  sub,
  personaje,
  refTitulo,
}: {
  titulo: ReactNode;
  sub?: ReactNode;
  personaje: PersonajeDeUntwice;
  refTitulo?: Ref<HTMLHeadingElement>;
}) {
  return (
    <div className="acc-intro">
      <div className="acc-intro-texto">
        <h1 tabIndex={-1} ref={refTitulo}>
          {titulo}
        </h1>
        {sub}
      </div>
      <PersonajeDeAcceso nombre={personaje} className="acc-personaje" />
    </div>
  );
}
