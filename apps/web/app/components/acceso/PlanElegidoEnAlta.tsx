"use client";

import { useEffect, useState, type ReactNode } from "react";

import { Link } from "@/i18n/navigation";
import type { PeriodoDePago } from "@/lib/billing/planes";
import { Badge } from "@/vendor/affectui/badge-clean";

import { Icono } from "./iconos";
import { eleccionDelDestino, type EleccionDeAlta, type PlanDeAlta } from "./plan-de-alta";

/**
 * EL ALTA DICE QUÉ PLAN SE ELIGIÓ (m26), EN TRES LÍNEAS.
 *
 * LO QUE PASABA. Quien pulsaba «Elegir Pro» o «Elegir Team» llegaba a un alta
 * que no nombraba ni el plan ni su precio y, en cambio, le ofrecía empezar
 * gratis con Measure. Después, con la oferta Black Friday, el aviso pasó a ser
 * un párrafo de siete u ocho líneas (precio, plazo con segundos, IVA y el
 * camino del pago) que empujaba el botón de crear cuenta fuera de la pantalla
 * de un portátil (dueño, 29-11-2026: «la pantalla no se adapta y hay demasiado
 * texto»).
 *
 * AHORA, de un vistazo:
 *   1. el plan elegido y, con la oferta, el MISMO distintivo de las tarjetas;
 *   2. el importe, con la oferta su duración y el precio de después;
 *   3. en pequeño, solo con la oferta: hasta cuándo, que no se añade IVA y el enlace a las
 *      condiciones (/pricing#oferta, en otra pestaña), donde sigue todo lo legal.
 * Sin oferta, las dos primeras líneas y sin distintivo; el «no se añade IVA»
 * va entonces tras el precio (decisión del CEO del 10-12-2026: empresa B2B,
 * no se cobra IVA en ninguna jurisdicción).
 *
 * CÓMO. /signup sigue siendo estática (ver AuthForm y EnlaceConDestino): el
 * HTML del servidor es el de siempre, sin plan. Al montar se lee
 * `window.location.search` y, SOLO si el `next` trae un plan en venta, sale
 * el aviso y se retira la nota de Measure. Sin plan, nada cambia.
 *
 * Los textos llegan ya escritos desde el servidor, con el precio que lee
 * /pricing (`terminosDeLosPlanes(locale, await tarifasDeLosPlanes())`) y la
 * oferta de `terminosDeLaOferta`: aquí no se formatea ni se escribe ninguna
 * cifra.
 */

/** Un texto por periodo de pago, ya escrito. */
export type PorPeriodo = Record<PeriodoDePago, string>;

/** Lo que dice el aviso sin la oferta: el plan y su precio. */
export interface AvisosDelAlta {
  /** «Has elegido Pro», «Has elegido Team». */
  titulo: Record<PlanDeAlta, string>;
  /** «15 € / asiento / mes · no se añade IVA», «129 € / mes con 10 asientos · no se añade IVA»… */
  precio: Record<PlanDeAlta, PorPeriodo>;
}

/** Lo que dice el aviso con la oferta en plazo. */
export interface OfertaDelAlta {
  /** Su primer instante SIN oferta (`FIN_DE_LA_OFERTA` de lib/billing/oferta.ts). */
  hasta: number;
  /** «Black Friday · −85 %»: el distintivo de las tarjetas. */
  distintivo: string;
  /** «2,25 € / asiento / mes · 6 meses, después 15 €»… */
  precio: Record<PlanDeAlta, PorPeriodo>;
  /** «Hasta el 31 dic, 23:59 (Madrid) · no se añade IVA». */
  letra: string;
  /** El texto VISIBLE del enlace a las condiciones de la oferta: «Condiciones». */
  condiciones: string;
  /**
   * Su nombre para un lector de pantalla: «Condiciones de la oferta (se abre
   * en una pestaña nueva)». Contiene el texto visible (WCAG 2.5.3) y lo
   * distingue de «condiciones de Savings Cloud», que va justo debajo.
   */
  nombreDeCondiciones: string;
}

/** Lo que se lee del navegador al montar: el plan del `next` y su reloj. */
export interface Montaje {
  eleccion: EleccionDeAlta | null;
  /** `Date.now()` del navegador, con el que se decide si la oferta sigue en plazo. */
  ahora: number;
}

/** La lectura del navegador, aparte del hook para que las pruebas la ejecuten de verdad. */
export function montajeDelNavegador(): Montaje {
  return { eleccion: eleccionDelDestino(window.location.search), ahora: Date.now() };
}

function useMontaje(): Montaje | null {
  const [montaje, setMontaje] = useState<Montaje | null>(null);
  useEffect(() => {
    setMontaje(montajeDelNavegador());
  }, []);
  return montaje;
}

/** El aviso del plan elegido, o nada. `oferta`: la que toca AHORA (ver `ofertaQueToca`), o `null`. */
export function AvisoDelPlan({
  eleccion,
  avisos,
  oferta,
}: {
  eleccion: EleccionDeAlta | null;
  avisos: AvisosDelAlta;
  oferta: OfertaDelAlta | null;
}) {
  if (!eleccion) return null;
  const { plan, periodo } = eleccion;
  return (
    <div className="auth-msg info acc-plan-elegido" role="status">
      <Icono nombre="info" />
      <div className="acc-plan">
        <p className="acc-plan-nombre">
          <span>{avisos.titulo[plan]}</span>
          {/* El espacio no se ve (es una fila flex), pero separa las dos
              piezas al copiar el texto y para un lector de pantalla. */}
          {oferta ? (
            <>
              {" "}
              <Badge tone="neutral" className="bf-distintivo">
                {oferta.distintivo}
              </Badge>
            </>
          ) : null}
        </p>
        <p className="acc-plan-precio">{(oferta ?? avisos).precio[plan][periodo]}</p>
        {/* El enlace abre en otra pestaña, como los dos legales de debajo
            (AuthForm): leer las condiciones no saca del alta ni borra lo
            tecleado. Espacio duro delante del «·»: ninguna línea empieza por
            él. Detrás, uno normal (como en el precio, `punto` de la página):
            el enlace, que nunca se parte (acceso.css), puede bajar entero a la
            línea siguiente. Con los dos duros, «nessuna IVA aggiunta ·
            Condizioni» era un solo bloque más ancho que el aviso a 320 px en
            italiano, portugués e indonesio, y Chrome partía la palabra
            («Condizio|ni», auditoría final, 12-12-2026). */}
        {oferta ? (
          <p className="acc-plan-letra">
            {oferta.letra}{"\u00a0· "}
            <Link href="/pricing#oferta" target="_blank" rel="noopener noreferrer" aria-label={oferta.nombreDeCondiciones}>
              {oferta.condiciones}
            </Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Lo que solo se enseña a quien no ha elegido plan (la oferta de Measure). */
export function SinPlan({ eleccion, children }: { eleccion: EleccionDeAlta | null; children: ReactNode }) {
  return eleccion ? null : <>{children}</>;
}

/**
 * La oferta, si en `ahora` sigue en plazo (`hasta` es su primer instante SIN
 * oferta). El alta es estática con ISR: una página generada antes del fin y
 * abierta después vuelve sola al precio normal, con el reloj del navegador.
 */
export function ofertaQueToca(oferta: OfertaDelAlta | null | undefined, ahora: number): OfertaDelAlta | null {
  return oferta && ahora < oferta.hasta ? oferta : null;
}

/**
 * El aviso tal como sale al montar: el plan que trae el `next` y la oferta
 * solo si, con el reloj del NAVEGADOR, sigue en plazo. Antes de montar
 * (`montaje` nulo, el HTML del servidor), nada.
 */
export function AvisoAlMontar({
  montaje,
  avisos,
  oferta,
}: {
  montaje: Montaje | null;
  avisos: AvisosDelAlta;
  oferta: OfertaDelAlta | null;
}) {
  if (!montaje?.eleccion) return null;
  return <AvisoDelPlan eleccion={montaje.eleccion} avisos={avisos} oferta={ofertaQueToca(oferta, montaje.ahora)} />;
}

export function PlanElegidoEnAlta({
  avisos,
  oferta = null,
}: {
  avisos: AvisosDelAlta;
  /** La oferta en curso cuando se generó la página, con sus textos ya escritos. */
  oferta?: OfertaDelAlta | null;
}) {
  // El plan se lee al montar, así que el aviso solo existe en el navegador:
  // elegir aquí con su reloj no puede romper la hidratación.
  return <AvisoAlMontar montaje={useMontaje()} avisos={avisos} oferta={oferta} />;
}

export function SoloSinPlanElegido({ children }: { children: ReactNode }) {
  return <SinPlan eleccion={useMontaje()?.eleccion ?? null}>{children}</SinPlan>;
}
