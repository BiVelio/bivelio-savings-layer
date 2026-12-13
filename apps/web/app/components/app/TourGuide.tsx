"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import { CloseIcon, TourIcon } from "@/app/components/icons";
import { usePathname, useRouter } from "@/i18n/navigation";
import {
  ANCHOS,
  ANCHO_DE_HOJA,
  CROMO,
  MARGEN,
  cabeElDestino,
  cambioDeVentana,
  colocarDialogo,
  desplazamientoParaVer,
  marcoDelDestino,
  reservaParaElDialogo,
  type Caja,
  type Lado,
  type Ventana,
} from "./tour-geometria";
import {
  ancla,
  claveDelTour,
  marcarTour,
  pasosDelPlan,
  pasosDelRecorrido,
  PENDIENTE_DEL_TOUR,
  primerVisible,
  seVe,
  tourVisto,
  type EstadoDelTour,
  type PasoResuelto,
} from "./tour-pasos";
import { textoDelPaso, type PropsDeLaGuia, type Traductor } from "./tour-textos";

/**
 * LA GUÍA DEL PANEL — una por plan, repetible desde «Ver tour» y, la primera
 * vez de cada plan, sola en el Resumen.
 *
 * QUÉ CAMBIÓ EL 10-12-2026 Y POR QUÉ. El CEO abrió la guía con un Pro de
 * verdad en una ventana de 1288×641 y el marco del paso 3 salía cortado bajo
 * la barra superior, con el diálogo encima del titular. La librería que la
 * pintaba (TourGuideJS 0.0.27) colocaba el marco en coordenadas del documento
 * sobre destinos que viven en el armazón pegajoso, lo medía una vez mientras
 * su propio desplazamiento suave aún se movía y no lo volvía a medir. Y había
 * UNA guía de seis pasos para todos: quien paga veía lo mismo que quien no
 * tiene licencia. Desde hoy:
 *
 *   · LA GUÍA SE ELIGE POR PLAN Y POR ROL (`tour-pasos.ts`, con el plan leído
 *     en el servidor: `dashboard/guia-del-tour.ts`). Pro y Team enseñan todo
 *     lo que su plan abre; Measure enseña lo suyo y, una vez, lo que añade un
 *     plan de pago; sin plan, cómo empezar. «Paso n de N» y los puntos cuentan
 *     los pasos de ESA guía.
 *   · EL MARCO Y EL DIÁLOGO SON NUESTROS (`tour-geometria.ts`): `fixed`, en
 *     coordenadas de la ventana, dentro de ella con margen y bajo la barra, el
 *     diálogo nunca encima de lo que señala, y el texto largo se desliza
 *     DENTRO del diálogo. Se recolocan en el fotograma siguiente a cualquier
 *     cosa que los mueva: scroll (de la página o del raíl), tamaño de la
 *     ventana, fuentes que terminan de cargar, cambios de tamaño del destino.
 *     En estrecho (≤640 px) el diálogo es una hoja abajo, a lo ancho.
 *   · UN DESTINO DEL CONTENIDO QUE NO CABE CON SU EXPLICACIÓN AL LADO (el
 *     titular del Resumen o la tarjeta de Measure en una ventana baja, un
 *     móvil, el navegador con zoom) no se tapa: el paso apunta a la entrada
 *     «Resumen» del raíl y dice dónde está (`cabeElDestino`, medido con el
 *     diálogo de ESE paso antes de pintarlo, y otra vez si cambia la ventana).
 *     La página se desliza lo justo para que el destino quede entero por
 *     encima del diálogo (`reservaParaElDialogo`).
 *     LO QUE EL DIÁLOGO SÍ TAPA, y es correcto: la página APAGADA que no es su
 *     destino. En 1288×641 el paso de la puesta en marcha pone el diálogo a la
 *     derecha de la tarjeta del raíl, encima del rótulo y del titular de la
 *     página, que están oscurecidos; y el del titular lo pone a su izquierda,
 *     sobre el raíl. «Nunca tapa lo que señala» quiere decir eso: su destino,
 *     no el resto de la pantalla.
 *   · LA PÁGINA NO SE MUEVE MIENTRAS TANTO: la rueda y el dedo solo deslizan
 *     el texto del diálogo; lo demás queda `inert` (ni foco ni clics), como en
 *     la guía de Shield. La guía mueve la página una sola vez por paso, para
 *     enseñar un destino del contenido, y al salir la devuelve donde estaba.
 *   · TECLADO: el foco va a «Siguiente» y no sale del diálogo; ← y →
 *     navegan con el foco dentro, y → en el último paso no hace nada (solo
 *     «Terminar» o Esc cierran: quien pulsa → de más no pierde el último
 *     paso); Esc cierra. Un clic fuera NO la cierra: es una guía para leer
 *     despacio, y perder el paso 7 por un clic sin querer obligaba a empezar
 *     de nuevo. El zoom (Ctrl/⌘ + rueda, el pellizco del trackpad) sigue
 *     funcionando: quien lee despacio puede necesitar la letra más grande.
 *   · ARRANCA CUANDO EL RESUMEN HA LLEGADO (`esperarResumen`, de Shield): la
 *     primera vez y al pedirla desde otra ruta se espera a ver el titular, con
 *     un tope; un Resumen lento ya no deja la petición consumida y sin guía.
 *   · LECTORES DE PANTALLA: `role="dialog"` modal con su título y su cuerpo, y
 *     cada paso se anuncia («Paso 3 de 10. Título») en una región viva.
 *
 * Ya no usa TourGuideJS: con la colocación, el foco, el teclado y el texto
 * siendo nuestros, de la librería solo quedaba el `innerHTML`.
 */

const PENDIENTE = PENDIENTE_DEL_TOUR;

/** Lo más que se espera a que el Resumen pinte su titular. */
const ESPERA_MAXIMA_MS = 8000;
/** El respiro una vez a la vista: `PanelEditable` aplica las preferencias guardadas tras montar. */
const RESPIRO_PRIMERA_VEZ_MS = 500;
const RESPIRO_PEDIDA_MS = 120;

type Props = PropsDeLaGuia & {
  /** Resumen del id de usuario para la marca de «vista». */
  ambito: string | null;
};

/* ── Lo que se lee del navegador ───────────────────────────────────────── */

/** Con el almacenamiento bloqueado, LEER `window.localStorage` ya lanza. */
function almacenLocal(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const reducido = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** ≤860 px: el raíl es una tira horizontal pegada bajo la barra (`panel.css`). */
const enTira = () => window.matchMedia("(max-width: 860px)").matches;

const ventanaActual = (): Ventana => ({
  ancho: document.documentElement.clientWidth || window.innerWidth,
  alto: document.documentElement.clientHeight || window.innerHeight,
});

const cajaDe = (r: DOMRect): Caja => ({ top: r.top, left: r.left, right: r.right, bottom: r.bottom });

/** Dónde vive un destino: la barra superior, el raíl (columna o tira) o el contenido. */
type Zona = "barra" | "columna" | "tira" | "contenido";
function zonaDe(el: Element): Zona {
  if (el.closest(".app-topbar")) return "barra";
  if (el.closest(".app-sidebar")) return enTira() ? "tira" : "columna";
  return "contenido";
}

/** El borde de abajo de la barra superior (pegajosa: no se va nunca). */
function bordeDeLaBarra(): number {
  const barra = document.querySelector(".app-topbar");
  return barra ? Math.max(0, barra.getBoundingClientRect().bottom) : 0;
}

/**
 * Dónde acaba lo pegajoso para un destino del CONTENIDO: la barra, y a
 * ≤860 px también la tira del raíl, que se queda clavada bajo ella.
 */
function techoDelContenido(barra: number): number {
  const lateral = document.querySelector(".app-sidebar");
  if (!lateral || !enTira()) return barra;
  const r = lateral.getBoundingClientRect();
  return r.top <= barra + 1 ? Math.max(barra, r.bottom) : barra;
}

/** ¿Hay otro diálogo modal abierto (un menú, un aviso)? Entonces la guía no se abre encima. */
function otroModalAbierto(): boolean {
  return [...document.querySelectorAll('[aria-modal="true"], dialog[open]')].some(
    (el) => !el.closest(".bvt") && seVe(el),
  );
}

/**
 * ¿Llegó el contenido de la página? El esqueleto de `loading.tsx` lleva
 * `aria-busy="true"` dentro de `.app-inner`; la página de verdad, no.
 */
function contenidoLlegado(): boolean {
  const dentro = document.querySelector(".app-inner");
  return !!dentro && dentro.childElementCount > 0 && !dentro.querySelector('[aria-busy="true"]');
}

/**
 * ESPERAR AL RESUMEN (de Shield, `esperarResumen`). El panel es dinámico y
 * tiene `loading.tsx`: la ruta ya es `/dashboard` mientras se ve el esqueleto,
 * y el titular llega después (cientos de milisegundos o varios segundos). Se
 * vigila el documento hasta que el titular SE VE —pedida a mano, basta con que
 * haya llegado la página: un Resumen sin titular (sin sesión) también tiene
 * guía—, se deja un respiro y se arranca. Vencido el tope: pedida a mano,
 * arranca con lo que haya; la primera vez, no (y tampoco se marca como vista:
 * saldrá en la próxima visita).
 */
function esperarResumen(pedida: boolean, senal: AbortSignal): Promise<boolean> {
  return new Promise((resolver) => {
    if (senal.aborted) return resolver(false);
    let hecho = false;
    let respiro: number | undefined;
    const observador = new MutationObserver(() => comprobar());
    const acabar = (listo: boolean) => {
      if (hecho) return;
      hecho = true;
      observador.disconnect();
      window.clearTimeout(plazo);
      if (respiro !== undefined) window.clearTimeout(respiro);
      senal.removeEventListener("abort", alAbortar);
      resolver(listo && !senal.aborted);
    };
    const comprobar = () => {
      if (respiro !== undefined) return;
      if (seVe(document.querySelector(ancla("verdict"))) || (pedida && contenidoLlegado())) {
        respiro = window.setTimeout(() => acabar(true), pedida ? RESPIRO_PEDIDA_MS : RESPIRO_PRIMERA_VEZ_MS);
      }
    };
    const plazo = window.setTimeout(() => acabar(pedida), ESPERA_MAXIMA_MS);
    const alAbortar = () => acabar(false);
    senal.addEventListener("abort", alAbortar);
    // `hidden` y `aria-busy` también: React deja lo que llega por streaming en
    // un `<div hidden>`, y el esqueleto se reconoce por su `aria-busy`.
    observador.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "aria-busy"] });
    comprobar();
  });
}

/**
 * Enseñar un destino del raíl: se desliza SOLO el raíl (`.app-nav`, que tiene
 * su propio scroll: vertical en columna, horizontal en la tira), con aire
 * para que el marco no quede cortado. La página no se mueve.
 */
function revelarEnElRail(el: Element, zona: Zona) {
  const nav = el.closest(".app-nav");
  if (!(nav instanceof HTMLElement)) return;
  const r = el.getBoundingClientRect();
  const n = nav.getBoundingClientRect();
  if (zona === "tira") {
    // 40 px a cada lado: la tira difumina sus bordes (`BordesDeLaTira`).
    if (r.left < n.left + 40) nav.scrollLeft -= n.left + 40 - r.left;
    else if (r.right > n.right - 40) nav.scrollLeft += r.right - (n.right - 40);
  } else {
    if (r.top < n.top + 12) nav.scrollTop -= n.top + 12 - r.top;
    else if (r.bottom > n.bottom - 12) nav.scrollTop += r.bottom - (n.bottom - 12);
  }
}

/* ── El componente ─────────────────────────────────────────────────────── */

type Recorrido = { pasos: PasoResuelto[] };
type Destino = { el: Element; selector: string } | null;
/** Lo que mide el diálogo con un ancho: su alto natural y lo que de él no es cuerpo. */
type Medida = { alto: number; cromo: number };

const mismosPasos = (a: readonly PasoResuelto[], b: readonly PasoResuelto[]) =>
  a.length === b.length && a.every((x, k) => x.id === b[k]?.id && x.destino === b[k]?.destino && x.variante === b[k]?.variante);

export function TourGuide(props: Props) {
  const t = useTranslations("app.tour") as unknown as Traductor;
  const pathname = usePathname();
  const router = useRouter();
  const { guia, rol, ambito } = props;
  const clave = claveDelTour(guia, ambito);

  const [recorrido, setRecorrido] = useState<Recorrido | null>(null);
  const [indice, setIndice] = useState(0);
  const [anuncio, setAnuncio] = useState("");

  const lanzador = useRef<HTMLButtonElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const marco = useRef<HTMLDivElement>(null);
  const dialogo = useRef<HTMLDivElement>(null);
  const cuerpo = useRef<HTMLDivElement>(null);
  const siguiente = useRef<HTMLButtonElement>(null);

  /** ¿Abierta? En una referencia: los manejadores la leen sin esperar a React. */
  const abiertaYa = useRef(false);
  /** Lo que hay que devolver al salir: foco y scroll de la página y del raíl. */
  const previo = useRef<{
    foco: HTMLElement | null;
    x: number;
    y: number;
    nav: { el: HTMLElement; top: number; left: number } | null;
    movida: boolean;
  } | null>(null);
  /** Lo que la guía dejó `inert`, para devolverlo tal cual. */
  const apagados = useRef<Set<Element>>(new Set());
  /** Lo que mide el diálogo por ancho, para no medirlo en cada fotograma. */
  const medidas = useRef<Map<number, Medida>>(new Map());
  const ultimaVentana = useRef<Ventana | null>(null);
  const fotograma = useRef(0);
  /** La espera del Resumen en curso, para cancelarla al salir de él. */
  const control = useRef<AbortController | null>(null);
  /** Cuántas veces ha cambiado de destino el paso en curso sin que cambie la ventana (tope contra un vaivén). */
  const reajustes = useRef({ paso: "", n: 0 });
  /** Sube con cada cambio de ventana: el destino se vuelve a enseñar YA pintado lo nuevo. */
  const [vuelta, setVuelta] = useState(0);

  const abierto = recorrido !== null;
  const pasos = useMemo(() => recorrido?.pasos ?? [], [recorrido]);
  const i = Math.min(indice, Math.max(0, pasos.length - 1));
  const paso = pasos[i] ?? null;
  const textos = useMemo(() => pasos.map((x) => textoDelPaso(t, x, props)), [pasos, t, props]);
  const texto = paso ? (textos[i] ?? null) : null;
  const total = pasos.length;

  /** El destino del paso; si ya no se ve (la ventana cambió), el siguiente de su lista. */
  function destinoDe(x: PasoResuelto | null): Destino {
    if (!x?.destino) return null;
    const el = document.querySelector(x.destino);
    if (el && seVe(el)) return { el, selector: x.destino };
    const otros = pasosDelPlan(guia).find((q) => q.id === x.id)?.destinos ?? [];
    const selector = primerVisible(otros);
    const otro = selector ? document.querySelector(selector) : null;
    return otro && selector ? { el: otro, selector } : null;
  }

  /**
   * Lo que mide el diálogo, con el texto que tiene ahora, a un ancho: su alto
   * sin tope y su cromo (cabecera, título y pie). Deja el estilo como estaba.
   */
  function medir(w: number): Medida {
    const guardada = medidas.current.get(w);
    if (guardada) return guardada;
    const d = dialogo.current;
    const c = cuerpo.current;
    if (!d || !c) return { alto: CROMO, cromo: CROMO };
    const ancho = d.style.width;
    const tope = d.style.maxHeight;
    d.style.width = `${w}px`;
    d.style.maxHeight = "none";
    const alto = Math.ceil(d.getBoundingClientRect().height);
    const medida = { alto, cromo: Math.max(0, alto - c.clientHeight) };
    d.style.width = ancho;
    d.style.maxHeight = tope;
    medidas.current.set(w, medida);
    return medida;
  }

  /** El ancho con el que el diálogo iría bajo un destino del contenido: la hoja en estrecho, el más cómodo si no. */
  const anchoBajoElDestino = (v: Ventana) => (v.ancho <= ANCHO_DE_HOJA ? v.ancho - 2 * MARGEN : ANCHOS[0]);

  /**
   * ¿Cabe este destino con su explicación al lado (`cabeElDestino`)? Los del
   * armazón (barra y raíl) siempre. Con la guía abierta el cromo se mide en el
   * diálogo de verdad; antes de abrirla, se estima.
   */
  function cabeAqui(selector: string): boolean {
    const el = document.querySelector(selector);
    if (!el || zonaDe(el) !== "contenido") return true;
    const ventana = ventanaActual();
    const cromo = abiertaYa.current && dialogo.current ? medir(anchoBajoElDestino(ventana)).cromo : CROMO;
    const raiz = document.scrollingElement ?? document.documentElement;
    return cabeElDestino({
      destino: cajaDe(el.getBoundingClientRect()),
      ventana,
      techo: techoDelContenido(bordeDeLaBarra()),
      cromo,
      // Lo que la página aún puede bajar: un destino al final no sube más.
      restante: Math.max(0, raiz.scrollHeight - ventana.alto - window.scrollY),
    });
  }

  /** Los pasos de esta guía con lo que se ve y cabe AHORA. */
  function resolver(): PasoResuelto[] {
    return pasosDelRecorrido(guia, rol, (s) => primerVisible(s), undefined, cabeAqui);
  }

  /** Cambia los pasos si son otros, conservando el paso en curso. ¿Cambiaron? */
  function aplicar(nuevos: PasoResuelto[]): boolean {
    const v = vivo.current;
    if (nuevos.length === 0 || mismosPasos(v.pasos, nuevos)) return false;
    const id = v.paso?.id;
    setRecorrido({ pasos: nuevos });
    setIndice(Math.max(0, nuevos.findIndex((x) => x.id === id)));
    return true;
  }

  /** Colocar el marco y el diálogo con lo que se ve AHORA. */
  function colocar() {
    const d = dialogo.current;
    const m = marco.current;
    const r = raiz.current;
    const c = cuerpo.current;
    if (!d || !m || !r || !c) return;
    const destino = destinoDe(vivo.current.paso);
    const ventana = ventanaActual();
    const barra = bordeDeLaBarra();

    let caja: Caja | null = null;
    let techoDelDialogo = barra;
    let orden: Lado[] | undefined;
    if (destino) {
      const zona = zonaDe(destino.el);
      const techoDelMarco = zona === "barra" ? 0 : zona === "contenido" ? techoDelContenido(barra) : barra;
      const nav = zona === "columna" || zona === "tira" ? destino.el.closest(".app-nav") : null;
      caja = marcoDelDestino(
        cajaDe(destino.el.getBoundingClientRect()),
        ventana,
        techoDelMarco,
        nav ? cajaDe(nav.getBoundingClientRect()) : null,
      );
      // Un destino del contenido no se tapa con la tira del raíl ni con el diálogo.
      if (zona === "contenido") techoDelDialogo = techoDelMarco;
      // En la tira (≤860 px) el diálogo va debajo, no tapando el resto de la tira.
      if (zona === "tira") orden = ["abajo", "derecha", "izquierda", "arriba"];
    }
    r.dataset.bvtObjetivo = destino?.selector ?? "";

    const col = colocarDialogo({
      marco: caja,
      ventana,
      techo: techoDelDialogo,
      natural: (w) => medir(w).alto,
      cromo: (w) => medir(w).cromo,
      orden,
    });

    d.style.width = `${col.ancho}px`;
    d.style.maxHeight = `${col.altoMax}px`;
    d.style.top = `${col.top}px`;
    d.style.left = `${col.left}px`;
    d.dataset.modo = col.modo;
    if (col.lado && col.flecha !== undefined) {
      d.dataset.lado = col.lado;
      d.style.setProperty("--bvt-flecha", `${Math.round(col.flecha)}px`);
    } else delete d.dataset.lado;

    if (col.marco) {
      m.style.top = `${Math.round(col.marco.top)}px`;
      m.style.left = `${Math.round(col.marco.left)}px`;
      m.style.width = `${Math.round(col.marco.right - col.marco.left)}px`;
      m.style.height = `${Math.round(col.marco.bottom - col.marco.top)}px`;
      m.dataset.visible = "";
      r.classList.remove("bvt-sin-marco");
    } else {
      delete m.dataset.visible;
      r.classList.add("bvt-sin-marco");
    }

    // ¿Queda texto por leer? El difuminado de abajo lo dice, y el cuerpo
    // entra en el orden de Tab para poder deslizarlo con el teclado.
    const desborda = c.scrollHeight > c.clientHeight + 1;
    c.classList.toggle("bvt-mas", desborda && c.scrollHeight - c.scrollTop - c.clientHeight > 2);
    if (desborda) c.setAttribute("tabindex", "0");
    else c.removeAttribute("tabindex");
  }

  /** En el fotograma siguiente, una sola vez aunque lo pidan diez cosas. */
  function programar() {
    if (fotograma.current) return;
    fotograma.current = requestAnimationFrame(() => {
      fotograma.current = 0;
      vivo.current.colocar();
    });
  }

  /**
   * Que el destino se vea: se mueve el raíl, o la página (una vez por paso y
   * otra si cambia la ventana). Un destino del contenido queda ENTERO por
   * encima del diálogo que irá debajo (la hoja en el móvil): se reserva su alto
   * natural, y si no cabe así se sube hasta 16 px bajo el techo.
   */
  function revelar(destino: Destino, alInstante = false) {
    if (!destino) return;
    const zona = zonaDe(destino.el);
    if (zona === "barra") return;
    if (zona === "columna" || zona === "tira") {
      revelarEnElRail(destino.el, zona);
      return;
    }
    const ventana = ventanaActual();
    const y = desplazamientoParaVer(
      cajaDe(destino.el.getBoundingClientRect()),
      ventana,
      techoDelContenido(bordeDeLaBarra()),
      reservaParaElDialogo(medir(anchoBajoElDestino(ventana)).alto),
      window.scrollY,
    );
    if (y === null || Math.abs(y - window.scrollY) < 1) return;
    if (previo.current) previo.current.movida = true;
    window.scrollTo({ top: y, behavior: reducido() || alInstante ? "instant" : "smooth" });
  }

  /** Abre la guía. ¿Se abrió? */
  function iniciar(): boolean {
    if (abiertaYa.current || otroModalAbierto()) return false;
    const resueltos = resolver();
    if (resueltos.length === 0) return false;
    const nav = document.querySelector(".app-nav");
    previo.current = {
      foco: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      x: window.scrollX,
      y: window.scrollY,
      nav: nav instanceof HTMLElement ? { el: nav, top: nav.scrollTop, left: nav.scrollLeft } : null,
      movida: false,
    };
    marcarTour(almacenLocal(), clave, "seen");
    abiertaYa.current = true;
    medidas.current.clear();
    reajustes.current = { paso: "", n: 0 };
    ultimaVentana.current = ventanaActual();
    setIndice(0);
    setRecorrido({ pasos: resueltos });
    return true;
  }

  /**
   * Esperar al Resumen (cancelable) y abrir. La petición desde otra ruta se
   * consume AL ABRIR, no al llegar: si el Resumen tarda, sigue pendiente.
   */
  function arrancar(pedida: boolean) {
    control.current?.abort();
    const ctl = new AbortController();
    control.current = ctl;
    void esperarResumen(pedida, ctl.signal).then((listo) => {
      if (!listo || ctl.signal.aborted) return;
      if (!vivo.current.iniciar()) return;
      try {
        window.sessionStorage.removeItem(PENDIENTE);
      } catch {
        /* sin almacén no había nada que quitar */
      }
    });
  }

  function devolverPagina() {
    for (const el of apagados.current) {
      el.removeAttribute("inert");
      el.removeAttribute("aria-hidden");
    }
    apagados.current.clear();
  }

  function cerrar(como: EstadoDelTour, devolverScroll = true) {
    if (!abiertaYa.current) return;
    abiertaYa.current = false;
    marcarTour(almacenLocal(), clave, como);
    devolverPagina();
    const p = previo.current;
    previo.current = null;
    setRecorrido(null);
    setAnuncio("");
    if (p && devolverScroll) {
      if (p.movida) window.scrollTo({ top: p.y, left: p.x, behavior: "instant" });
      if (p.nav && document.contains(p.nav.el)) {
        p.nav.el.scrollTop = p.nav.top;
        p.nav.el.scrollLeft = p.nav.left;
      }
    }
    // Al botón «Ver tour» si se abrió sola (el foco estaba en <body>): así se sabe dónde retomarla.
    const foco = p?.foco && p.foco !== document.body && document.contains(p.foco) ? p.foco : lanzador.current;
    // En el fotograma siguiente: con el `inert` recién quitado aún no se deja enfocar.
    requestAnimationFrame(() => foco?.focus({ preventScroll: true }));
  }

  function adelante() {
    const { i: actual, total: n } = vivo.current;
    if (actual >= n - 1) cerrar("finished");
    else setIndice(actual + 1);
  }

  function atras() {
    const { i: actual } = vivo.current;
    if (actual > 0) setIndice(actual - 1);
  }

  /** «Ver tour»: en el Resumen arranca (en cuanto su titular está); desde otra ruta, va al Resumen y arranca allí. */
  function pedir() {
    if (pathname === "/dashboard") {
      arrancar(true);
      return;
    }
    try {
      window.sessionStorage.setItem(PENDIENTE, "1");
    } catch {
      /* sin almacén: se navega igual y la guía se pide de nuevo desde el Resumen */
    }
    router.push("/dashboard");
  }

  // Lo último de cada render, para los manejadores registrados una sola vez.
  const vivo = useRef({ pasos, paso, texto, i, total, colocar, programar, revelar, destinoDe, cerrar, adelante, atras, iniciar, arrancar, resolver, aplicar, t });
  vivo.current = { pasos, paso, texto, i, total, colocar, programar, revelar, destinoDe, cerrar, adelante, atras, iniciar, arrancar, resolver, aplicar, t };

  /* ── Efectos ──────────────────────────────────────────────────────────── */

  // Al llegar al Resumen: la guía pedida desde otra ruta, o la de la primera
  // vez de ESTE plan, en cuanto el titular está (`esperarResumen`). Salir del
  // Resumen antes de que arranque la cancela, y una petición que no llegó a
  // arrancar ya no vale.
  useEffect(() => {
    if (pathname !== "/dashboard") {
      try {
        window.sessionStorage.removeItem(PENDIENTE);
      } catch {
        /* sin almacén no había nada que quitar */
      }
      return;
    }
    let pendiente = false;
    try {
      pendiente = window.sessionStorage.getItem(PENDIENTE) === "1";
    } catch {
      pendiente = false;
    }
    if (!pendiente && tourVisto(almacenLocal(), clave)) return;
    vivo.current.arrancar(pendiente);
    return () => control.current?.abort();
  }, [pathname, clave]);

  // Cambiar de ruta con la guía abierta la cierra (sus destinos ya no están),
  // y desmontar (salir del panel) no deja nada `inert`.
  useEffect(() => {
    const quitados = apagados.current;
    return () => {
      control.current?.abort();
      if (abiertaYa.current) vivo.current.cerrar("skipped", false);
      for (const el of quitados) {
        el.removeAttribute("inert");
        el.removeAttribute("aria-hidden");
      }
      quitados.clear();
    };
  }, [pathname]);

  // CADA PASO: comprobar su destino, enseñarlo, colocar ANTES de pintar, foco
  // y anuncio.
  const clavePaso = abierto && paso ? `${i}:${paso.id}:${paso.destino ?? ""}:${paso.variante ?? ""}:${total}` : "";
  useLayoutEffect(() => {
    if (!clavePaso) return;
    const v = vivo.current;
    const d = dialogo.current;
    const r = raiz.current;
    if (!d || !r || !v.paso || !v.texto) return;
    medidas.current.clear();
    delete d.dataset.listo;
    // ¿Cabe su destino con el diálogo de ESTE paso, ya medido? Si no (o si
    // ahora cabe el que antes no cabía), React vuelve a pintar el paso con el
    // otro destino antes de que se vea nada, y este efecto vuelve a correr
    // (su clave lleva el destino y la variante). Si solo cambian OTROS pasos,
    // se aplican y este sigue: su clave no cambia y el efecto no volvería.
    const delPaso = `${v.i}:${v.paso.id}`;
    if (reajustes.current.paso !== delPaso) reajustes.current = { paso: delPaso, n: 0 };
    if (reajustes.current.n < 2) {
      const nuevos = v.resolver();
      const este = nuevos[v.i];
      const cambiaEste =
        nuevos.length !== v.total || este?.id !== v.paso.id || este.destino !== v.paso.destino || este.variante !== v.paso.variante;
      if (v.aplicar(nuevos) && cambiaEste) {
        reajustes.current.n++;
        return;
      }
    }
    if (v.i > 0 && !reducido()) r.classList.add("bvt-desliza");
    v.revelar(v.destinoDe(v.paso));
    v.colocar();
    const listo = requestAnimationFrame(() => {
      d.dataset.listo = "";
      vivo.current.colocar();
    });
    const quieto = window.setTimeout(() => r.classList.remove("bvt-desliza"), 420);
    if (cuerpo.current) cuerpo.current.scrollTop = 0;
    siguiente.current?.focus({ preventScroll: true });
    setAnuncio(`${v.t("step", { n: v.i + 1, total: v.total })}. ${v.texto.titulo}`);
    return () => {
      cancelAnimationFrame(listo);
      window.clearTimeout(quieto);
    };
  }, [clavePaso]);

  // Otro texto en el mismo paso (otra variante tras cambiar la ventana): otra medida.
  useLayoutEffect(() => {
    if (!texto) return;
    medidas.current.clear();
    vivo.current.programar();
  }, [texto]);

  // OTRA VENTANA: el destino se vuelve a enseñar con lo nuevo YA pintado (el
  // texto de otra variante, la tira del raíl que aparece), no desde el aviso
  // de cambio de tamaño, que aún ve la maqueta vieja.
  useLayoutEffect(() => {
    if (!vuelta || !abiertaYa.current) return;
    const v = vivo.current;
    medidas.current.clear();
    v.revelar(v.destinoDe(v.paso), true);
    v.colocar();
  }, [vuelta]);

  // MIENTRAS ESTÁ ABIERTA: la página apagada, y todo lo que puede mover algo
  // vuelve a colocar el marco y el diálogo.
  useEffect(() => {
    if (!abierto) return;
    const r = raiz.current;

    // La página, `inert` y oculta a los lectores: solo existe el diálogo. Lo
    // que se añada a <body> mientras tanto (un aviso), también.
    const apagar = (el: Element) => {
      if (!r || el === r || el.contains(r) || el.tagName === "SCRIPT" || el.hasAttribute("inert")) return;
      el.setAttribute("inert", "");
      el.setAttribute("aria-hidden", "true");
      apagados.current.add(el);
    };
    for (const el of [...document.body.children]) apagar(el);
    const vigia = new MutationObserver((cambios) => {
      for (const c of cambios) for (const nodo of c.addedNodes) if (nodo instanceof Element) apagar(nodo);
    });
    vigia.observe(document.body, { childList: true });

    const alDesplazar = () => vivo.current.programar();
    const alCambiarDeTamano = () => {
      medidas.current.clear();
      const ahora = ventanaActual();
      const antes = ultimaVentana.current;
      ultimaVentana.current = ahora;
      const v = vivo.current;
      // Lo que se ve y lo que cabe puede ser otro (la tarjeta de puesta en
      // marcha se va a ≤860 px; el titular deja de caber junto a su texto): se
      // vuelven a elegir los destinos y se conserva el paso en curso. Y el
      // destino se vuelve a enseñar cuando eso ya esté pintado (`vuelta`).
      reajustes.current.n = 0;
      const otros = v.aplicar(v.resolver());
      if (otros || (antes && cambioDeVentana(antes, ahora))) setVuelta((n) => n + 1);
      v.programar();
    };
    const alCargarFuentes = () => {
      medidas.current.clear();
      vivo.current.programar();
    };

    // La página no se desliza: la rueda y el dedo solo mueven el texto del
    // diálogo cuando tiene más de lo que cabe. El zoom, sí: el pellizco en un
    // móvil (dos dedos) y, en el ordenador, Ctrl/⌘ + rueda, que es también
    // como llega el pellizco del trackpad.
    const deslizable = (objetivo: EventTarget | null) => {
      const c = cuerpo.current;
      return !!c && objetivo instanceof Node && c.contains(objetivo) && c.scrollHeight > c.clientHeight + 1;
    };
    const alRodar = (e: Event) => {
      if (typeof TouchEvent !== "undefined" && e instanceof TouchEvent && e.touches.length > 1) return;
      if (e instanceof WheelEvent && (e.ctrlKey || e.metaKey)) return;
      if (!deslizable(e.target)) e.preventDefault();
    };

    const alTeclear = (e: KeyboardEvent) => {
      const d = dialogo.current;
      if (!d) return;
      const v = vivo.current;
      const dentro = e.target instanceof Node && d.contains(e.target);
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        v.cerrar("skipped");
        return;
      }
      if (e.key === "Tab") {
        const focos = [...d.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]')].filter(
          (x) => x.getClientRects().length > 0,
        );
        if (focos.length === 0) return;
        const primero = focos[0]!;
        const ultimo = focos[focos.length - 1]!;
        const activo = document.activeElement;
        if (!dentro || activo === d) {
          e.preventDefault();
          (e.shiftKey ? ultimo : primero).focus({ preventScroll: true });
        } else if (!e.shiftKey && activo === ultimo) {
          e.preventDefault();
          primero.focus({ preventScroll: true });
        } else if (e.shiftKey && activo === primero) {
          e.preventDefault();
          ultimo.focus({ preventScroll: true });
        }
        return;
      }
      if (!dentro) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        // En el último paso, nada: cerrar es «Terminar» o Esc, nunca una flecha de más.
        if (v.i < v.total - 1) v.adelante();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        v.atras();
      } else if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(e.key) && !deslizable(e.target)) {
        // Con el foco en un botón, estas teclas moverían la página.
        e.preventDefault();
      }
    };

    // El destino puede moverse sin scroll (datos que llegan, una tarjeta que
    // se pliega): un vistazo cada 250 ms, y el observador de tamaños para lo
    // inmediato.
    let firmaPrevia = "";
    const vistazo = window.setInterval(() => {
      const destino = vivo.current.destinoDe(vivo.current.paso);
      const rr = destino?.el.getBoundingClientRect();
      const firma = rr ? `${rr.top}|${rr.left}|${rr.width}|${rr.height}` : "";
      if (firma !== firmaPrevia) {
        firmaPrevia = firma;
        vivo.current.programar();
      }
    }, 250);
    const tamanos = new ResizeObserver(() => vivo.current.programar());
    tamanos.observe(document.body);

    window.addEventListener("scroll", alDesplazar, { capture: true, passive: true });
    window.addEventListener("resize", alCambiarDeTamano);
    window.visualViewport?.addEventListener("resize", alDesplazar);
    window.addEventListener("wheel", alRodar, { capture: true, passive: false });
    window.addEventListener("touchmove", alRodar, { capture: true, passive: false });
    document.addEventListener("keydown", alTeclear, true);
    const fuentes = typeof document.fonts === "undefined" ? null : document.fonts;
    fuentes?.addEventListener("loadingdone", alCargarFuentes);
    void fuentes?.ready.then(alCargarFuentes);

    return () => {
      vigia.disconnect();
      tamanos.disconnect();
      window.clearInterval(vistazo);
      if (fotograma.current) cancelAnimationFrame(fotograma.current);
      fotograma.current = 0;
      window.removeEventListener("scroll", alDesplazar, { capture: true });
      window.removeEventListener("resize", alCambiarDeTamano);
      window.visualViewport?.removeEventListener("resize", alDesplazar);
      window.removeEventListener("wheel", alRodar, { capture: true });
      window.removeEventListener("touchmove", alRodar, { capture: true });
      document.removeEventListener("keydown", alTeclear, true);
      fuentes?.removeEventListener("loadingdone", alCargarFuentes);
    };
  }, [abierto]);

  const ultimoPaso = i >= total - 1;

  return (
    <>
      <button ref={lanzador} type="button" className="app-tour" data-tour="tour-launch" onClick={pedir} title={t("openHint")}>
        <span className="app-tour-ic" aria-hidden>
          <TourIcon />
        </span>
        <span className="app-tour-label">{t("open")}</span>
      </button>
      {abierto && paso && texto
        ? createPortal(
            // `data-bvt-*`: qué paso es y a qué apunta, para la prueba de
            // encaje (`pruebas/tour-encaje.mjs`) y para depurar a ojo.
            <div ref={raiz} className="bvt" data-bvt-paso={paso.id} data-bvt-indice={i} data-bvt-total={total}>
              <div className="bvt-capa" aria-hidden />
              <div ref={marco} className="bvt-marco" aria-hidden />
              <div
                ref={dialogo}
                className="bvt-dialogo"
                role="dialog"
                aria-modal="true"
                aria-labelledby="bvt-titulo"
                aria-describedby="bvt-cuerpo"
                tabIndex={-1}
              >
                <span className="bvt-flecha" aria-hidden />
                <div className="bvt-cabecera">
                  <p className="bvt-cuenta">{t("step", { n: i + 1, total })}</p>
                  <button type="button" className="bvt-cerrar" aria-label={t("close")} title={t("close")} onClick={() => cerrar("skipped")}>
                    <CloseIcon />
                  </button>
                </div>
                <h2 id="bvt-titulo" className="bvt-titulo">
                  {texto.titulo}
                </h2>
                <div
                  id="bvt-cuerpo"
                  ref={cuerpo}
                  className="bvt-cuerpo"
                  onScroll={(e) => {
                    const c = e.currentTarget;
                    c.classList.toggle("bvt-mas", c.scrollHeight - c.scrollTop - c.clientHeight > 2);
                  }}
                >
                  {texto.parrafos.map((p, k) => (
                    <p key={k}>{p}</p>
                  ))}
                </div>
                <div className="bvt-pie">
                  <span className="bvt-puntos" aria-hidden>
                    {pasos.map((x, k) => (
                      <span key={`${x.id}-${k}`} className={k === i ? "on" : undefined} />
                    ))}
                  </span>
                  <span className="bvt-botones">
                    {i > 0 ? (
                      <button type="button" className="bvt-boton" onClick={atras}>
                        {t("prev")}
                      </button>
                    ) : null}
                    <button ref={siguiente} type="button" className="bvt-boton bvt-primario" onClick={adelante}>
                      {ultimoPaso ? t("finish") : t("next")}
                    </button>
                  </span>
                </div>
              </div>
              <p className="bvt-anuncio" role="status" aria-live="polite">
                {anuncio}
              </p>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
