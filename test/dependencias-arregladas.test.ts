import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

/**
 * LAS DEPENDENCIAS CON FALLO CONOCIDO NO VUELVEN (auditoría de seguridad,
 * 2026-12-15). Cada fila es la primera versión sin los avisos conocidos ese
 * día. Se mira TODA versión que haya en el lockfile, no solo la que pide
 * package.json: las transitivas (`next` fija su propio postcss, next-intl trae
 * intl-localematcher) son justo las que vuelven sin que nadie las pida.
 *
 * No sustituye a `pnpm audit`: los avisos de next-intl y de formatjs, los dos
 * que llegaban a producción, solo estaban en los repositorios de sus autores y
 * `pnpm audit` no los enseñaba.
 */

const MINIMOS: Record<string, Record<string, string>> = {
  "apps/web/pnpm-lock.yaml": {
    "next-intl": "4.17.3", // GHSA-xg96-vg5r-gpm6 y GHSA-xccw-x2vr-f6qm
    "@formatjs/intl-localematcher": "0.10.4", // GHSA-g699-h2pw-8w42
    sharp: "0.35.5", // GHSA-wq5f-xc86-pv6w
    postcss: "8.5.23", // GHSA-fxqj-rqcc-2cmp
  },
  "pnpm-lock.yaml": {
    "@langchain/langgraph": "1.4.21", // GHSA-wp87-994x-j95x
    "@langchain/langgraph-sdk": "1.12.3", // GHSA-432w-3h3v-2pv4
    "@opentelemetry/resources": "2.12.1", // GHSA-qrww-3xmv-qhgm
    "cross-spawn": "7.1.1", // GHSA-w3gc-668g-rf8f
    hono: "4.13.27", // GHSA-j3r2-rrfw-mq2r
    "js-yaml": "3.15.3", // GHSA-2xrw-5p2q-h55j
    postcss: "8.5.23", // GHSA-fxqj-rqcc-2cmp
    qs: "6.16.2", // GHSA-w4cr-vjpx-p82q
    re2js: "2.8.7", // GHSA-gg6h-894w-4m9c
    undici: "7.30.4", // GHSA-fgj4-8x8v-fqhm
    vite: "6.4.6", // GHSA-p4f5-76q4-ffq7
    ws: "8.23.2", // GHSA-w7p6-25gg-jppr
  },
};

/** Todas las versiones de cada paquete en la sección `packages:` del lockfile. */
function versiones(lock: string): Map<string, string[]> {
  const paquetes = lock.slice(lock.indexOf("\npackages:\n"), lock.indexOf("\nsnapshots:\n"));
  const mapa = new Map<string, string[]>();
  for (const [, nombre, version] of paquetes.matchAll(/^ {2}'?(@?[^@\s']+)@(\d[^:'(]*)'?:$/gm)) {
    mapa.set(nombre!, [...(mapa.get(nombre!) ?? []), version!]);
  }
  return mapa;
}

/** ¿`v` es igual o posterior a `minimo`? Una previa (`8.5.23-rc.1`) va antes que su versión. */
function llegaA(v: string, minimo: string): boolean {
  const [nucleo, previa] = v.split("-", 2);
  const a = nucleo!.split(".").map(Number);
  const b = minimo.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return previa === undefined;
}

describe("ninguna dependencia vulnerable conocida vuelve a los lockfiles", () => {
  for (const [ruta, minimos] of Object.entries(MINIMOS)) {
    const instaladas = versiones(readFileSync(fileURLToPath(new URL(`../${ruta}`, import.meta.url)), "utf8"));

    for (const [paquete, minimo] of Object.entries(minimos)) {
      it(`⛔ ${ruta}: ${paquete} ≥ ${minimo}`, () => {
        // Si ya no está, no hay nada que proteger: borra su fila.
        const suyas = instaladas.get(paquete) ?? [];
        expect(suyas, `${paquete} no aparece en ${ruta}`).not.toEqual([]);
        expect(suyas.filter((v) => !llegaA(v, minimo)), `${paquete} vulnerable en ${ruta}`).toEqual([]);
      });
    }
  }
});
