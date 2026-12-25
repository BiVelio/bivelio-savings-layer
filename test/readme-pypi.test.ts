import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  BLOB,
  MARCA_FIN,
  MARCA_INICIO,
  RAW,
  REPO,
  RUTA_FRAGMENTO_PYTHON,
  RUTA_README_PYPI,
  RUTA_README_RAIZ,
  absolutos,
  readmeDePypi,
  seccionesMarcadas,
  sinPython,
} from "../scripts/readme-pypi.js";

/**
 * 11-12-2026 · LA PÁGINA DE PyPI ES LA DE GITHUB (decisión del CEO: «igualar
 * npm y PyPI a nivel de imagen y textos y completitud con GitHub»).
 *
 * packages/python/README.md, lo que pinta pypi.org, lo genera
 * scripts/readme-pypi.ts: el README.md de la raíz entero, en su orden, más las
 * dos secciones del cliente de Python de packages/python/README-python.md. Si
 * alguien toca el README de la raíz o el fragmento y no regenera, este test
 * falla: las dos páginas no se separan nunca.
 */

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const leer = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8");
const raiz = leer(RUTA_README_RAIZ);
const fragmento = leer(RUTA_FRAGMENTO_PYTHON);
const pypi = leer(RUTA_README_PYPI);

/** Ancla de un título, como la generan GitHub y comrak (el renderizador de PyPI): minúsculas, sin puntuación, espacios a guiones. */
function ancla(titulo: string): string {
  return titulo
    .replace(/`/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{Mn} _-]/gu, "")
    .replace(/ /g, "-");
}

/** Las anclas de los títulos markdown (`#`…`######`) fuera de los bloques de código, con el sufijo -1, -2… de los repetidos. */
function anclasDeTitulos(md: string): Set<string> {
  const vistas = new Map<string, number>();
  const fuera = new Set<string>();
  let enBloque = false;
  for (const linea of md.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(linea)) enBloque = !enBloque;
    else if (!enBloque && /^#{1,6} /.test(linea)) {
      const base = ancla(linea.replace(/^#{1,6} /, "").trim());
      const n = vistas.get(base) ?? 0;
      vistas.set(base, n + 1);
      fuera.add(n === 0 ? base : `${base}-${n}`);
    }
  }
  return fuera;
}

/** El texto de un markdown fuera de los bloques de código. */
function sinBloques(md: string): string {
  let enBloque = false;
  return md
    .split("\n")
    .filter((linea) => {
      if (/^\s*(?:```|~~~)/.test(linea)) {
        enBloque = !enBloque;
        return false;
      }
      return !enBloque;
    })
    .join("\n");
}

describe("la página de PyPI es el README de GitHub y npm, más el cliente de Python", () => {
  it("packages/python/README.md es exactamente lo que genera scripts/readme-pypi.ts (si falla: pnpm exec tsx scripts/readme-pypi.ts)", () => {
    expect(pypi).toBe(readmeDePypi(raiz, fragmento));
  });

  it("sin las secciones de Python queda el README de la raíz, entero y en su orden", () => {
    expect(sinPython(pypi)).toBe(absolutos(raiz));
    // Hoy el README de la raíz ya no tiene nada relativo (npm tampoco lo pinta): sale tal cual.
    expect(absolutos(raiz)).toBe(raiz);
  });

  it("las mismas imágenes que GitHub, en el mismo orden, y ninguna más", () => {
    const imagenes = (md: string) => [...md.matchAll(/<img\b[^>]*\bsrc="([^"]+)"|!\[[^\]]*\]\(([^)\s]+)/g)].map((m) => m[1] ?? m[2]);
    const deGithub = imagenes(raiz);
    for (const propia of ["untwice-banner.jpg", "untwice-de-la-idea.jpg", "peerlist-gracias-1200.webp"]) {
      expect(deGithub.some((s) => s?.endsWith(`docs/brand/${propia}`)), propia).toBe(true);
    }
    expect(deGithub.some((s) => s?.includes("project-week-rank-one"))).toBe(true);
    expect(deGithub.filter((s) => s?.startsWith("https://img.shields.io/")).length).toBeGreaterThanOrEqual(5);
    expect(imagenes(pypi)).toEqual(deGithub);
  });

  it("«Python client on PyPI» va tras el anuncio, antes del título; «Python client reference» al final, antes de «Thank you»", () => {
    const [intro, referencia, ...mas] = seccionesMarcadas(pypi);
    expect(mas).toEqual([]);
    expect(intro?.startsWith("## Python client on PyPI\n")).toBe(true);
    expect(referencia?.startsWith("## Python client reference\n")).toBe(true);
    const posicion = (s: string) => {
      const i = pypi.indexOf(s);
      expect(i, s).toBeGreaterThanOrEqual(0);
      return i;
    };
    expect(posicion("untwice-de-la-idea.jpg")).toBeLessThan(posicion("## Python client on PyPI"));
    expect(posicion("## Python client on PyPI")).toBeLessThan(posicion('<h1 align="center">UnTwice: the savings layer for your LLM bill</h1>'));
    expect(posicion("## Python client reference")).toBeGreaterThan(posicion("<summary><b>Requirements</b></summary>"));
    expect(posicion("## Python client reference")).toBeLessThan(posicion("## Thank you"));
    // La página acaba como la de GitHub.
    expect(pypi.trimEnd().endsWith(raiz.trimEnd().split("\n").at(-1)!)).toBe(true);
  });

  it("la sección corta dice lo que el README de Python ya decía: pip install, import bvsala, mide por el gateway, ahorra el SDK de TypeScript", () => {
    const intro = seccionesMarcadas(pypi)[0]!.replace(/\s+/g, " ");
    expect(intro).toContain("pip install bivelio-savings-layer");
    expect(intro).toContain("`bivelio-savings-layer` on PyPI and `bvsala` in your code (`import bvsala`)");
    expect(intro).toContain("Today only the TypeScript SDK serves repeated calls from its cache.");
    expect(intro).toContain("The Python package measures through the gateway; it saves nothing by itself.");
    expect(intro).toContain("](#python-client-reference)");
    // El resto de la página es la de GitHub, que habla del comando `bvsala` (gateway,
    // claude, doctor): ese comando es del paquete de npm, pip no lo instala (el wheel
    // no trae scripts de consola). La sección corta lo dice antes de que aparezca.
    expect(intro).toContain(
      "**pip gives you the client; the gateway comes from npm.** Start the gateway with `npx @bivelio/savings-layer gateway` (Anthropic, port 8402) or " +
        "`npx @bivelio/savings-layer gateway --upstream openai --port 8403` (OpenAI); it needs Node.js 20.19 or newer.",
    );
    expect(intro).toContain(
      "belong to the npm package [`@bivelio/savings-layer`](https://www.npmjs.com/package/@bivelio/savings-layer): " +
        "pip installs no `bvsala` command, only `import bvsala` and `python -m bvsala status` / `python -m bvsala report`.",
    );
    // Y nada de la página habla del comando `bvsala` ni de npx antes de esa sección.
    const antes = pypi.slice(0, pypi.indexOf(MARCA_INICIO));
    expect(antes).not.toMatch(/`bvsala [a-z]|\bnpx\b/);
    // Corta: el detalle va en la referencia del final.
    expect(intro.length).toBeLessThan(2_200);
  });

  it("la referencia conserva la API, los ejemplos, los requisitos y los errores del cliente", () => {
    const referencia = seccionesMarcadas(pypi)[1]!;
    for (const titulo of ["### Requirements", "### Install", "### Start a gateway", "### Use it", "#### Any other client", "### Errors", "### License"]) {
      expect(referencia, titulo).toContain(`\n${titulo}\n`);
    }
    expect(referencia.match(/^```python$/gm)).toHaveLength(3);
    for (const e of ["GatewayUnavailable", "LicenseInactive", "GatewayMismatch", "ReportNotFound"]) expect(referencia).toContain(`| \`${e}\` |`);
    // La versión oficial del paper es la de arXiv; Zenodo es el registro del mismo texto, con su DOI.
    expect(referencia).toContain("paper [arXiv:2612.39856](https://arxiv.org/abs/2612.39856) [cs.AI] (v1, the official version; same text as v2.3-r1 on Zenodo,");
    expect(referencia).toContain("DOI [10.5281/zenodo.24278852](https://doi.org/10.5281/zenodo.24278852)");
    // El DOI de arXiv aún no está registrado: no se cita.
    expect(pypi).not.toContain("10.48550");
  });
});

describe("lo que pypi.org no pinta como GitHub", () => {
  it("⛔ ningún enlace ni imagen relativos: en pypi.org darían 404", () => {
    const texto = sinBloques(pypi);
    const markdown = [...texto.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]!);
    const html = [...texto.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]!);
    // Y los destinos de las definiciones de referencia (`[ref]: destino`, para `[texto][ref]`).
    const definiciones = [...texto.matchAll(/^\s{0,3}\[[^\]]+\]:\s*(\S+)/gm)].map((m) => m[1]!);
    const relativos = [...markdown, ...html, ...definiciones].filter((u) => !/^(?:https?:|mailto:|#)/.test(u));
    expect(relativos).toEqual([]);
  });

  it("⛔ ningún ancla muerta: cada #ancla tiene su título (PyPI les pone el id user-content-<ancla> y reescribe el enlace)", () => {
    const titulos = anclasDeTitulos(pypi);
    const texto = sinBloques(pypi);
    const anclas = [...texto.matchAll(/\]\(#([^)\s]+)\)|\bhref="#([^"]+)"/g)].map((m) => (m[1] ?? m[2])!);
    expect(anclas.length).toBeGreaterThan(0);
    expect(anclas.filter((a) => !titulos.has(a))).toEqual([]);
  });

  it("las marcas de las secciones de Python son comentarios HTML (no se ven en GitHub ni en PyPI) y van emparejadas", () => {
    expect(pypi.split(MARCA_INICIO).length - 1).toBe(2);
    expect(pypi.split(MARCA_FIN).length - 1).toBe(2);
    expect(MARCA_INICIO).toMatch(/^<!--[\s\S]*-->$/);
    expect(MARCA_FIN).toMatch(/^<!--[\s\S]*-->$/);
  });

  it("absolutos(): las rutas relativas van a GitHub (enlaces) y a raw.githubusercontent.com (imágenes); lo demás no se toca", () => {
    const md = [
      "[Guía](docs/guias/medir.md#your-own-ab) · [Licencia](../../LICENSE) · [ancla](#community-vs-cloud) · [web](https://untwice.com) · [correo](mailto:a@b.c)",
      '![Diagrama](docs/brand/x.png) <img src="docs/brand/y.jpg" width="50%"> <a href="SECURITY.md">s</a> <a href="#x">x</a>',
      "[![insignia](docs/z.svg)](CHANGELOG.md)",
      "[ref]: NOTICE",
      "`[no](es-un-enlace.md)` y fuera [sí](es.md)",
      "`x` [a]: no-es-una-definicion.md",
      "[logo]: docs/brand/logo.svg",
      "```md",
      "[dentro](de-un-bloque.md)",
      "```",
    ].join("\n");
    const salida = absolutos(md, "packages/python").split("\n");
    expect(salida[0]).toBe(
      `[Guía](${BLOB}packages/python/docs/guias/medir.md#your-own-ab) · [Licencia](${BLOB}LICENSE) · [ancla](#community-vs-cloud) · [web](https://untwice.com) · [correo](mailto:a@b.c)`,
    );
    expect(salida[1]).toBe(
      `![Diagrama](${RAW}packages/python/docs/brand/x.png) <img src="${RAW}packages/python/docs/brand/y.jpg" width="50%"> <a href="${BLOB}packages/python/SECURITY.md">s</a> <a href="#x">x</a>`,
    );
    expect(salida[2]).toBe(`[![insignia](${RAW}packages/python/docs/z.svg)](${BLOB}packages/python/CHANGELOG.md)`);
    expect(salida[3]).toBe(`[ref]: ${BLOB}packages/python/NOTICE`);
    expect(salida[4]).toBe(`\`[no](es-un-enlace.md)\` y fuera [sí](${BLOB}packages/python/es.md)`);
    // Una definición de referencia solo va al principio de la línea; si es una imagen, a raw.
    expect(salida[5]).toBe("`x` [a]: no-es-una-definicion.md");
    expect(salida[6]).toBe(`[logo]: ${RAW}packages/python/docs/brand/logo.svg`);
    expect(salida.slice(7)).toEqual(["```md", "[dentro](de-un-bloque.md)", "```"]);
    expect(() => absolutos("[fuera](../../../x.md)", "packages/python")).toThrow(/sale del repositorio/);
    expect(BLOB).toBe(`${REPO}/blob/main/`);
  });
});

describe("la ficha de PyPI (pyproject) tiene lo que tienen GitHub y npm", () => {
  const py = leer("packages/python/pyproject.toml");
  const npm = JSON.parse(leer("package.json")) as {
    homepage: string;
    bugs: { url: string };
    keywords: string[];
    bin: Record<string, string>;
    engines: { node: string };
  };
  const urls = Object.fromEntries(
    [...py.slice(py.indexOf("[project.urls]"), py.indexOf("\n[", py.indexOf("[project.urls]") + 1)).matchAll(/^"?([^"=\n]+?)"? = "([^"]+)"$/gm)].map((m) => [m[1]!, m[2]!]),
  );

  it("los enlaces del proyecto: web, documentación, repositorio, cambios, incidencias, precios, privacidad, las redes de UnTwice y el paquete de npm", () => {
    expect(urls).toEqual({
      Homepage: "https://untwice.com",
      // La página del cliente en GitHub: el README de GitHub entero más la referencia de Python.
      Documentation: `${REPO}/tree/main/packages/python#readme`,
      Repository: REPO,
      Changelog: `${BLOB}CHANGELOG.md`,
      Issues: `${REPO}/issues`,
      Pricing: "https://untwice.com/en/pricing/",
      Privacy: "https://untwice.com/en/privacy/",
      // Las cuentas de UnTwice (13-12-2026), las mismas que el pie de la web y el README.
      X: "https://x.com/UnTwiceDev",
      LinkedIn: "https://www.linkedin.com/company/untwice",
      "TypeScript SDK and gateway (npm)": "https://www.npmjs.com/package/@bivelio/savings-layer",
    });
    // Los mismos que npm: su homepage y su bugs.url.
    expect(urls.Homepage).toBe(npm.homepage);
    expect(urls.Issues).toBe(npm.bugs.url);
    // El README de la raíz no documenta el cliente (`import bvsala`); esta página sí.
    expect(raiz).not.toContain("import bvsala");
    expect(pypi).toContain("import bvsala");
    // PyPI rechaza la subida con una etiqueta de más de 32 caracteres (warehouse/forklift/metadata.py).
    for (const etiqueta of Object.keys(urls)) expect(etiqueta.length, etiqueta).toBeLessThanOrEqual(32);
  });

  it("pip no instala ningún comando: el `bvsala` de la página es el de npm (lo dice la sección corta)", () => {
    expect(py).not.toMatch(/^\[project\.(?:scripts|gui-scripts|entry-points)/m);
    expect(npm.bin).toEqual({ bvsala: "./dist/gateway/bin.js" });
    expect(npm.engines.node).toBe(">=20.19.0");
  });

  it("las palabras clave de npm están en PyPI, en su orden, salvo las que solo son del paquete de npm (y gateway, que es a lo que habla el cliente)", () => {
    const keywords = JSON.parse(/^keywords = (\[.*\])$/m.exec(py)![1]!) as string[];
    // 1.2.8: npm anuncia también lo que es del paquete de npm y no del cliente de Python
    // (la caché del SDK, la caché de prompts que colocan el SDK y el gateway, TypeScript).
    // Esas no pasan a PyPI: el cliente mide a través del gateway y no ahorra por sí mismo.
    const SOLO_DE_NPM = ["caching", "prompt-caching", "typescript"];
    for (const k of SOLO_DE_NPM) expect(npm.keywords, k).toContain(k);
    expect(keywords).toEqual(npm.keywords.filter((k) => !SOLO_DE_NPM.includes(k)));
    expect(keywords).toContain("gateway");
    // Lo que no es de este paquete no se anuncia: el cliente no cachea ni envuelve agentes de código.
    for (const k of [...SOLO_DE_NPM, "claude-code", "cursor"]) expect(keywords).not.toContain(k);
  });
});
