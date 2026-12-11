#!/usr/bin/env node
/**
 * EL ACCESO CABE EN CADA PANTALLA (propuesta «castillo», 10-12-2026).
 *
 * Comprobación A MANO, no en CI (regla del CEO: «sin aumentar costes»; ni un
 * trabajo nuevo, ni un cron, ni un servicio de pago). Abre Chrome sin ventana
 * por el protocolo de depuración (CDP, con el WebSocket que trae Node 22+; sin
 * instalar nada) contra un `next start` local y mide las pantallas de acceso
 * en 198 tamaños:
 *
 *   /{l}/login, su vista «¿La olvidaste?» (un clic en su botón), /{l}/signup,
 *   el alta con un plan elegido (con el aviso del plan):
 *   /{l}/signup?next=/{l}/dashboard?plan=pro («Elegir Pro»), …plan=equipo
 *   («Elegir Team») y los dos al año (…&period=yearly, que hoy las tarjetas
 *   no mandan), y /{l}/reset-password; l = es, en y de (el idioma más
 *   largo). Con
 *   --host=app, también /login con los cuatro avisos que pinta el servidor
 *   antes del formulario: ?error=enlace_usado (quien vuelve de un enlace del
 *   correo, a menudo su primera visita) y ?error=x (el error corto), solo en
 *   el estado normal; y la vuelta de Stripe, ?next=…/dashboard/account?
 *   checkout=success y …=cancelled.
 *   Estados: normal y con un aviso de 60 px dentro del formulario (un error
 *   del navegador, como el de una contraseña mal escrita).
 *   Anchos 320 … 2560 × altos 568 … 1440 (los 198, sin saltar ninguno), con
 *   ratón; y con pantalla táctil (pointer: coarse) en los anchos ≤ 1024.
 *
 * QUÉ SE EXIGE en cada tamaño (las once reglas de la especificación, la de
 * la línea de propiedad en todos los hosts y, con --host=app, las dos de las
 * cookies):
 *   1. Nada de desplazamiento lateral (scrollWidth ≤ ancho).
 *   2. Ninguna caja ni línea de texto se sale por los lados.
 *   3. Nada visible se sale de un antepasado con overflow hidden/clip.
 *   4. Ningún texto visible en la ventana por debajo de 14 px; campos ≥ 16 px.
 *   5. Alto ≥ 640: titular, campos, botón y línea legal dentro de la ventana.
 *      Alto 568: el botón.
 *   6. Cada imagen visible: cargada, con su proporción (±1 %), opaca, sin
 *      filtro ni máscara, sin nada encima (9 puntos) y nunca cortada por el
 *      borde de abajo.
 *   7. Ancho ≥ 1024 y ≥ 1,2 × alto: la plancha entera dentro de la ventana y
 *      de al menos 430 px. Ancho ≥ 430 y alto ≥ 640: sin desplazamiento
 *      vertical en entrar, olvido, contraseña nueva y alta sin plan.
 *   8. La ventana del CEO, 1288 × 641, es y en: ninguna pantalla se desplaza,
 *      la tarjeta del alta acaba a ≤ 610 px y la plancha mide ≥ 640 px.
 *   9. Ningún par de bloques de texto o controles se pisa más de 2 × 3 px.
 *  10. La cabecera acaba a ≤ 84 px, y no hay ni la barra pública ni la banda
 *      del anuncio.
 *  11. La escena enseña lo que cabe: con hueco para la tira de personajes
 *      (≥ 92 × 240 px), algo de ella se ve; en una columna, con hueco para la
 *      plancha (≥ 260 × 560 px), la plancha. (Una consulta de contenedor mal
 *      evaluada la dejaba vacía sin romper ninguna de las otras diez.)
 *  12. Con --host=app, en entrar, olvido, las altas y entrar con un aviso
 *      del servidor, en los dos estados: el aviso de cookies se ve; entero en
 *      la ventana donde la página no se desplaza (ancho ≥ 430 y alto ≥ 640) y
 *      en dos columnas; al cargar, en todos los tamaños, también donde la
 *      página se desplaza, nunca entero bajo el borde: asoman como poco
 *      ASOMA_12 px de él (lo medido el 11-12-2026: 29 px en el alta con
 *      Team anual y la oferta, es, a 320 × 568; sin la oferta, 45, en el
 *      alta sin plan, en, a 320 × 568 con el dedo; menos 1 por redondeo; por
 *      debajo de 568 px de alto, un píxel menos por cada uno de ventana);
 *      nunca fijo ni pegajoso (ni él ni lo que lo contiene); con letra
 *      ≥ 14 px aunque quede bajo el borde; «Aceptar» y «Rechazar», los dos y
 *      con la misma cara (tamaño ±1 px, letra, color y fondo); y el enlace a
 *      privacidad. Una sola excepción, a propósito (acceso.css): con el aviso
 *      de 60 px (un error del navegador, que llega cuando ya se ha visto el
 *      de cookies), en una columna, el de cookies le cede su sitio. Con el
 *      error del servidor no lo cede nunca. Y nada tapa el formulario: en el
 *      centro del botón y del primer campo está el botón y el campo (ni velo
 *      ni bloqueo).
 *  13. Con --host=app, en todas las pantallas con el aviso de cookies
 *      (entrar, olvido, las altas y entrar con un aviso del servidor), en
 *      los dos estados y en todos los tamaños: el aviso y «Ajustes de
 *      cookies» no añaden desplazamiento. La página se desplaza como mucho
 *      1 px más que ella misma sin ellos (sin el aviso, sin «Ajustes de
 *      cookies» y sin la marca del host, como en cualquier otro host: se mide
 *      en el mismo instante, sin pintar). EXCEPCIONES, donde no se puede
 *      evitar: en una columna baja, las altas con un plan (Pro o Team) y
 *      entrar con un aviso del servidor no caben con el aviso ni retirando
 *      todo lo que se puede retirar (acceso.css; nunca el plan, su precio, su
 *      letra pequeña con la oferta, el aviso del servidor, los campos, el
 *      botón ni la línea legal). Ahí cada medida tiene su TOPE (TOPES_13 y
 *      TOPES_13_OFERTA, más abajo) y el script FALLA si se pasa. Los topes
 *      son lo medido el 11-12-2026 con la hoja de esta rama, medida a medida
 *      (px de más sobre la misma página sin el aviso; peor caso de es, en y
 *      de). Medidas que se desplazan por el aviso en el estado normal (con
 *      el aviso de 60 px, ninguna), de las 924 de cada pantalla (198
 *      tamaños con ratón y 110 con el dedo, por 3 idiomas), y cuánto como
 *      mucho; todas en una columna y en 320 o 360 de ancho (el error del
 *      servidor, también a 600, 768 y 820 × 568 con el dedo):
 *        sin la oferta (TOPES_13)
 *          alta con Pro, con Team y los dos anuales: 10 de 924 cada una;
 *            hasta 17 px con ratón y 21 con el dedo (320 × 568)
 *          ?error=enlace_usado: 13 de 924; hasta 6 px con ratón (320 × 568)
 *            y 13 con el dedo (de, 600, 768 y 820 × 568)
 *          ?error=x: 3 de 924; hasta 6 px con ratón y 10 con el dedo
 *            (320 × 568)
 *          checkout=success y checkout=cancelled: 0 de 924
 *        con la oferta (TOPES_13_OFERTA)
 *          alta con Pro, con Team y los dos anuales: 10 de 924 cada una;
 *            hasta 16 px con ratón y 20 con el dedo (320 × 568)
 *      Entrar, olvido y el alta sin plan: tope 0 en todos los tamaños de la
 *      rejilla.
 *  14. En TODOS los hosts y pantallas, en todos los tamaños y estados, la
 *      línea de propiedad del pie («UnTwice es software propiedad de BiVelio
 *      Inc, EIN 35-2973094»; texto legal, CEO 08-12-2026): está, se ve (ni
 *      `display: none`, ni `visibility: hidden`, ni transparente, ni sin
 *      tamaño), con el dueño y el EIN, letra ≥ 14 px y dentro de la página.
 *      Donde la página se desplaza puede quedar bajo el borde, nunca oculta.
 * Y, aparte, a 1288 × 641 y 390 × 844: contraste de texto ≥ 4,5:1 (3:1 si es
 * grande), borde de los campos y anillo de foco ≥ 3:1, y cada parada del
 * tabulador con indicador visible y dentro de la ventana.
 *
 * CONTROLES NEGATIVOS: antes de dar nada por bueno, el mismo script estropea
 * la página a propósito (texto de 12 px, tarjeta de 1400 px, la plancha
 * recortada a 4:3, un velo encima de la plancha, el botón 300 px más abajo,
 * la banda del anuncio otra vez y la escena vacía; y con --host=app, el aviso
 * de cookies escondido, fijo sobre el formulario o con «Aceptar» más grande
 * que «Rechazar», un velo transparente sobre el formulario, el alta en una
 * columna sin la marca del host, que deja la tarjeta sin compactar, el aviso
 * de cookies 200 px más alto en una columna, el aviso de cookies escondido
 * con el error del servidor, el aviso entero bajo el borde al cargar o
 * asomando 2 px menos que ASOMA_12, y en las altas con plan, el aviso 3 px
 * por encima del tope de su medida, con ratón y con el dedo; y en todos
 * los hosts, la línea de propiedad escondida o invisible) y cada estropicio
 * TIENE que saltar. Si alguno no salta, el resultado no vale y sale con
 * error.
 *
 * SOLO GET. Un filtro de peticiones rechaza cualquier método que no sea GET o
 * HEAD (no se envía ningún formulario, no se crea ninguna cuenta). El arte se
 * pide a https://untwice.com (GET) desde Node y se le sirve a Chrome; nunca se
 * copia al repositorio. Un vigilante mata Chrome si algo se cuelga.
 *
 * USO (desde apps/web). Dos pasadas, porque las altas con plan no miden lo
 * mismo con la oferta Black Friday que sin ella, y la oferta la escribe el
 * servidor al generar la página (ISR), con la variable del build:
 *
 *   1) Sin oferta (sin variables: CI construye igual), todas las pantallas:
 *        npx next build
 *        npx next start -p 3917 &        # sin claves: el acceso se pinta sin Supabase
 *        node scripts/acceso-encaje.mjs --base=http://localhost:3917
 *        node scripts/acceso-encaje.mjs --base=http://localhost:3917 --host=app
 *
 *   2) Con la oferta, mientras esté en plazo (hasta el 31-12-2026, 23:59 de
 *      Madrid), solo las cuatro altas con plan. La variable lleva el valor ficticio de
 *      las pruebas (planes-con-oferta.test.ts), no un secreto: basta con que
 *      exista para que la página pinte el distintivo, el precio rebajado y su
 *      letra pequeña, como hoy en producción.
 *        STRIPE_PROMO_BLACK_FRIDAY=promo_1BlackFriday85 npx next build
 *        STRIPE_PROMO_BLACK_FRIDAY=promo_1BlackFriday85 npx next start -p 3917 &
 *        node scripts/acceso-encaje.mjs --base=http://localhost:3917 --oferta
 *        node scripts/acceso-encaje.mjs --base=http://localhost:3917 --oferta --host=app
 *      Con `--oferta`, si el aviso del plan sale sin el distintivo (un build
 *      sin la variable, o la oferta ya pasó), el script falla en vez de medir
 *      otra cosa. Pasada la oferta, este paso sobra.
 *
 * Opciones:
 *   --base=URL        el servidor (por defecto http://localhost:3000)
 *   --host=app        sirve la app como app.untwice.com (Chrome resuelve ese
 *                     nombre al servidor local): el aviso de cookies y
 *                     «Ajustes de cookies» al pie, como en producción
 *   --oferta          solo las altas con plan, y exige la oferta (ver arriba)
 *   --noche           con el sistema en modo oscuro: las pantallas salen en el
 *                     modo noche (11-12-2026; acceso/tema.ts), y se mide lo
 *                     mismo, también el contraste y el foco. Sin ella, de día
 *   --pantallas=A,B   solo esas (login, olvido, alta, alta-pro, alta-equipo,
 *                     alta-pro-anual, alta-equipo-anual, nueva y, con
 *                     --host=app, error, error-corto, pago-hecho y
 *                     pago-cancelado)
 *   --rapido          solo 1288×641, 390×844, 320×568 y 1440×900 (para iterar)
 *   --anchos=A,B --altos=C,D
 *                     otros anchos o altos en vez de los de siempre (para mirar
 *                     entre dos medidos, junto a un umbral de la hoja)
 *   --sin-a11y        sin la pasada de contraste y foco
 *   --sin-controles   sin los controles negativos (el resultado no es válido)
 *   --paralelo=N      pestañas a la vez (por defecto 4)
 *   --json=FICHERO    el detalle de cada medida, en JSON
 *   --capturas=DIR    además, fotos de es (cada pantalla a 1288×641, 1440×900,
 *                     390×844, 768×1024 y 320×568) y de en a 1288×641. LLEVAN
 *                     EL ARTE de untwice.com, que es propietario: DIR tiene que
 *                     estar FUERA del repositorio (que es público), por ejemplo
 *                     en $TMPDIR. Dentro, el script se niega.
 *
 * Chrome: el de macOS (/Applications/Google Chrome.app). En otro sitio o en
 * otro sistema, su ruta en la variable CHROME (CHROME=/usr/bin/google-chrome).
 *
 * Sale con 0 si todo cumple y cada control negativo salta; con 1 si no.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ── Opciones ────────────────────────────────────────────────────────────────
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, "").split("=");
    return [k, v.length ? v.join("=") : true];
  }),
);
const BASE = new URL(typeof args.base === "string" ? args.base : "http://localhost:3000");
const COMO_APP = args.host === "app";
const OFERTA = !!args.oferta;
const RAPIDO = !!args.rapido;
const NOCHE = !!args.noche;
const PARALELO = Math.max(1, Number(args.paralelo) || 4);
const ORIGEN = COMO_APP ? `http://app.untwice.com` : BASE.origin;
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const VIGIA_MS = Number(process.env.VIGIA_MS) || 60 * 60 * 1000;

const lista = (v, def) => (typeof v === "string" ? v.split(",").map(Number).filter((n) => n > 0) : def);
const ANCHOS = lista(args.anchos, [320, 360, 375, 390, 414, 430, 600, 768, 820, 1024, 1280, 1288, 1366, 1440, 1536, 1728, 1920, 2560]);
const ALTOS = lista(args.altos, [568, 641, 667, 700, 740, 768, 800, 900, 1024, 1117, 1440]);
const RAPIDOS = [[1288, 641], [390, 844], [320, 568], [1440, 900]];
const TAMANOS = RAPIDO ? RAPIDOS : ANCHOS.flatMap((w) => ALTOS.map((h) => [w, h]));
const IDIOMAS = ["es", "en", "de"];
const TODAS = ["login", "olvido", "alta", "alta-pro", "alta-equipo", "alta-pro-anual", "alta-equipo-anual", "nueva", "error", "error-corto", "pago-hecho", "pago-cancelado"];
/** Las altas con un plan elegido (el aviso del plan): Pro y Team («Elegir Team»), al mes y al año (`period=yearly`, que hoy las tarjetas no mandan). */
const CON_PLAN = new Set(["alta-pro", "alta-equipo", "alta-pro-anual", "alta-equipo-anual"]);
/** Las variantes de /login con un aviso del servidor: solo con --host=app (sin el aviso de cookies no aportan nada). */
const CON_AVISO_DEL_SERVIDOR = new Set(["error", "error-corto", "pago-hecho", "pago-cancelado"]);
/** Las que ya traen su error: solo en el estado normal. */
const CON_SU_ERROR = new Set(["error", "error-corto"]);
/** Sin --pantallas: las de siempre (con las cuatro altas con plan) y, con --host=app, las cuatro con un aviso del servidor; con --oferta, solo las altas con plan. */
const PANTALLAS = typeof args.pantallas === "string" ? args.pantallas.split(",").filter((p) => TODAS.includes(p)) : OFERTA ? [...CON_PLAN] : TODAS.filter((p) => COMO_APP || !CON_AVISO_DEL_SERVIDOR.has(p));
if (!PANTALLAS.length) {
  console.error(`--pantallas: ninguna de ${TODAS.join(", ")}`);
  process.exit(2);
}

// Las fotos llevan el arte de untwice.com (propietario): nunca dentro de este
// repositorio, que es público.
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
if (typeof args.capturas === "string") {
  const dir = path.resolve(args.capturas);
  if (dir === RAIZ || dir.startsWith(RAIZ + path.sep)) {
    console.error(`--capturas=${args.capturas}: las fotos llevan el arte de untwice.com, que es propietario; guárdalas fuera del repositorio (por ejemplo en $TMPDIR).`);
    process.exit(2);
  }
}
/**
 * Las que no deben desplazarse en vertical con ancho ≥ 430 y alto ≥ 640
 * (regla 7). Las de un aviso del servidor no: el aviso de cookies no le cede
 * su sitio (regla 12) y, con el aviso del servidor, en una columna baja no
 * siempre cabe (regla 13, con su tope).
 */
const SIN_SCROLL = new Set(["login", "olvido", "nueva", "alta"]);
const ruta = (l, p) =>
  ({
    login: `/${l}/login`,
    olvido: `/${l}/login`,
    error: `/${l}/login?error=enlace_usado`,
    "error-corto": `/${l}/login?error=x`,
    "pago-hecho": `/${l}/login?next=${encodeURIComponent(`/${l}/dashboard/account?checkout=success`)}`,
    "pago-cancelado": `/${l}/login?next=${encodeURIComponent(`/${l}/dashboard/account?checkout=cancelled`)}`,
    alta: `/${l}/signup`,
    "alta-pro": `/${l}/signup?next=${encodeURIComponent(`/${l}/dashboard?plan=pro`)}`,
    "alta-equipo": `/${l}/signup?next=${encodeURIComponent(`/${l}/dashboard?plan=equipo`)}`,
    "alta-pro-anual": `/${l}/signup?next=${encodeURIComponent(`/${l}/dashboard?plan=pro&period=yearly`)}`,
    "alta-equipo-anual": `/${l}/signup?next=${encodeURIComponent(`/${l}/dashboard?plan=equipo&period=yearly`)}`,
    nueva: `/${l}/reset-password`,
  })[p];

/**
 * REGLA 13: DÓNDE EL AVISO DE COOKIES NO CABE, Y CUÁNTO PUEDE DESPLAZAR COMO
 * MUCHO (px sobre la misma página sin él; aparte, el +1 de siempre por
 * redondeo). Solo en una columna; en dos, 0. Por pantalla y puntero (con el
 * dedo, hasta 1024 de ancho): una fila por ancho de la rejilla con el tope en
 * cada alto de ALTOS_13, en ese orden (lo que no sale, 0). Son los máximos
 * medidos el 11-12-2026 con la hoja de esta rama (el peor de es, en y de),
 * medida a medida y sin holgura: si algo crece, el script falla. Fuera de la
 * rejilla (--anchos, --altos), el mayor de las cuatro esquinas de su celda;
 * por debajo de 568 px de alto, el de 568 más lo que falte (cada píxel de
 * ventana de menos es, como mucho, uno más de desplazamiento). Las cifras y
 * el porqué, en la cabecera (regla 13).
 */
const ANCHOS_13 = [320, 360, 375, 390, 414, 430, 600, 768, 820, 1024, 1280, 1288, 1366, 1440, 1536, 1728, 1920, 2560];
const ALTOS_13 = [568, 641, 667, 700, 740, 768, 800, 900, 1024, 1117, 1440];
/* TOPES-INICIO (generado con las medidas de las pasadas --host=app, sin y con --oferta, del 11-12-2026) */
const TOPES_13 = {
  "alta-pro": {
    raton: { 320: [17, 5], 360: [3] },
    dedo: { 320: [21, 10, 4] },
  },
  "alta-equipo": {
    raton: { 320: [17, 5], 360: [3] },
    dedo: { 320: [21, 10, 4] },
  },
  "alta-pro-anual": {
    raton: { 320: [17, 5], 360: [3] },
    dedo: { 320: [21, 10, 4] },
  },
  "alta-equipo-anual": {
    raton: { 320: [17, 5], 360: [3] },
    dedo: { 320: [21, 10, 4] },
  },
  error: {
    raton: { 320: [6] },
    dedo: { 320: [10], 600: [13], 768: [13], 820: [13] },
  },
  "error-corto": {
    raton: { 320: [6] },
    dedo: { 320: [10] },
  },
};
/** Los de las altas con plan con la oferta Black Friday (--oferta), mientras dure. */
const TOPES_13_OFERTA = {
  "alta-pro": {
    raton: { 320: [16, 5] },
    dedo: { 320: [20, 9, 5] },
  },
  "alta-equipo": {
    raton: { 320: [16, 5] },
    dedo: { 320: [20, 9, 5] },
  },
  "alta-pro-anual": {
    raton: { 320: [16, 5] },
    dedo: { 320: [20, 9, 5] },
  },
  "alta-equipo-anual": {
    raton: { 320: [16, 5] },
    dedo: { 320: [20, 9, 5] },
  },
};
/** REGLA 12: lo que asoma como mínimo del aviso de cookies al cargar (px, de 568 px de alto para arriba): lo medido (45 sin la oferta y 29 con ella) menos 1 por redondeo. */
const ASOMA_12 = 28;
/* TOPES-FIN */
function topeDe13(p, w, h, tactil) {
  if (w >= 1024 && w >= 1.2 * h) return 0;
  const tabla = ((OFERTA ? TOPES_13_OFERTA : TOPES_13)[p] || {})[tactil ? "dedo" : "raton"] || {};
  const en = (a, b) => (tabla[a] || [])[ALTOS_13.indexOf(b)] || 0;
  // Los dos valores de la rejilla que lo rodean (el mismo dos veces si está en ella).
  const rodean = (v, lista) => {
    if (v <= lista[0]) return [lista[0], lista[0]];
    for (let i = 0; i < lista.length; i++) if (lista[i] >= v) return lista[i] === v ? [v, v] : [lista[i - 1], lista[i]];
    return [lista.at(-1), lista.at(-1)];
  };
  const [wa, wb] = rodean(w, ANCHOS_13), [ha, hb] = rodean(h, ALTOS_13);
  const tope = Math.max(en(wa, ha), en(wa, hb), en(wb, ha), en(wb, hb));
  return h < ALTOS_13[0] ? Math.max(en(wa, ALTOS_13[0]), en(wb, ALTOS_13[0])) + (ALTOS_13[0] - h) : tope;
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Chrome por CDP ──────────────────────────────────────────────────────────
class CDP {
  constructor(url) {
    this.id = 0;
    this.pend = new Map();
    this.oyentes = new Set();
    this.ws = new WebSocket(url);
    this.listo = new Promise((ok, mal) => {
      this.ws.onopen = ok;
      this.ws.onerror = mal;
    });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString());
      if (m.id && this.pend.has(m.id)) {
        const { ok, mal, metodo } = this.pend.get(m.id);
        this.pend.delete(m.id);
        if (m.error) mal(new Error(`${metodo}: ${m.error.message}`));
        else ok(m.result);
      } else if (m.method) for (const f of this.oyentes) f(m);
    };
  }
  enviar(metodo, params = {}, sessionId) {
    const id = ++this.id;
    const msg = { id, method: metodo, params };
    if (sessionId) msg.sessionId = sessionId;
    return new Promise((ok, mal) => {
      this.pend.set(id, { ok, mal, metodo });
      this.ws.send(JSON.stringify(msg));
    });
  }
  evento(metodo, sessionId, ms = 45000) {
    let f, t;
    return new Promise((ok, mal) => {
      f = (m) => {
        if (m.method === metodo && m.sessionId === sessionId) {
          this.oyentes.delete(f);
          clearTimeout(t);
          ok(m.params);
        }
      };
      t = setTimeout(() => {
        this.oyentes.delete(f);
        mal(new Error(`sin ${metodo} en ${ms} ms`));
      }, ms);
      this.oyentes.add(f);
    });
  }
}

let chrome = null;
let perfil = null;
function matarChrome() {
  try {
    chrome?.kill("SIGKILL");
  } catch {}
  try {
    if (perfil) fs.rmSync(perfil, { recursive: true, force: true });
  } catch {}
}
process.on("exit", matarChrome);
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(130));

async function lanzarChrome() {
  perfil = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "acceso-encaje-"));
  const extra = COMO_APP
    ? [
        // app.untwice.com → el servidor local, por http. Sin el intento de
        // https primero (no hay certificado aquí).
        `--host-resolver-rules=MAP app.untwice.com ${BASE.hostname === "localhost" ? "127.0.0.1" : BASE.hostname}:${BASE.port || 80}`,
        "--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2ForTypicallySecureUsers",
      ]
    : [];
  chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${perfil}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--mute-audio",
      "--disable-extensions",
      "--disable-sync",
      "--force-color-profile=srgb",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      ...extra,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  chrome.stderr.on("data", () => {});
  const fichero = path.join(perfil, "DevToolsActivePort");
  for (let i = 0; i < 300; i++) {
    if (fs.existsSync(fichero)) {
      const [puerto, ws] = fs.readFileSync(fichero, "utf8").trim().split("\n");
      if (puerto && ws) {
        const cdp = new CDP(`ws://127.0.0.1:${puerto}${ws}`);
        await cdp.listo;
        // El vigilante: nunca queda un Chrome colgado, aunque una llamada no vuelva.
        setTimeout(() => {
          console.error(`vigilante: ${VIGIA_MS / 60000} min sin terminar; se cierra Chrome`);
          process.exit(3);
        }, VIGIA_MS).unref();
        cdp.oyentes.add((m) => {
          if (m.method === "Fetch.requestPaused") atender(cdp, m.sessionId, m.params);
        });
        return cdp;
      }
    }
    await esperar(100);
  }
  throw new Error("Chrome no abrió su puerto de depuración");
}

// ── Peticiones: solo GET; el arte de untwice.com, servido desde Node ─────────
const rechazadas = [];
const arte = new Map();
async function arteDe(url) {
  if (!arte.has(url))
    arte.set(
      url,
      (async () => {
        const r = await fetch(url, { method: "GET", redirect: "follow" });
        const cuerpo = Buffer.from(await r.arrayBuffer()).toString("base64");
        return { status: r.status, tipo: r.headers.get("content-type") || "application/octet-stream", cuerpo };
      })(),
    );
  return arte.get(url);
}
async function atender(cdp, s, p) {
  const { requestId, request } = p;
  try {
    if (request.method !== "GET" && request.method !== "HEAD") {
      rechazadas.push(`${request.method} ${request.url}`);
      await cdp.enviar("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }, s);
      return;
    }
    const u = new URL(request.url);
    // Sin medición de Vercel (no existe en local, y no debe contar visitas).
    if (/vercel-insights|va\.vercel-scripts|\/_vercel\//.test(request.url)) {
      await cdp.enviar("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }, s);
      return;
    }
    // El arte se pide desde Node y se le sirve a Chrome tal cual, sin sus
    // cabeceras: la de HSTS de untwice.com (includeSubDomains) le haría pedir
    // app.untwice.com por https, y aquí no hay certificado.
    if (u.hostname === "untwice.com") {
      const a = await arteDe(request.url);
      await cdp.enviar(
        "Fetch.fulfillRequest",
        { requestId, responseCode: a.status, responseHeaders: [{ name: "Content-Type", value: a.tipo }, { name: "Cache-Control", value: "max-age=3600" }], body: a.cuerpo },
        s,
      );
      return;
    }
    await cdp.enviar("Fetch.continueRequest", { requestId }, s);
  } catch {
    /* la pestaña se cerró */
  }
}

class Pestana {
  constructor(cdp) {
    this.cdp = cdp;
  }
  async abrir() {
    const { targetId } = await this.cdp.enviar("Target.createTarget", { url: "about:blank", newWindow: true });
    this.targetId = targetId;
    const { sessionId } = await this.cdp.enviar("Target.attachToTarget", { targetId, flatten: true });
    this.s = sessionId;
    for (const d of ["Page.enable", "Runtime.enable", "Network.enable"]) await this.e(d);
    await this.e("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
    await this.e("Emulation.setFocusEmulationEnabled", { enabled: true });
    await this.e("Network.setCacheDisabled", { cacheDisabled: false });
    // Servida como app.untwice.com por http, la CSP de producción
    // (`upgrade-insecure-requests`) pediría los scripts por https, que aquí no
    // hay. Lo que se mide es el encaje, no la CSP.
    if (COMO_APP) await this.e("Page.setBypassCSP", { enabled: true });
    return this;
  }
  e(m, p) {
    return this.cdp.enviar(m, p, this.s);
  }
  async cerrar() {
    try {
      await this.cdp.enviar("Target.closeTarget", { targetId: this.targetId });
    } catch {}
  }
  async evaluar(expr, ms = 30000) {
    let t;
    const r = await Promise.race([
      this.e("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }),
      new Promise((_, mal) => {
        t = setTimeout(() => mal(new Error("la página no responde")), ms);
      }),
    ]).finally(() => clearTimeout(t));
    if (r.exceptionDetails) throw new Error("excepción en la página: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  async tamano(w, h, tactil) {
    await this.e("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: tactil, screenWidth: Math.max(w, 1920), screenHeight: Math.max(h, 1080) });
  }
  async modo(tactil) {
    await this.e("Emulation.setTouchEmulationEnabled", tactil ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await this.e("Emulation.setEmulatedMedia", {
      features: [
        { name: "prefers-reduced-motion", value: "reduce" },
        { name: "prefers-color-scheme", value: NOCHE ? "dark" : "light" },
      ],
    });
  }
  async ir(url, w, h, tactil = false) {
    await this.modo(tactil);
    await this.tamano(w, h, tactil);
    const carga = this.cdp.evento("Page.loadEventFired", this.s);
    const nav = await this.e("Page.navigate", { url });
    if (nav.errorText) throw new Error(`${url}: ${nav.errorText}`);
    await carga;
    await this.evaluar(`document.fonts.ready.then(() => 1)`);
    await this.asentar();
  }
  /** Dos fotogramas y las imágenes que se ven, cargadas. */
  asentar() {
    return this.evaluar(`(async () => {
      const fot = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await fot();
      const t = performance.now();
      const enVista = () => [...document.images].filter((i) => i.checkVisibility() && i.getBoundingClientRect().top < innerHeight && i.getBoundingClientRect().bottom > 0);
      while (enVista().some((i) => !i.complete) && performance.now() - t < 8000) await new Promise((r) => setTimeout(r, 40));
      await fot();
      return 1;
    })()`);
  }
  async foto(fichero) {
    const { data } = await this.e("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(fichero, Buffer.from(data, "base64"));
  }
}

// ── Preparar cada pantalla ──────────────────────────────────────────────────
async function preparar(t, pantalla) {
  if (pantalla === "olvido") {
    await t.evaluar(`(async () => {
      const b = document.querySelector("button.acc-olvido");
      if (!b) throw new Error("no está el botón «¿La olvidaste?»");
      b.click();
      const t = performance.now();
      while (document.querySelector(".acc-card form")?.dataset.vista !== "reset" && performance.now() - t < 5000) await new Promise((r) => setTimeout(r, 30));
      if (document.querySelector(".acc-card form")?.dataset.vista !== "reset") throw new Error("la vista de olvido no aparece");
      return 1;
    })()`);
  }
  if (CON_PLAN.has(pantalla)) {
    // El aviso del plan sale al montar; con la oferta, con su distintivo.
    const conOferta = await t.evaluar(`(async () => {
      const t = performance.now();
      while (!document.querySelector(".acc-plan-elegido") && performance.now() - t < 5000) await new Promise((r) => setTimeout(r, 30));
      if (!document.querySelector(".acc-plan-elegido")) throw new Error("no sale el aviso del plan");
      return !!document.querySelector(".acc-plan-elegido .bf-distintivo");
    })()`);
    if (OFERTA && !conOferta) throw new Error("el aviso del plan sale sin la oferta: ¿un build sin STRIPE_PROMO_BLACK_FRIDAY, o la oferta ya pasó?");
    conOfertaVista.add(conOferta);
  }
  // Las variantes de /login con un aviso del servidor: si no sale, se mediría el login a secas.
  if (CON_AVISO_DEL_SERVIDOR.has(pantalla)) {
    const clase = pantalla.startsWith("pago") ? "info" : "error";
    if (!(await t.evaluar(`!!document.querySelector(".acc-card > .auth-msg.${clase}")`))) throw new Error(`no sale el aviso del servidor (${clase})`);
  }
  await t.asentar();
}

/** Si las altas con plan se midieron con la oferta, sin ella o (mal asunto) con las dos. */
const conOfertaVista = new Set();

/** Un aviso de 60 px dentro del formulario, con las clases de verdad. */
const AVISO = `(() => {
  const f = document.querySelector(".acc-card form");
  const p = document.createElement("p");
  p.setAttribute("role", "alert");
  p.className = "auth-msg error";
  p.dataset.encaje = "aviso";
  p.style.cssText = "height: 60px; box-sizing: border-box";
  p.textContent = "Error.";
  f.prepend(p);
  return 1;
})()`;

// ── La sonda: las reglas 1–10 en el navegador ───────────────────────────────
const SONDA = String.raw`(cfg) => {
  const W = innerWidth, H = innerHeight, T = 0.6, de = document.documentElement;
  const fallos = [];
  const F = (regla, d) => { if (fallos.length < 60) fallos.push(regla + " · " + d); };
  const nom = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).join(".") : "");
  /** Visible de verdad: ni oculto, ni transparente, ni «solo para lectores de pantalla». */
  const visible = (e) => {
    if (!e.checkVisibility || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let p = e; p && p !== document.body; p = p.parentElement) {
      const c = getComputedStyle(p);
      if (c.position === "absolute" && (c.clip !== "auto" || c.clipPath !== "none") && p.getBoundingClientRect().width <= 2) return false;
    }
    return true;
  };
  if (W !== cfg.w || H !== cfg.h) F("tamaño", W + "x" + H + " en vez de " + cfg.w + "x" + cfg.h);
  if (cfg.tactil && !matchMedia("(pointer: coarse)").matches) F("táctil", "pointer: coarse no se cumple");
  // 1
  if (de.scrollWidth > W + 1) F("1 desplazamiento lateral", "scrollWidth " + de.scrollWidth + " > " + W);
  const todos = [...document.body.querySelectorAll("*")].filter((e) => !e.closest("svg") || e.tagName.toLowerCase() === "svg").filter((e) => !["script", "style", "source", "br", "template"].includes(e.tagName.toLowerCase())).filter(visible);
  for (const e of todos) {
    const r = e.getBoundingClientRect();
    // 2
    if (r.left < -T || r.right > W + T) F("2 fuera por un lado", nom(e) + " x=" + r.left.toFixed(1) + ".." + r.right.toFixed(1));
    // 3
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const c = getComputedStyle(p);
      if (/hidden|clip/.test(c.overflowX + " " + c.overflowY)) {
        const q = p.getBoundingClientRect();
        if (r.left < q.left - T || r.right > q.right + T || r.top < q.top - T || r.bottom > q.bottom + T) { F("3 recortado", nom(e) + " por " + nom(p)); break; }
      }
    }
  }
  // 2 y 4: el texto
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const textos = new Map();
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const s = n.nodeValue.trim();
    const p = n.parentElement;
    if (!s || !p || ["SCRIPT", "STYLE", "TITLE"].includes(p.tagName) || !visible(p)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    const rs = [...rg.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
    if (!rs.length) continue;
    textos.set(n, rs);
    const fs = parseFloat(getComputedStyle(p).fontSize);
    if (Math.min(...rs.map((r) => r.top)) < H && fs < 13.99) F("4 texto < 14 px", fs + "px «" + s.slice(0, 30) + "» " + nom(p));
    for (const r of rs) if (r.left < -T || r.right > W + T) F("2 texto fuera por un lado", "«" + s.slice(0, 30) + "» " + r.left.toFixed(1) + ".." + r.right.toFixed(1));
  }
  for (const i of document.querySelectorAll("input")) if (visible(i)) { const fs = parseFloat(getComputedStyle(i).fontSize); if (fs < 16) F("4 campo < 16 px", nom(i) + " " + fs + "px"); }
  // 5
  const q = (s) => [...document.querySelectorAll(s)].filter(visible);
  const h1s = q("h1"), h1 = h1s[0];
  if (h1s.length !== 1) F("titular", h1s.length + " h1 visibles");
  const campos = q(".acc-card form input:not([type=hidden])");
  const boton = q(".acc-card button[type=submit]")[0];
  const legal = q(".acc-legal")[0];
  const tarjeta = q(".acc-card")[0];
  if (!boton) F("5 esenciales", "no hay botón de enviar");
  if (!campos.length) F("5 esenciales", "no hay campos");
  const dentro = (e) => { const r = e.getBoundingClientRect(); return r.top >= -T && r.bottom <= H + T; };
  const esenciales = H >= 640 ? [["titular", h1], ...campos.map((c, i) => ["campo " + (i + 1), c]), ["botón", boton], ["línea legal", legal]] : [["botón", boton]];
  for (const [k, e] of esenciales) if (e && !dentro(e)) F("5 esencial fuera de la ventana", k + " acaba en " + e.getBoundingClientRect().bottom.toFixed(1) + " > " + H);
  // 6
  const plancha = q("img.acc-plancha")[0];
  for (const im of document.images) {
    if (!visible(im)) continue;
    const r = im.getBoundingClientRect(), cs = getComputedStyle(im), src = (im.currentSrc || im.src).split("/").pop();
    if (r.top >= H) continue; // del todo bajo el pliegue: perezosa, se carga al bajar
    if (!im.complete || !im.naturalWidth) { F("6 imagen sin cargar", src); continue; }
    const ra = r.width / r.height, rn = im.naturalWidth / im.naturalHeight;
    if (Math.abs(ra / rn - 1) > 0.01) F("6 imagen deformada o recortada", src + " " + ra.toFixed(3) + " en vez de " + rn.toFixed(3));
    if (cs.objectFit !== "fill" && cs.objectFit !== "contain" && Math.abs(ra / rn - 1) > 0.001) F("6 imagen recortada", src + " object-fit " + cs.objectFit);
    if (r.top < H - 1 && r.bottom > H + 1) F("6 imagen cortada por abajo", src + " " + r.top.toFixed(0) + ".." + r.bottom.toFixed(0));
    for (let p = im; p && p !== document.documentElement; p = p.parentElement) {
      const c = getComputedStyle(p);
      if (parseFloat(c.opacity) < 1 || c.filter !== "none" || (c.maskImage && c.maskImage !== "none") || (c.webkitMaskImage && c.webkitMaskImage !== "none")) { F("6 imagen velada", src + " por " + nom(p)); break; }
    }
    let tapada = null;
    for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.1, 0.5, 0.9]) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      const el = document.elementFromPoint(x, y);
      if (el && el !== im && !im.contains(el)) tapada = tapada || el;
    }
    if (tapada) F("6 imagen tapada", src + " por " + nom(tapada));
  }
  // 7
  const ancha = cfg.w >= 1024 && cfg.w >= 1.2 * cfg.h;
  const rp = plancha ? plancha.getBoundingClientRect() : null;
  if (ancha) {
    if (!rp) F("7 plancha", "no se ve");
    else {
      if (rp.left < -T || rp.top < -T || rp.right > W + T || rp.bottom > H + T) F("7 plancha", "no entra entera: " + rp.left.toFixed(0) + "," + rp.top.toFixed(0) + ".." + rp.right.toFixed(0) + "," + rp.bottom.toFixed(0));
      if (rp.width < 430) F("7 plancha", rp.width.toFixed(0) + " px de ancho < 430");
    }
  }
  const scroll = Math.max(0, de.scrollHeight - H);
  if (cfg.w >= 430 && cfg.h >= 640 && cfg.sinScroll && scroll > 1) F("7 se desplaza", scroll + " px");
  // 8
  if (cfg.w === 1288 && cfg.h === 641 && cfg.ceo) {
    if (scroll > 1) F("8 ventana del CEO", "se desplaza " + scroll + " px");
    if (cfg.alta && tarjeta && tarjeta.getBoundingClientRect().bottom > 610 + T) F("8 ventana del CEO", "la tarjeta acaba en " + tarjeta.getBoundingClientRect().bottom.toFixed(0) + " > 610");
    if (!rp || rp.width < 640) F("8 ventana del CEO", "plancha de " + (rp ? rp.width.toFixed(0) : 0) + " px < 640");
  }
  // 9: bloques de texto y controles (sin el texto solo para lectores de pantalla)
  const cajaDeTexto = (e) => {
    const rs = [];
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (textos.has(n)) rs.push(...textos.get(n));
    if (!rs.length) return null;
    return { left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)), top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) };
  };
  const hojas = todos.filter((e) => {
    const t = e.tagName.toLowerCase();
    if (["img", "input", "button"].includes(t)) return true;
    if (["p", "h1", "h2", "label", "li", "summary", "dt", "dd"].includes(t)) return true;
    if (t === "a" && !e.closest("p,li,h1,h2,label")) return true;
    if (e.classList.contains("acc-idioma")) return true;
    return false;
  });
  const cajas = hojas.map((e) => [e, ["img", "input", "button", "a"].includes(e.tagName.toLowerCase()) || e.classList.contains("acc-idioma") ? e.getBoundingClientRect() : cajaDeTexto(e)]).filter((x) => x[1]);
  for (let i = 0; i < cajas.length; i++) for (let j = i + 1; j < cajas.length; j++) {
    const [a, ra] = cajas[i], [b, rb] = cajas[j];
    if (a.contains(b) || b.contains(a)) continue;
    // El botón del ojo va dentro de la caja del campo.
    const caja = a.closest(".ui-tfc__box");
    if (caja && caja === b.closest(".ui-tfc__box")) continue;
    const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (ox > 2 && oy > 3) F("9 solape", nom(a) + " × " + nom(b) + " " + ox.toFixed(0) + "x" + oy.toFixed(0));
  }
  // 11: la escena enseña lo que cabe (no solo nunca un trozo): con sitio para
  // la tira (≥ 92 × 240 px), algo de la escena se ve; en una columna, con
  // sitio para la plancha (≥ 260 × 560 px), la plancha.
  const escena = document.querySelector(".acc-escena");
  if (escena && getComputedStyle(escena).display !== "none") {
    const ew = escena.clientWidth, eh = escena.clientHeight;
    const algo = q(".acc-escena img").length > 0;
    if (eh >= 92 && ew >= 240 && !algo) F("11 escena vacía", "hueco de " + ew + "x" + eh + " sin plancha ni personajes");
    if (!ancha && eh >= 260 && ew >= 560 && !plancha) F("11 escena sin plancha", "hueco de " + ew + "x" + eh);
  }
  // 12: el aviso de cookies (solo --host=app) y nada encima del formulario. Con
  // el aviso de 60 px (un error del navegador), en una columna, el de cookies le
  // cede su sitio (acceso.css): ahí no se le pide.
  const cede = cfg.error && !ancha;
  if (cfg.cookies) {
    const av = document.querySelector('.aviso-cookies[data-lugar="acceso"]');
    if (cede) { /* cede su sitio al error */ }
    else if (!av || !visible(av)) F("12 aviso de cookies", "no se ve");
    else {
      const ra = av.getBoundingClientRect();
      for (let p = av; p && p !== document.documentElement; p = p.parentElement) {
        const pos = getComputedStyle(p).position;
        if (pos === "fixed" || pos === "sticky") { F("12 aviso de cookies", pos + " en " + nom(p)); break; }
      }
      if (cfg.w >= 430 && cfg.h >= 640 && (cfg.sinScroll || ancha) && (ra.top < -T || ra.bottom > H + T)) F("12 aviso de cookies", "fuera de la ventana: " + ra.top.toFixed(0) + ".." + ra.bottom.toFixed(0));
      // Al cargar (arriba del todo), en todas las pantallas y tamaños: nunca
      // entero bajo el borde; como mínimo asoman cfg.asoma px de él (ASOMA_12).
      if (ra.top > H - cfg.asoma) F("12 aviso de cookies", (ra.top >= H ? "entero bajo el borde" : "solo asoman " + (H - ra.top).toFixed(0) + " px") + " al cargar: empieza en " + ra.top.toFixed(0) + " con " + H + " de alto (mínimo, " + cfg.asoma + ")");
      const w = document.createTreeWalker(av, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const p = n.parentElement;
        if (!n.nodeValue.trim() || !p || !visible(p)) continue;
        const fs = parseFloat(getComputedStyle(p).fontSize);
        if (fs < 13.99) F("12 aviso de cookies", "letra de " + fs + " px «" + n.nodeValue.trim().slice(0, 24) + "»");
      }
      const bs = [...av.querySelectorAll("button")].filter(visible);
      if (bs.length !== 2) F("12 aviso de cookies", bs.length + " botones visibles en vez de 2");
      else {
        const [a, b] = bs.map((x) => x.getBoundingClientRect());
        const cara = (x) => { const c = getComputedStyle(x); return [c.fontSize, c.fontWeight, c.color, c.backgroundColor, c.backgroundImage, c.borderTopColor, c.borderTopWidth].join(" "); };
        if (Math.abs(a.width - b.width) > 1 || Math.abs(a.height - b.height) > 1 || cara(bs[0]) !== cara(bs[1]))
          F("12 aviso de cookies", "«Aceptar» y «Rechazar» distintos: " + a.width.toFixed(0) + "x" + a.height.toFixed(0) + " y " + b.width.toFixed(0) + "x" + b.height.toFixed(0));
      }
      if (![...av.querySelectorAll('a[href*="/privacy"]')].some(visible)) F("12 aviso de cookies", "sin el enlace a privacidad");
    }
    for (const [k, e] of [["el botón", boton], ["el primer campo", campos[0]]]) {
      if (!e) continue;
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      const en = document.elementFromPoint(x, y);
      if (en && en !== e && !e.contains(en)) F("12 formulario tapado", k + " por " + nom(en));
    }
  }
  // 13: el aviso de cookies y «Ajustes de cookies» no añaden desplazamiento
  // (solo --host=app). La misma página sin ellos, como en cualquier otro
  // host: sin el aviso, sin «Ajustes de cookies» y sin la marca del host
  // (--en-app, que compacta la tarjeta); se mide y se deshace en el mismo
  // instante, sin pintar. En todas las pantallas y tamaños; donde no cabe
  // (TOPES_13, ver la cabecera), como mucho lo que dice su tope.
  let scrollSin = null;
  if (cfg.cookies) {
    const sin = document.createElement("style");
    sin.textContent = 'html{--en-app:initial!important}.aviso-cookies[data-lugar="acceso"],.acc-cookies{display:none!important}';
    document.head.append(sin);
    scrollSin = Math.max(0, de.scrollHeight - H);
    sin.remove();
    if (Math.max(0, de.scrollHeight - H) !== scroll) F("13 medida", "la página no vuelve a medir lo mismo al quitar la prueba");
    if (scroll > scrollSin + 1 + cfg.tope13)
      F("13 el aviso de cookies desplaza", scroll + " px; sin él y sin «Ajustes de cookies», " + scrollSin + (cfg.tope13 ? "; tope de esta medida, " + cfg.tope13 : ""));
  }
  // 14: la línea de propiedad («UnTwice es software propiedad de BiVelio Inc,
  // EIN 35-2973094», CEO, 08-12-2026: todo texto legal lo dice) se ve en
  // todas las pantallas, hosts y tamaños: ni «display: none» ni
  // «visibility: hidden» ni transparente, con su texto y letra ≥ 14 px, y
  // dentro de la página (puede quedar bajo el borde si la página se desplaza).
  const dueno = document.querySelector(".acc-dueno");
  if (!dueno) F("14 línea de propiedad", "no está");
  else {
    const cd = getComputedStyle(dueno), rd = dueno.getBoundingClientRect();
    if (!visible(dueno)) F("14 línea de propiedad", "no se ve (display " + cd.display + ", visibility " + cd.visibility + ", " + Math.round(rd.width) + "x" + Math.round(rd.height) + ")");
    else {
      if (!/BiVelio Inc/.test(dueno.textContent) || !/35-2973094/.test(dueno.textContent)) F("14 línea de propiedad", "sin el dueño o el EIN: «" + dueno.textContent.trim().slice(0, 40) + "»");
      if (parseFloat(cd.fontSize) < 13.99) F("14 línea de propiedad", "letra de " + cd.fontSize);
      if (rd.top + scrollY < -T || rd.bottom + scrollY > de.scrollHeight + T) F("14 línea de propiedad", "fuera de la página: " + (rd.top + scrollY).toFixed(0) + ".." + (rd.bottom + scrollY).toFixed(0) + " de " + de.scrollHeight);
    }
  }
  // 10
  const cab = document.querySelector("header.acc-cab");
  if (!cab) F("10 cabecera", "no está");
  else if (cab.getBoundingClientRect().bottom > 84 + T) F("10 cabecera", "acaba en " + cab.getBoundingClientRect().bottom.toFixed(1) + " > 84");
  for (const e of document.querySelectorAll(".site-nav, .announce, .announce-pila")) F("10 cabecera", "está " + nom(e));
  const avisoArriba = cfg.cookies ? document.querySelector('.aviso-cookies[data-lugar="acceso"]') : null;
  return {
    fallos, scroll, scrollSin, tope13: cfg.tope13,
    avisoArriba: avisoArriba && visible(avisoArriba) ? Math.round(avisoArriba.getBoundingClientRect().top) : null,
    dosColumnas: ancha,
    plancha: rp ? Math.round(rp.width) : 0,
    tarjeta: tarjeta ? Math.round(tarjeta.getBoundingClientRect().bottom) : null,
    boton: boton ? Math.round(boton.getBoundingClientRect().bottom) : null,
  };
}`;

async function medir(t, w, h, tactil, cfg) {
  await t.tamano(w, h, tactil);
  await t.evaluar("scrollTo(0, 0), 1");
  await t.asentar();
  const tope13 = cfg.cookies ? topeDe13(cfg.pantalla, w, h, tactil) : 0;
  // Regla 12: lo que tiene que asomar del aviso al cargar; por debajo de 568 px de alto, un píxel menos por cada uno de ventana.
  const asoma = Math.max(1, ASOMA_12 - Math.max(0, ALTOS_13[0] - h));
  return t.evaluar(`(${SONDA})(${JSON.stringify({ ...cfg, w, h, tactil, tope13, asoma })})`);
}

// ── Contraste y foco ────────────────────────────────────────────────────────
const A11Y = String.raw`() => {
  const lum = (c) => { const a = c.slice(0, 3).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * a[0] + .7152 * a[1] + .0722 * a[2]; };
  const color = (s) => {
    const m = s && s.match(/rgba?\(([^)]+)\)/);
    if (m) { const p = m[1].split(/[,\s\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]]; }
    const k = s && s.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/);
    return k ? [k[1] * 255, k[2] * 255, k[3] * 255, k[4] === undefined ? 1 : +k[4]] : null;
  };
  const sobre = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3]));
  const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05); };
  /** Las capas de un valor CSS separado por comas, sin partir lo que va entre paréntesis. */
  const capasDe = (v) => { const out = []; let d = 0, a = 0; for (let i = 0; i < v.length; i++) { if (v[i] === "(") d++; else if (v[i] === ")") d--; else if (v[i] === "," && !d) { out.push(v.slice(a, i).trim()); a = i + 1; } } out.push(v.slice(a).trim()); return out; };
  /** Los fondos posibles bajo un elemento: los colores de un degradado que lo cubra, o el color resultante. */
  const fondos = (e) => {
    const capas = [];
    for (let p = e; p; p = p.parentElement) {
      const cs = getComputedStyle(p);
      const imagenes = capasDe(cs.backgroundImage), tamanos = capasDe(cs.backgroundSize);
      // Un degradado de pocos píxeles de alto (el filo de arriba de la tarjeta) no está detrás del texto.
      const grads = imagenes.filter((im, i) => /gradient/.test(im) && !(/px$/.test(tamanos[i] || "") && parseFloat((tamanos[i] || "").split(/\s+/).pop()) <= 8));
      if (grads.length) { capas.push({ grad: grads.flatMap((g) => [...g.matchAll(/rgba?\([^)]+\)|color\(srgb[^)]+\)/g)].map((m) => color(m[0]))).filter(Boolean) }); break; }
      const c = color(cs.backgroundColor);
      if (c && c[3] > 0) { capas.push({ c }); if (c[3] === 1) break; }
    }
    let bases = [[255, 255, 255]];
    for (const k of capas.reverse()) bases = k.grad ? k.grad.map((g) => sobre(g, bases[0])) : bases.map((b) => sobre(k.c, b));
    return bases;
  };
  const fallos = [];
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const p = n.parentElement;
    if (!n.nodeValue.trim() || !p || ["SCRIPT", "STYLE", "TITLE"].includes(p.tagName)) continue;
    if (!p.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || p.getBoundingClientRect().width < 2) continue;
    const cs = getComputedStyle(p);
    const c = color(cs.webkitTextFillColor) || color(cs.color);
    if (!c || c[3] === 0) continue;
    const fs = parseFloat(cs.fontSize), grande = fs >= 24 || (fs >= 18.66 && +cs.fontWeight >= 700);
    const peor = Math.min(...fondos(p).map((b) => ratio(sobre(c, b), b)));
    if (peor < (grande ? 3 : 4.5)) fallos.push("contraste " + peor.toFixed(2) + " «" + n.nodeValue.trim().slice(0, 30) + "»");
  }
  // El filo de los campos: el primer color de su sombra (o el borde), contra la tarjeta.
  for (const caja of document.querySelectorAll(".acc-card .ui-tfc__box")) {
    if (!caja.checkVisibility()) continue;
    const cs = getComputedStyle(caja);
    const c = color(cs.boxShadow) || color(cs.borderTopColor);
    const b = fondos(caja.parentElement)[0];
    if (!c) { fallos.push("campo sin filo"); continue; }
    const r = ratio(sobre(c, b), b);
    if (r < 3) fallos.push("filo del campo " + r.toFixed(2));
  }
  return fallos;
}`;

/** Recorre la página con el tabulador: cada parada, con indicador y dentro de la ventana. */
async function recorrerFoco(t) {
  // El aspecto de cada control SIN foco, para saber si el foco cambia algo.
  await t.evaluar(`(() => {
    window.__sinFoco = new Map();
    for (const e of document.querySelectorAll("a[href],button,input,select,textarea,[tabindex]")) {
      const z = e.closest(".ui-tfc__box") || e;
      const a = getComputedStyle(e), b = getComputedStyle(z);
      window.__sinFoco.set(e, a.outlineStyle + a.outlineWidth + a.outlineColor + "|" + b.boxShadow + "|" + b.borderColor);
    }
    document.activeElement?.blur?.();
    return 1;
  })()`);
  const fallos = [];
  const vistos = [];
  for (let i = 0; i < 40; i++) {
    await t.e("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await t.e("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await esperar(60);
    const f = await t.evaluar(`(() => {
      const e = document.activeElement;
      if (!e || e === document.body) return null;
      const z = e.closest(".ui-tfc__box") || e;
      const a = getComputedStyle(e), b = getComputedStyle(z);
      const ahora = a.outlineStyle + a.outlineWidth + a.outlineColor + "|" + b.boxShadow + "|" + b.borderColor;
      const linea = a.outlineStyle !== "none" && parseFloat(a.outlineWidth) >= 2;
      const cambia = window.__sinFoco.has(e) && window.__sinFoco.get(e) !== ahora;
      const r = e.getBoundingClientRect();
      const n = e.tagName.toLowerCase() + (e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).join(".") : "") + " «" + (e.innerText || e.getAttribute("aria-label") || e.name || "").trim().slice(0, 24) + "»";
      return { n, x: Math.round(r.left), y: Math.round(r.top), indicador: linea || cambia, dentro: r.left >= -0.6 && r.top >= -0.6 && r.right <= innerWidth + 0.6 && r.bottom <= innerHeight + 0.6 };
    })()`);
    if (!f) break;
    if (vistos.some((v) => v.n === f.n && v.x === f.x && v.y === f.y)) break;
    vistos.push(f);
    if (!f.indicador) fallos.push("foco sin indicador: " + f.n);
    if (!f.dentro) fallos.push("foco fuera de la ventana: " + f.n);
  }
  if (vistos.length < 3) fallos.push("solo " + vistos.length + " paradas del tabulador");
  return { fallos, paradas: vistos.map((v) => v.n) };
}

// ── Controles negativos: cada uno TIENE que saltar ──────────────────────────
/** Lo justo para que el aviso desplace 3 px más que el tope de esa medida, que no puede ser 0 (prueba los topes ≠ 0, medida a medida). */
function tresPorEncima(r) {
  if (!r.tope13) throw new Error("hace falta una medida con tope, y aquí es 0");
  return r.tope13 - (r.scroll - r.scrollSin) + 3;
}
const CONTROLES = [
  { nombre: "texto de 12 px", pantalla: "login", regla: /^4 /, js: `document.querySelector(".acc-card .sub").style.setProperty("font-size", "12px", "important")` },
  { nombre: "tarjeta de 1400 px", pantalla: "login", regla: /^(1|2) /, js: `(() => { const c = document.querySelector(".acc-card"); c.style.setProperty("max-width", "none", "important"); c.style.setProperty("width", "1400px", "important"); c.style.setProperty("min-width", "1400px", "important"); })()` },
  {
    nombre: "plancha recortada a 4:3",
    pantalla: "login",
    regla: /^6 imagen (deformada|recortada)/,
    // La plancha que se ve: desde el modo noche (11-12-2026) el cuadro lleva
    // las dos, la de día y la de noche, y solo se pinta la del tema.
    js: `(() => { const i = [...document.querySelectorAll("img.acc-plancha")].find((p) => p.getClientRects().length); i.style.setProperty("object-fit", "cover", "important"); i.style.setProperty("aspect-ratio", "4 / 3", "important"); i.style.setProperty("width", "auto", "important"); i.style.setProperty("height", "100%", "important"); })()`,
  },
  {
    nombre: "velo encima de la plancha",
    pantalla: "login",
    regla: /^6 imagen (tapada|velada)/,
    js: `(() => { const c = document.querySelector(".acc-cuadro"); c.style.position = "relative"; const v = document.createElement("div"); v.style.cssText = "position:absolute;inset:0;background:rgba(255,255,255,.35)"; c.append(v); })()`,
  },
  { nombre: "botón 300 px más abajo", pantalla: "login", regla: /^(5|7|8) /, js: `document.querySelector(".acc-card button[type=submit]").style.setProperty("margin-top", "300px", "important")` },
  {
    nombre: "banda del anuncio otra vez",
    pantalla: "login",
    regla: /^10 /,
    js: `(() => { const b = document.createElement("div"); b.className = "announce"; b.style.cssText = "height:36px;flex:none;background:#0a0f1f;color:#fff;font:14px/36px sans-serif;text-align:center"; b.textContent = "UnTwice"; document.body.prepend(b); })()`,
  },
  {
    nombre: "escena vacía",
    pantalla: "login",
    regla: /^11 /,
    js: `(() => { for (const e of document.querySelectorAll(".acc-escena-marco, .acc-tira-grupo")) e.style.setProperty("display", "none", "important"); })()`,
  },
  // Solo con --host=app: el aviso de cookies (regla 12) y la compactación de la tarjeta.
  {
    nombre: "aviso de cookies escondido",
    soloApp: true,
    pantalla: "login",
    regla: /^12 aviso de cookies/,
    js: `document.querySelector('.aviso-cookies[data-lugar="acceso"]').style.setProperty("display", "none", "important")`,
  },
  {
    nombre: "aviso de cookies fijo sobre el formulario",
    soloApp: true,
    pantalla: "login",
    regla: /^12 aviso de cookies/,
    js: `document.querySelector('.aviso-cookies[data-lugar="acceso"]').style.cssText = "position: fixed !important; left: 0; right: 0; bottom: 0; z-index: 10"`,
  },
  {
    nombre: "«Aceptar» más grande que «Rechazar»",
    soloApp: true,
    pantalla: "login",
    regla: /^12 aviso de cookies/,
    js: `document.querySelector('.aviso-cookies[data-lugar="acceso"] .aviso-cookies-acciones .btn:last-child').style.setProperty("font-size", "18px", "important")`,
  },
  {
    nombre: "velo transparente sobre el formulario",
    soloApp: true,
    pantalla: "login",
    regla: /^12 formulario tapado/,
    js: `(() => { const v = document.createElement("div"); v.style.cssText = "position:fixed;inset:0;z-index:50;background:transparent"; document.body.append(v); })()`,
  },
  {
    // En una columna, sin la marca del host (`--en-app`, la pone el guion
    // previo en app.untwice.com) la tarjeta no se compacta y el alta se
    // desplaza con el aviso debajo. Si este control no saltara, la tarjeta
    // se estaría compactando también fuera de app.untwice.com.
    nombre: "alta en una columna sin la marca del host",
    soloApp: true,
    pantalla: "alta",
    tam: [600, 700],
    regla: /^7 /,
    js: `document.documentElement.style.setProperty("--en-app", "initial")`,
  },
  {
    // La regla 13 tiene que ver lo que el aviso añade, también donde la regla 7
    // no mira (un móvil): 200 px más de aviso bajo la tarjeta.
    nombre: "aviso de cookies 200 px más alto en una columna",
    soloApp: true,
    pantalla: "login",
    tam: [390, 667],
    regla: /^13 el aviso de cookies desplaza/,
    js: `document.querySelector('.aviso-cookies[data-lugar="acceso"] .aviso-cookies-in').style.setProperty("padding-bottom", "200px", "important")`,
  },
  {
    // Con el error del servidor (la primera visita desde un enlace del correo)
    // el aviso no cede su sitio: la regla 12 lo exige en una columna baja.
    nombre: "aviso de cookies escondido con el error del servidor",
    soloApp: true,
    pantalla: "error",
    tam: [390, 667],
    regla: /^12 aviso de cookies/,
    js: `document.querySelector('.aviso-cookies[data-lugar="acceso"]').style.setProperty("display", "none", "important")`,
  },
  {
    // Al cargar, como mínimo el borde de arriba del aviso dentro de la ventana
    // (regla 12), también en el alta de pago, donde la página se desplaza.
    nombre: "aviso de cookies entero bajo el borde al cargar",
    soloApp: true,
    pantalla: "alta-pro",
    tam: [390, 667],
    regla: /^12 aviso de cookies/,
    js: `document.querySelector('.aviso-cookies[data-lugar="acceso"]').style.setProperty("margin-top", "700px", "important")`,
  },
  {
    // Donde el aviso no cabe (TOPES_13), el script no lo deja crecer ni 3 px:
    // en una medida CON tope (≠ 0), el aviso justo lo bastante más alto para
    // pasarse 3 px de él TIENE que saltar (`cuanto`: el script mide primero
    // y le añade tope − exceso + 3 px). Prueba que los topes se aplican
    // medida a medida, sin holgura, con ratón y con el dedo.
    nombre: "alta con Team a 320 × 568: el aviso 3 px por encima de su tope",
    soloApp: true,
    pantalla: "alta-equipo",
    tam: [320, 568],
    cuanto: tresPorEncima,
    regla: /^13 el aviso de cookies desplaza/,
    js: `(px) => document.querySelector('.aviso-cookies[data-lugar="acceso"]').style.setProperty("margin-bottom", px + "px", "important")`,
  },
  {
    nombre: "alta con Pro a 320 × 641 con el dedo: el aviso 3 px por encima de su tope",
    soloApp: true,
    pantalla: "alta-pro",
    tam: [320, 641],
    tactil: true,
    cuanto: tresPorEncima,
    regla: /^13 el aviso de cookies desplaza/,
    js: `(px) => document.querySelector('.aviso-cookies[data-lugar="acceso"]').style.setProperty("margin-bottom", px + "px", "important")`,
  },
  {
    // Y al cargar asoman como poco ASOMA_12 px del aviso: 2 px menos TIENE que saltar.
    nombre: "alta con Pro a 320 × 568 con el dedo: el aviso asoma 2 px menos que el mínimo",
    soloApp: true,
    pantalla: "alta-pro",
    tam: [320, 568],
    tactil: true,
    cuanto: (r, h) => h - ASOMA_12 + 2 - r.avisoArriba,
    regla: /^12 aviso de cookies/,
    js: `(px) => document.querySelector('.aviso-cookies[data-lugar="acceso"]').style.setProperty("margin-top", px + "px", "important")`,
  },
  // La línea de propiedad (regla 14), en todos los hosts: escondida o invisible, TIENE que saltar.
  {
    nombre: "línea de propiedad escondida (display: none)",
    pantalla: "login",
    regla: /^14 línea de propiedad/,
    js: `document.querySelector(".acc-dueno").style.setProperty("display", "none", "important")`,
  },
  {
    nombre: "línea de propiedad invisible (visibility: hidden), en una columna",
    pantalla: "alta",
    tam: [390, 667],
    regla: /^14 línea de propiedad/,
    js: `document.querySelector(".acc-dueno").style.setProperty("visibility", "hidden", "important")`,
  },
];
/** Los de esta pasada: los del aviso de cookies, solo con --host=app (fuera de allí no hay aviso). */
const CONTROLES_DE_LA_PASADA = CONTROLES.filter((c) => !c.soloApp || COMO_APP);
/** Las pantallas con el aviso de cookies bajo la tarjeta (reglas 12 y 13): /login y /signup, con --host=app. */
const CON_COOKIES = (p) => COMO_APP && p !== "nueva";
/** Lo que la sonda necesita saber de las cookies en cada medida (reglas 12 y 13). */
const cookiesDe = (p, aviso) => ({ pantalla: p, cookies: CON_COOKIES(p), error: aviso });

// ── Las fotos ───────────────────────────────────────────────────────────────
const FOTOS = [
  ...PANTALLAS.flatMap((p) => [[1288, 641], [1440, 900], [390, 844], [768, 1024], [320, 568]].map(([w, h]) => ["es", p, w, h])),
  ...PANTALLAS.map((p) => ["en", p, 1288, 641]),
];

// ── En marcha ───────────────────────────────────────────────────────────────
async function enParalelo(tareas, n, f) {
  const cola = [...tareas];
  await Promise.all(Array.from({ length: n }, async () => { while (cola.length) await f(cola.shift()); }));
}

const inicio = Date.now();
const cdp = await lanzarChrome();
const medidas = [];
const errores = [];
let salida = 0;
try {
  // Las 198 (o las rápidas) × es, en, de × 5 pantallas × 2 estados, con ratón; y táctil hasta 1024.
  // Entrar con el error del servidor (los dos textos), solo en el estado normal: ya traen su error.
  const tareas = [];
  for (const l of IDIOMAS) for (const p of PANTALLAS) for (const aviso of CON_SU_ERROR.has(p) ? [false] : [false, true]) for (const tactil of [false, true]) tareas.push({ l, p, aviso, tactil });
  let hechas = 0;
  await enParalelo(tareas, PARALELO, async ({ l, p, aviso, tactil }) => {
    const tam = TAMANOS.filter(([w]) => !tactil || w <= 1024);
    if (!tam.length) return;
    const t = await new Pestana(cdp).abrir();
    try {
      await t.ir(ORIGEN + ruta(l, p), tam[0][0], tam[0][1], tactil);
      await preparar(t, p);
      if (aviso) await t.evaluar(AVISO);
      for (const [w, h] of tam) {
        const r = await medir(t, w, h, tactil, { sinScroll: SIN_SCROLL.has(p), ceo: !aviso && (l === "es" || l === "en"), alta: p === "alta" || CON_PLAN.has(p), ...cookiesDe(p, aviso) });
        medidas.push({ l, p, aviso, tactil, w, h, ...r });
      }
    } catch (e) {
      errores.push(`${l} ${p}${aviso ? " +aviso" : ""}${tactil ? " táctil" : ""}: ${e.message}`);
    } finally {
      await t.cerrar();
    }
    hechas++;
    process.stderr.write(`\r${hechas}/${tareas.length} recorridos`);
  });
  process.stderr.write("\n");

  // Contraste y foco.
  const a11y = [];
  if (!args["sin-a11y"])
    for (const p of PANTALLAS)
      for (const [w, h] of [[1288, 641], [390, 844]]) {
        const t = await new Pestana(cdp).abrir();
        try {
          await t.ir(ORIGEN + ruta("es", p), w, h);
          await preparar(t, p);
          const contraste = await t.evaluar(`(${A11Y})()`);
          const foco = await recorrerFoco(t);
          a11y.push({ p, w, h, fallos: [...contraste, ...foco.fallos], paradas: foco.paradas });
        } catch (e) {
          errores.push(`a11y ${p} ${w}x${h}: ${e.message}`);
        } finally {
          await t.cerrar();
        }
      }

  // Controles negativos.
  const controles = [];
  if (!args["sin-controles"])
    for (const c of CONTROLES_DE_LA_PASADA) {
      const t = await new Pestana(cdp).abrir();
      try {
        const [cw, ch] = c.tam || [1288, 641];
        await t.ir(ORIGEN + ruta("es", c.pantalla), cw, ch, !!c.tactil);
        await preparar(t, c.pantalla);
        const cfg = { sinScroll: true, ceo: true, alta: c.pantalla === "alta", ...cookiesDe(c.pantalla, false) };
        // `cuanto`: el estropicio se calcula sobre lo medido antes (px).
        if (c.cuanto) await t.evaluar(`(${c.js})(${c.cuanto(await medir(t, cw, ch, !!c.tactil, cfg), ch)}), 1`);
        else await t.evaluar(`(${c.js}), 1`);
        const r = await medir(t, cw, ch, !!c.tactil, cfg);
        controles.push({ nombre: c.nombre, salta: r.fallos.some((f) => c.regla.test(f)), fallos: r.fallos.slice(0, 3) });
      } catch (e) {
        errores.push(`control «${c.nombre}»: ${e.message}`);
      } finally {
        await t.cerrar();
      }
    }

  // Fotos.
  if (typeof args.capturas === "string") {
    fs.mkdirSync(args.capturas, { recursive: true });
    for (const [l, p, w, h] of FOTOS) {
      const t = await new Pestana(cdp).abrir();
      try {
        await t.ir(ORIGEN + ruta(l, p), w, h, w <= 1024 && h > w);
        await preparar(t, p);
        await t.foto(path.join(args.capturas, `${l}-${p}${OFERTA ? "-oferta" : ""}-${w}x${h}.png`));
      } catch (e) {
        errores.push(`foto ${l} ${p} ${w}x${h}: ${e.message}`);
      } finally {
        await t.cerrar();
      }
    }
  }

  // ── El informe ──
  const conFallos = medidas.filter((m) => m.fallos.length);
  const porRegla = new Map();
  for (const m of conFallos)
    for (const f of m.fallos) {
      const regla = f.split(" · ")[0];
      if (!porRegla.has(regla)) porRegla.set(regla, []);
      porRegla.get(regla).push(`${m.l} ${m.p}${m.aviso ? " +aviso" : ""}${m.tactil ? " táctil" : ""} ${m.w}x${m.h}: ${f.split(" · ").slice(1).join(" · ")}`);
    }
  const ceo = medidas.filter((m) => m.w === 1288 && m.h === 641 && !m.aviso && !m.tactil && (m.l === "es" || m.l === "en"));
  console.log(`acceso-encaje · ${ORIGEN}${COMO_APP ? ` (servido como app.untwice.com por ${BASE.origin})` : ""} · ${RAPIDO ? "tamaños rápidos" : TAMANOS.length + " tamaños"}${NOCHE ? " · de noche" : ""}`);
  if (PANTALLAS.some((p) => CON_PLAN.has(p)))
    console.log(`  altas con plan medidas ${conOfertaVista.size === 1 ? (conOfertaVista.has(true) ? "CON la oferta Black Friday" : "sin la oferta (para medirla: --oferta, ver USO)") : "con y sin la oferta a la vez (¿el build cambió a media pasada?)"}`);
  console.log(`  ${medidas.length} medidas (${new Set(medidas.map((m) => m.w + "x" + m.h)).size} tamaños × ${IDIOMAS.join(", ")} × ${PANTALLAS.length} pantallas × normal y con aviso${PANTALLAS.some((p) => CON_SU_ERROR.has(p)) ? " (las del error del servidor, solo normal)" : ""}; táctil hasta 1024), ${conFallos.length} con fallos`);
  for (const [regla, casos] of [...porRegla].sort()) {
    console.log(`  ✗ ${regla}: ${casos.length}`);
    for (const c of casos.slice(0, 6)) console.log(`      ${c}`);
  }
  // La regla 13 y su tope: cuántas medidas se desplazan por el aviso, cuánto y
  // con qué tope (TOPES_13); y dónde queda el aviso al cargar (regla 12).
  if (medidas.some((m) => m.scrollSin != null)) {
    const conCookies = medidas.filter((m) => m.scrollSin != null);
    const desplaza = conCookies.filter((m) => m.scroll > m.scrollSin + 1);
    console.log(`  13: el aviso de cookies desplaza ${desplaza.length} de ${conCookies.length} medidas (todas dentro de su tope si no hay ✗ 13 arriba)`);
    const grupos = new Map();
    for (const m of conCookies) {
      const g = `${m.p}${m.aviso ? " +aviso" : ""}`;
      if (!grupos.has(g)) grupos.set(g, []);
      grupos.get(g).push(m);
    }
    for (const [g, v] of [...grupos].sort()) {
      const d = v.filter((m) => m.scroll > m.scrollSin + 1);
      const peor = d.reduce((a, b) => (!a || b.scroll - b.scrollSin > a.scroll - a.scrollSin ? b : a), null);
      const tope = Math.max(...v.map((m) => m.tope13));
      const bajo = v.filter((m) => m.avisoArriba != null).reduce((a, b) => (!a || b.avisoArriba - b.h > a.avisoArriba - a.h ? b : a), null);
      console.log(
        `      ${g}: ${d.length} de ${v.length}${peor ? `, hasta ${peor.scroll - peor.scrollSin} px (${peor.l} ${peor.w}x${peor.h}${peor.tactil ? " táctil" : ""})` : ""}; tope ${tope} px` +
          (bajo ? `; al cargar, el aviso empieza como muy abajo a ${bajo.avisoArriba} px de ${bajo.h} (${bajo.l} ${bajo.w}x${bajo.h}${bajo.tactil ? " táctil" : ""})` : ""),
      );
    }
  }
  console.log(`  ventana del CEO (1288×641): ${ceo.map((m) => `${m.l}/${m.p} scroll ${m.scroll} plancha ${m.plancha}${m.p.startsWith("alta") ? ` tarjeta↓${m.tarjeta}` : ""}`).join(" · ")}`);
  if (a11y.length) {
    const malA = a11y.filter((a) => a.fallos.length);
    console.log(`  contraste y foco (es, 1288×641 y 390×844): ${malA.length ? "✗" : "✓"} ${a11y.reduce((s, a) => s + a.paradas.length, 0)} paradas del tabulador`);
    for (const a of malA) console.log(`      ${a.p} ${a.w}x${a.h}: ${a.fallos.slice(0, 4).join(" · ")}`);
  }
  if (controles.length) {
    console.log(`  controles negativos: ${controles.filter((c) => c.salta).length}/${CONTROLES_DE_LA_PASADA.length} saltan`);
    for (const c of controles) console.log(`      ${c.salta ? "✓" : "✗ NO SALTA"} ${c.nombre}${c.salta ? "" : ` (${c.fallos.join(" | ") || "sin fallos"})`}`);
  } else console.log("  controles negativos: sin ejecutar (el resultado no es válido)");
  console.log(`  peticiones rechazadas por no ser GET: ${rechazadas.length}${rechazadas.length ? " · " + rechazadas.slice(0, 3).join(" · ") : ""}`);
  for (const e of errores) console.log(`  ! ${e}`);
  console.log(`  ${((Date.now() - inicio) / 1000).toFixed(0)} s`);

  if (typeof args.json === "string") fs.writeFileSync(args.json, JSON.stringify({ medidas, a11y, controles, rechazadas, errores }, null, 1));
  const bien =
    !conFallos.length &&
    !errores.length &&
    conOfertaVista.size <= 1 &&
    !a11y.some((a) => a.fallos.length) &&
    (args["sin-controles"] ? false : controles.length === CONTROLES_DE_LA_PASADA.length && controles.every((c) => c.salta));
  salida = bien ? 0 : 1;
  console.log(bien ? "CUMPLE" : "NO CUMPLE");
} finally {
  try {
    cdp.ws.close();
  } catch {}
  matarChrome();
}
process.exit(salida);
