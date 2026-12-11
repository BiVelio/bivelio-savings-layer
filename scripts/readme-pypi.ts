/**
 * LA PÁGINA DE PyPI ES LA DE GITHUB, MÁS LO DEL CLIENTE DE PYTHON.
 *
 * Decisión del CEO (11-12-2026): la página de `bivelio-savings-layer` en PyPI
 * tiene que ser igual que la de GitHub y la de npm «a nivel de imagen y textos
 * y completitud». PyPI pinta packages/python/README.md, así que ese fichero se
 * GENERA aquí a partir de:
 *
 *   - README.md (la raíz): el de GitHub y npm, ENTERO y en su orden, con sus
 *     imágenes (banner, anuncio, insignia de Peerlist, escudos, gracias);
 *   - packages/python/README-python.md: lo propio del cliente de Python, en dos
 *     secciones. «Python client on PyPI» (corta: pip install, import bvsala, qué
 *     mide y qué no) va tras el anuncio de UnTwice, antes de la raya que abre el
 *     título; «Python client reference» (API, ejemplos, requisitos) va al final,
 *     antes de la raya de «Thank you», para que la página acabe como la de GitHub.
 *
 * Lo que PyPI pinta distinto, y cómo se resuelve (comprobado con lo que usa
 * PyPI: readme-renderer[md] 46.0 con comrak 0.0.16, los que fija
 * pypi/warehouse en requirements/main.txt):
 *
 *   - Una ruta relativa en pypi.org da 404. Los enlaces relativos pasan a
 *     https://github.com/BiVelio/bivelio-savings-layer/blob/main/… y las
 *     imágenes relativas a raw.githubusercontent.com. Hoy el README raíz no
 *     tiene ninguno (test/readme-npm.test.ts lo exige por npm), pero el script
 *     no depende de eso.
 *   - Las anclas (#community-vs-cloud) se quedan: comrak pone a cada título el
 *     id `user-content-<ancla>` y readme_renderer reescribe cada `href="#…"` a
 *     ese prefijo, así que en PyPI llevan al mismo título que en GitHub.
 *     test/readme-pypi.test.ts comprueba que cada ancla tiene su título.
 *   - El HTML (<p align="center">, <img width>, <details>, <sub>…) sobrevive a
 *     la limpieza de readme_renderer (nh3): todo lo que usa el README está en su
 *     lista de etiquetas y atributos permitidos.
 *
 * Las dos secciones de Python van entre marcas `<!-- python-client:… -->`
 * (invisibles en GitHub y en PyPI): packages/python/tests/test_readme.py ejecuta
 * los bloques de Python que hay entre ellas.
 *
 * Uso, desde la raíz del repo:
 *
 *   pnpm exec tsx scripts/readme-pypi.ts           # escribe packages/python/README.md
 *   pnpm exec tsx scripts/readme-pypi.ts --check   # sale con 1 si no está al día
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = "https://github.com/BiVelio/bivelio-savings-layer";
export const BLOB = `${REPO}/blob/main/`;
export const RAW = "https://raw.githubusercontent.com/BiVelio/bivelio-savings-layer/main/";

export const RUTA_README_RAIZ = "README.md";
export const RUTA_FRAGMENTO_PYTHON = "packages/python/README-python.md";
export const RUTA_README_PYPI = "packages/python/README.md";

export const TITULO_INTRO = "## Python client on PyPI";
export const TITULO_REFERENCIA = "## Python client reference";
export const MARCA_INICIO = "<!-- python-client:start -->";
export const MARCA_FIN = "<!-- python-client:end -->";

const CABECERA = [
  "<!--",
  "GENERATED FILE: do not edit it by hand. This is the PyPI page of bivelio-savings-layer:",
  "README.md (the GitHub and npm README, whole and in order) plus the Python client sections",
  "of packages/python/README-python.md. Regenerate it from the repository root with",
  "  pnpm exec tsx scripts/readme-pypi.ts",
  "-->",
].join("\n");

/** ¿Es un destino que funciona tal cual fuera de GitHub (absoluto, correo o ancla)? */
const esAbsoluto = (destino: string): boolean => /^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(destino);

/** La ruta del repositorio a la que apunta `destino`, escrito en un fichero de la carpeta `base`. */
function rutaDelRepo(destino: string, base: string): string {
  const ruta = destino.startsWith("/") ? destino.slice(1) : posix.normalize(posix.join(base, destino));
  if (ruta.startsWith("..")) throw new Error(`«${destino}» sale del repositorio`);
  return ruta.replace(/^\.\//, "");
}

/** Aplica `cambio` a un trozo de línea, sin tocar el código en línea (`…`). */
const fueraDeCodigo = (linea: string, cambio: (trozo: string) => string): string =>
  linea
    .split(/(`+[^`]*`+)/)
    .map((trozo, i) => (i % 2 === 1 ? trozo : cambio(trozo)))
    .join("");

/**
 * Enlaces e imágenes relativos → absolutos, fuera de los bloques de código.
 * `base` es la carpeta del fichero de origen dentro del repo ("" para la raíz).
 * Primero las imágenes (a raw.githubusercontent.com); luego cualquier otro
 * destino relativo (a github.com/…/blob/main), también el de un enlace que
 * envuelve una imagen: `[![alt](img)](destino)`.
 */
export function absolutos(md: string, base = ""): string {
  const enlace = (d: string) => (esAbsoluto(d) ? d : BLOB + rutaDelRepo(d, base));
  const imagen = (d: string) => (esAbsoluto(d) ? d : RAW + rutaDelRepo(d, base));
  let enBloque = false;
  return md
    .split("\n")
    .map((linea) => {
      if (/^\s*(?:```|~~~)/.test(linea)) {
        enBloque = !enBloque;
        return linea;
      }
      if (enBloque) return linea;
      // Una definición de referencia (`[ref]: destino`) solo existe al principio de la
      // línea, nunca tras un trozo de código en línea: se mira la línea entera. Si el
      // destino es una imagen (`![alt][ref]`), va a raw.githubusercontent.com.
      const conDefinicion = linea.replace(/^(\s{0,3}\[[^\]]+\]:\s*)(\S+)/, (_m, antes: string, d: string) =>
        antes + (/\.(?:png|jpe?g|gif|svg|webp|avif)(?:[?#]|$)/i.test(d) ? imagen(d) : enlace(d)),
      );
      return fueraDeCodigo(conDefinicion, (t) =>
        t
          .replace(/!\[([^\]]*)\]\(([^)\s]+)/g, (_m, alt: string, d: string) => `![${alt}](${imagen(d)}`)
          .replace(/\]\(([^)\s]+)/g, (_m, d: string) => `](${enlace(d)}`)
          .replace(/\bsrc="([^"]+)"/g, (_m, d: string) => `src="${imagen(d)}"`)
          .replace(/\bsrcset="([^"]+)"/g, (_m, d: string) => `srcset="${d.split(/,\s*/).map((p) => p.replace(/^\S+/, imagen)).join(", ")}"`)
          .replace(/\bhref="([^"]+)"/g, (_m, d: string) => `href="${enlace(d)}"`),
      );
    })
    .join("\n");
}

/** Las dos secciones del fragmento de Python, sin el comentario que lo encabeza. */
export function seccionesDePython(fragmento: string): { intro: string; referencia: string } {
  const i = fragmento.indexOf(`${TITULO_INTRO}\n`);
  const r = fragmento.indexOf(`${TITULO_REFERENCIA}\n`);
  if (i < 0 || r < 0 || r < i) {
    throw new Error(`${RUTA_FRAGMENTO_PYTHON} necesita «${TITULO_INTRO}» y luego «${TITULO_REFERENCIA}»`);
  }
  return { intro: fragmento.slice(i, r).trim(), referencia: fragmento.slice(r).trim() };
}

/** Índices (en caracteres) de las líneas de `md` que están fuera de los bloques de código. */
function lineasFuera(md: string): { linea: string; desde: number }[] {
  const fuera: { linea: string; desde: number }[] = [];
  let enBloque = false;
  let desde = 0;
  for (const linea of md.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(linea)) enBloque = !enBloque;
    else if (!enBloque) fuera.push({ linea, desde });
    desde += linea.length + 1;
  }
  return fuera;
}

/** Una sección de Python entre sus marcas, separada por una línea en blanco de lo que la rodea. */
const envolver = (seccion: string) => `${MARCA_INICIO}\n\n${seccion}\n\n${MARCA_FIN}`;

/** Une trozos con UNA línea en blanco entre ellos, sin tocar nada de dentro de cada trozo. */
const unir = (...trozos: string[]) => `${trozos.map((t) => t.replace(/^\n+|\n+$/g, "")).join("\n\n")}\n`;

/** El README de PyPI: el de la raíz entero, con las dos secciones de Python en su sitio. */
export function readmeDePypi(readmeRaiz: string, fragmentoPython: string): string {
  const raiz = absolutos(readmeRaiz.replace(/\r\n/g, "\n"), "");
  const { intro, referencia } = seccionesDePython(absolutos(fragmentoPython.replace(/\r\n/g, "\n"), "packages/python"));
  const lineas = lineasFuera(raiz);

  // Tras el anuncio: la primera raya `---`, que va antes del título de la página.
  const raya = lineas.find((l) => l.linea.trim() === "---");
  const titulo = lineas.find((l) => /^<h1\b|^# /.test(l.linea));
  if (!raya || (titulo && titulo.desde < raya.desde)) {
    throw new Error("README.md ya no abre con el anuncio y una raya `---` antes del título: actualiza scripts/readme-pypi.ts");
  }

  // Al final, antes de la raya de «## Thank you» (o de su título, si no hay raya); sin «Thank you», al final del todo.
  const gracias = lineas.findIndex((l) => /^## Thank you\s*$/.test(l.linea));
  let alFinal = raiz.length;
  if (gracias >= 0) {
    const previas = lineas.slice(0, gracias).filter((l) => l.linea.trim() !== "");
    const anterior = previas[previas.length - 1];
    alFinal = anterior && anterior.linea.trim() === "---" ? anterior.desde : lineas[gracias]!.desde;
  }
  if (alFinal <= raya.desde) throw new Error("«## Thank you» está antes del título: actualiza scripts/readme-pypi.ts");

  return unir(
    CABECERA,
    raiz.slice(0, raya.desde),
    envolver(intro),
    raiz.slice(raya.desde, alFinal),
    envolver(referencia),
    raiz.slice(alFinal),
  );
}

/** Las secciones de Python de un README de PyPI ya generado (lo que hay entre las marcas). */
export function seccionesMarcadas(readmePypi: string): string[] {
  const fuera: string[] = [];
  let desde = readmePypi.indexOf(MARCA_INICIO);
  while (desde >= 0) {
    const hasta = readmePypi.indexOf(MARCA_FIN, desde);
    if (hasta < 0) break;
    fuera.push(readmePypi.slice(desde + MARCA_INICIO.length, hasta).trim());
    desde = readmePypi.indexOf(MARCA_INICIO, hasta);
  }
  return fuera;
}

/** El README de PyPI sin la cabecera ni las secciones de Python: tiene que ser el de la raíz. */
export function sinPython(readmePypi: string): string {
  const resto = readmePypi.startsWith(CABECERA) ? readmePypi.slice(CABECERA.length) : readmePypi;
  const trozos: string[] = [];
  let desde = 0;
  for (;;) {
    const i = resto.indexOf(MARCA_INICIO, desde);
    const f = i < 0 ? -1 : resto.indexOf(MARCA_FIN, i);
    if (f < 0) break;
    trozos.push(resto.slice(desde, i));
    desde = f + MARCA_FIN.length;
  }
  trozos.push(resto.slice(desde));
  return unir(...trozos.filter((t) => t.trim() !== ""));
}

function principal(): void {
  const raiz = fileURLToPath(new URL("..", import.meta.url));
  const leer = (ruta: string) => readFileSync(join(raiz, ruta), "utf8");
  const generado = readmeDePypi(leer(RUTA_README_RAIZ), leer(RUTA_FRAGMENTO_PYTHON));
  if (process.argv.includes("--check")) {
    if (leer(RUTA_README_PYPI) !== generado) {
      console.error(`${RUTA_README_PYPI} no está al día: pnpm exec tsx scripts/readme-pypi.ts`);
      process.exit(1);
    }
    console.log(`${RUTA_README_PYPI} está al día`);
    return;
  }
  writeFileSync(join(raiz, RUTA_README_PYPI), generado);
  console.log(`${RUTA_README_PYPI}: ${generado.split("\n").length - 1} líneas, ${Buffer.byteLength(generado)} bytes`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) principal();
