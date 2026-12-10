import type { ReactNode } from "react";
import { preload } from "react-dom";

import { AjustesCookies } from "@/app/components/AjustesCookies";
import { AvisoCookies, type TextosDelAviso } from "@/app/components/AvisoCookies";
import { SoloEnApp } from "@/app/components/SoloEnApp";
import { UnTwiceLogo } from "@/app/components/UnTwiceLogo";

/**
 * LAS COOKIES DE PUBLICIDAD EN EL MARCO DE ACCESO, solo en app.untwice.com
 * (migración, fase 0; auditoría del 10-12, ADS-04 y ADS-M1). Allí la elección
 * es de ese host y las páginas públicas (su pie, /privacy) están en otro, así
 * que hacen falta aquí:
 *  - `ajustes`: «Ajustes de cookies» al pie, para cambiar o retirar la
 *    elección en cualquier momento, como promete /privacy;
 *  - `aviso` (solo /login y /signup): el aviso para elegir, BAJO la tarjeta,
 *    nunca encima del formulario (AvisoCookies, lugar `acceso`).
 * En cualquier otro host no se ve ni ocupa sitio (SoloEnApp.tsx). Los textos
 * llegan del servidor (cookiesDelAcceso).
 */
export type CookiesDelAcceso = {
  ajustes: string;
  aviso?: { textos: TextosDelAviso; idContenido: string };
};

/**
 * EL MARCO DE TODAS LAS PANTALLAS DE ACCESO — login, alta, confirmación,
 * nueva contraseña e invitación.
 *
 * Una tarjeta blanca sobre el cielo de la familia UnTwice (nivel 2a: los
 * colores, la letra y los botones los pone el envoltorio `.ut` de
 * PielPublica y el bloque final de `acceso.css`; aquí solo cambia la marca de
 * la tarjeta) y, cuando se pasa `lateral`, un panel de
 * marca a su derecha (solo desde 1024px: en móvil y tableta la tarjeta va sola,
 * que es donde se escribe). Es presentación pura: sin hooks ni lecturas de
 * servidor, así que sirve igual dentro de un componente de cliente (la
 * invitación) que de una página estática (el alta). Lo que depende del host
 * (`cookies`) lo deciden en el navegador AvisoCookies y SoloEnApp.
 */
export function AccesoShell({
  children,
  lateral,
  pie,
  etiquetaLateral,
  cookies,
}: {
  children: ReactNode;
  /** El panel de marca. Sin él la tarjeta va centrada, sola. */
  lateral?: ReactNode;
  /** Lo que va bajo la tarjeta: la vuelta al inicio. */
  pie?: ReactNode;
  etiquetaLateral?: string;
  /** Las cookies en el acceso (ver arriba). Sin ellas, el marco de siempre. */
  cookies?: CookiesDelAcceso;
}) {
  // El paisaje del panel lateral es el LCP del acceso en escritorio y, como
  // fondo CSS, se pedía tarde: se anuncia con el mismo corte que .acc-aside
  // (desde 1024 px; por debajo el panel no se pinta y no se descarga nada).
  if (lateral) {
    preload("/brand/paisaje/dia-1600.avif", { as: "image", type: "image/avif", media: "(min-width: 1024px)", fetchPriority: "high" });
  }
  return (
    <main className={lateral ? "auth-wrap acc acc--split" : "auth-wrap acc"}>
      <div className="acc-main">
        <div className="auth-card acc-card">
          <div className="auth-brand">
            {/* La marca de la familia UnTwice (nivel 2a, 09-12-2026): el dibujo
                de la ruta, en SVG en línea —sin imagen que pedir—. Las palabras
                van en la cabecera, justo encima, y aquí el CSS las oculta; en el
                móvil oculta el bloque entero (.acc-card .auth-brand,
                acceso/acceso.css). Decorativo: el nombre lo da la cabecera. */}
            <UnTwiceLogo id="acceso" />
          </div>
          {children}
        </div>
        {cookies?.aviso ? <AvisoCookies lugar="acceso" textos={cookies.aviso.textos} idContenido={cookies.aviso.idContenido} /> : null}
        {pie ? <div className="acc-pie">{pie}</div> : null}
        {/* Fuera de `.acc-pie` a propósito: en una pantalla baja el pie se
            recoge (acceso.css, escalón 2) y esto no puede faltar. */}
        {cookies ? (
          <SoloEnApp className="acc-cookies">
            <AjustesCookies className="acc-ajustes-cookies" texto={cookies.ajustes} />
          </SoloEnApp>
        ) : null}
      </div>
      {lateral ? (
        <aside className="acc-aside" aria-label={etiquetaLateral}>
          {lateral}
        </aside>
      ) : null}
    </main>
  );
}
