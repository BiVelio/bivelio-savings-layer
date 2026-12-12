import { PANTALLAS_DE_ACCESO } from "@/app/components/piel";

/**
 * EL MODO NOCHE DE LAS PANTALLAS DE ACCESO (11-12-2026). CEO: «https://app.
 * untwice.com/en/login tiene que tener modo dark también».
 *
 * EL MISMO DE untwice.com, con sus mismos nombres, para que la elección valga
 * en los dos sitios el día que la portada la pase al enlazar:
 *   · el atributo `data-tema="dia|noche"` en la raíz (<html>);
 *   · la clave `ut-tema` de localStorage, con `dia` o `noche`;
 *   · el parámetro `?tema=dia|noche`, que manda sobre lo guardado y no se
 *     guarda;
 *   · sin elección, el sistema (`prefers-color-scheme`).
 * Es el orden del guion del <head> de untwice.com (GET, 11-12-2026): lo
 * guardado; si no hay nada válido, el sistema; y encima, el parámetro.
 *
 * SIN DESTELLO. El atributo lo pone un guion en línea del <head>
 * (`guionPrevioDelTema`, en app/[locale]/layout.tsx), antes del primer
 * pintado. La CSP de la app admite guiones en línea (next.config.mjs,
 * `script-src 'unsafe-inline'`), como el del aviso de cookies. Va en todas las
 * páginas porque una navegación sin recarga (del panel al login, del alta al
 * login) no vuelve a ejecutarlo; fuera del acceso no lo lee ninguna hoja: el
 * panel y el sitio público siguen siendo solo de día.
 *
 * Y SIN ROMPER LA HIDRATACIÓN. React no conoce el atributo (no está en las
 * props de <html>) y no lo quita; el <html> lleva `suppressHydrationWarning`
 * para que en desarrollo no avise de él. El botón (BotonDeTema) sale del
 * servidor como «día» y lee el tema real al hidratar (useSyncExternalStore),
 * sin que lo que se ve cambie: el sol o la luna los pinta la hoja según el
 * atributo.
 *
 * EL COLOR DE LA BARRA DEL NAVEGADOR (`theme-color`): en las pantallas de
 * acceso, el guion antepone una etiqueta propia (`MARCA_DEL_COLOR`) con el
 * color del tema, que gana a la del layout (#FFFFFF) por ir primero; el botón
 * la mantiene al cambiar y la quita al salir del acceso. El `color-scheme`
 * del documento lo pone globals.css («El modo noche del acceso»).
 *
 * Este fichero lo importa el layout (que pinta todas las páginas): no puede
 * nombrar ninguna clase de la hoja de acceso (scripts/hoja-del-panel.mjs).
 */

export const TEMAS = ["dia", "noche"] as const;
export type Tema = (typeof TEMAS)[number];

/** La clave de localStorage de untwice.com. */
export const CLAVE_DEL_TEMA = "ut-tema";
/** El parámetro de untwice.com: `?tema=dia|noche`. */
export const PARAMETRO_DEL_TEMA = "tema";
/** El atributo de la raíz, como en untwice.com. */
export const ATRIBUTO_DEL_TEMA = "data-tema";
/** El aviso que da el botón al cambiar de tema (y que escuchan el propio botón y los idiomas). */
export const EVENTO_DEL_TEMA = "ut-tema";
/** La etiqueta `theme-color` propia de las pantallas de acceso. */
export const MARCA_DEL_COLOR = "data-tema-de-acceso";

/**
 * El color de la barra del navegador en cada tema: de día, el del layout
 * (app/layout.tsx); de noche, el cielo de la noche de untwice.com (`--cielo`).
 */
export const COLOR_DE_LA_BARRA: Readonly<Record<Tema, string>> = { dia: "#FFFFFF", noche: "#070B22" };

export function esTema(valor: unknown): valor is Tema {
  return valor === "dia" || valor === "noche";
}

/**
 * Las pantallas de acceso con su idioma delante (`/en/login`,
 * `/es/invitacion/abc`): las mismas, y exactas, que `esPantallaDeAcceso`
 * (piel.ts), que las mira sin el idioma. Las rutas son letras, guiones y
 * barras: no hay nada que escapar (lo vigila modo-noche.test.ts).
 */
export const RUTA_DE_ACCESO = new RegExp(`^/[^/]+(?:${PANTALLAS_DE_ACCESO.join("|")}|/invitacion/[^/]+|/startups/solicitar/[^/]+)$`);

/**
 * El tema con el que se abre la página, con las reglas de untwice.com (ver
 * arriba). La misma lógica que el guion del <head> (modo-noche.test.ts
 * comprueba que deciden igual), para el botón si ese guion no corrió:
 * `guardado` es lo que hay en `ut-tema` (o null), `consulta` la de la URL y
 * `oscuro` si el sistema prefiere el modo oscuro.
 */
export function temaInicial(guardado: string | null, consulta: string, oscuro: boolean): Tema {
  let tema: Tema = esTema(guardado) ? guardado : oscuro ? "noche" : "dia";
  const pedido = new URLSearchParams(consulta).get(PARAMETRO_DEL_TEMA);
  if (esTema(pedido)) tema = pedido;
  return tema;
}

/**
 * EL GUION PREVIO AL PRIMER PINTADO (va en el <head>, en línea). Pone
 * `data-tema` en <html> en todas las páginas y, en las de acceso, antepone la
 * etiqueta `theme-color` del tema. Cada lectura va en su propio `try`: sin
 * localStorage (Safari privado antiguo, cookies bloqueadas) manda el sistema;
 * si algo falla, la página sale de día, como siempre. Lo prueba
 * modo-noche.test.ts ejecutándolo.
 */
export function guionPrevioDelTema(): string {
  const j = JSON.stringify;
  return (
    `(function(){try{var r=document.documentElement,t=null,q=null;` +
    `try{t=localStorage.getItem(${j(CLAVE_DEL_TEMA)})}catch(e){}` +
    `if(t!=="dia"&&t!=="noche"){t="dia";try{if(matchMedia("(prefers-color-scheme: dark)").matches)t="noche"}catch(e){}}` +
    `try{q=new URLSearchParams(location.search).get(${j(PARAMETRO_DEL_TEMA)})}catch(e){}` +
    `if(q==="dia"||q==="noche")t=q;` +
    `r.setAttribute(${j(ATRIBUTO_DEL_TEMA)},t);` +
    `if(${RUTA_DE_ACCESO.toString()}.test(location.pathname)){var m=document.createElement("meta");` +
    `m.setAttribute("name","theme-color");m.setAttribute("content",t==="noche"?${j(COLOR_DE_LA_BARRA.noche)}:${j(COLOR_DE_LA_BARRA.dia)});` +
    `m.setAttribute(${j(MARCA_DEL_COLOR)},"");document.head.insertBefore(m,document.head.firstChild)}` +
    `}catch(e){}})()`
  );
}
