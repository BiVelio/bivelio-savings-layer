import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

import { AjustesCookies } from "@/app/components/AjustesCookies";
import { AvisoCookies, type TextosDelAviso } from "@/app/components/AvisoCookies";
import type { PersonajeDeUntwice } from "@/app/components/piel";
import { SoloEnApp } from "@/app/components/SoloEnApp";

import { CabeceraDeAcceso } from "./CabeceraDeAcceso";
import { EscenaDeAcceso } from "./EscenaDeAcceso";
import { Icono } from "./iconos";

/**
 * LA LÍNEA DE PROPIEDAD («UnTwice es software propiedad de BiVelio Inc, EIN
 * 35-2973094.», en cada idioma), en texto corrido, como en el pie de
 * untwice.com (Footer.tsx): sin los puntos de la marca ni negritas, que son
 * solo del logo (UnTwiceWordmark.tsx). Además, el punto (`.wm-i`) es un
 * `inline-block`: en el árbol de accesibilidad de Chrome partiría el nombre
 * de la sociedad en trozos («UnTw i ce …», «B i Vel i o Inc»).
 * Lo único que se envuelve es «EIN 35-2973094», en un `<span>` en línea
 * (`.ut-nb`, sin cortes; no trocea la línea para los lectores), para que el
 * número no se parta por el guion (en turco se partía de 390 a 1920 px).
 */
export function conElEinEntero(linea: string): ReactNode[] {
  return linea.split(/(EIN [0-9-]+)/).map((trozo, i) =>
    i % 2 ? (
      <span key={i} className="ut-nb">
        {trozo}
      </span>
    ) : (
      trozo
    ),
  );
}

/**
 * LAS COOKIES DE PUBLICIDAD EN EL MARCO DE ACCESO. Los textos llegan del
 * servidor (cookiesDelAcceso).
 *  - `ajustes`, solo en app.untwice.com (migración, fase 0; auditoría del
 *    10-12, ADS-04 y ADS-M1): «Ajustes de cookies» al pie, para cambiar o
 *    retirar la elección en cualquier momento, como promete /privacy. Allí la
 *    elección es de ese host y las páginas públicas (su pie, /privacy) están
 *    en otro. En cualquier otro host no se ve ni ocupa sitio (SoloEnApp.tsx).
 *  - `aviso`: el aviso, que el marco pinta en uno de dos sitios:
 *     · con `bajoLaTarjeta` (solo /login y /signup, para elegir en
 *       app.untwice.com): nunca encima del formulario (AvisoCookies, lugar
 *       `acceso`). Bajo la tarjeta en una columna, donde en app.untwice.com el
 *       acceso le hace sitio según el alto para que quepa sin desplazar la
 *       página (`data-con-aviso`); en dos, la hoja lo lleva al hueco del
 *       titular de la escena, que le cede el sitio mientras se ve (acceso.css);
 *     · sin él (confirmación, contraseña nueva, invitación): el del lugar
 *       `cabecera`, justo tras la cabecera de acceso. Lo pintaba el layout,
 *       DELANTE de ella en el DOM (el tabulador lo alcanzaba antes que la
 *       cabecera que se ve encima, WCAG 2.4.3); allí ya no se pinta en estas
 *       pantallas (FueraDelAcceso, SiteNavGate.tsx).
 */
export type CookiesDelAcceso = {
  ajustes: string;
  aviso: { textos: TextosDelAviso; idContenido: string };
  bajoLaTarjeta?: boolean;
};

/**
 * EL MARCO DE TODAS LAS PANTALLAS DE ACCESO — login (y su vista «¿La
 * olvidaste?»), alta, confirmación, nueva contraseña e invitación. Propuesta
 * «castillo» del 10-12-2026, tras «tendremos que mejorar claramente las
 * páginas de login dado que no consiguen transmitir lo que sí transmitimos en
 * la landing y se sobrepasan en todos los dispositivos» (CEO).
 *
 *   cabecera   la marca, los idiomas de untwice.com y el botón del modo
 *              noche (CabeceraDeAcceso), sin menú ni franja;
 *   tarjeta    el formulario, con su titular (el único <h1>);
 *   escena     lo que cuenta la portada (EscenaDeAcceso): a la derecha en un
 *              escritorio apaisado, debajo en una tableta o un móvil, y solo
 *              lo que quepa ENTERO;
 *   pie        la línea de propiedad, SIEMPRE, en todos los hosts y tamaños
 *              (CEO, 08-12-2026: todo texto legal la lleva; acceso.css, «El
 *              pie»), y, en app.untwice.com, «Ajustes de cookies», que tiene
 *              que poder alcanzarse siempre.
 *
 * La página mide la ventana y en un portátil o un escritorio no se desplaza:
 * lo comprueba a mano `scripts/acceso-encaje.mjs`. Todo lo coloca la hoja
 * (acceso.css), sin medir nada con JavaScript.
 *
 * Sin estado ni efectos: sirve igual dentro de un componente de cliente (la
 * invitación) que de una página de servidor. Lo que depende del host
 * (`cookies`) lo deciden en el navegador AvisoCookies y SoloEnApp.
 * `personaje`: el que acompaña al titular en el móvil; la tira de la escena
 * lleva los otros tres.
 */
export function AccesoShell({
  children,
  personaje,
  cookies,
}: {
  children: ReactNode;
  personaje: PersonajeDeUntwice;
  /** Las cookies en el acceso (ver arriba). Sin ellas, el marco de siempre. */
  cookies?: CookiesDelAcceso;
}) {
  const t = useTranslations("auth");
  return (
    <div className="acc-pagina">
      <CabeceraDeAcceso />
      {/* El aviso bajo la cabecera, en el orden en que se ve (ver arriba). Solo
          pinta donde manda su lugar (lugarDelAviso): en /login y /signup, nada. */}
      {cookies && !cookies.bajoLaTarjeta ? <AvisoCookies lugar="cabecera" textos={cookies.aviso.textos} idContenido={cookies.aviso.idContenido} /> : null}
      {/* El destino del foco cuando se cierra el aviso de cookies desde
          dentro (AvisoCookies): «contenido» es ID_DEL_CONTENIDO de
          SkipLink.tsx, que no se importa aquí porque es de servidor y este
          marco lo pinta también la invitación, que es de cliente. */}
      {/* `data-con-aviso`: la pantalla lleva el aviso bajo la tarjeta. Fijo en
          el HTML, el mismo en todos los hosts (no cambia al hidratar); la hoja
          solo compacta con él en app.untwice.com y mientras el aviso está en
          el HTML (acceso.css). */}
      <main className="acc-cuerpo" id="contenido" tabIndex={-1} data-con-aviso={cookies?.bajoLaTarjeta ? "" : undefined}>
        <div className="acc-col">
          <div className="acc-card">{children}</div>
          {cookies?.bajoLaTarjeta ? <AvisoCookies lugar="acceso" textos={cookies.aviso.textos} idContenido={cookies.aviso.idContenido} /> : null}
        </div>
        <EscenaDeAcceso personaje={personaje} />
        {/* En la columna de la tarjeta y DENTRO de <main>: en dos columnas la
            escena ocupa también su fila, así que el pie no suma alto. */}
        <footer className="acc-pie">
          {/* La línea de la ruta de la marca, del azul al menta, con la luz
              que la recorre: decorado, sin texto ni foco (acceso.css, «El pie»). */}
          <span className="acc-ruta" aria-hidden="true" />
          <p className="acc-dueno">{conElEinEntero(t("footerOwner"))}</p>
          {cookies ? (
            <SoloEnApp className="acc-cookies">
              <AjustesCookies className="acc-ajustes-cookies" icono={<Icono nombre="galleta" />} texto={cookies.ajustes} />
            </SoloEnApp>
          ) : null}
        </footer>
      </main>
    </div>
  );
}
