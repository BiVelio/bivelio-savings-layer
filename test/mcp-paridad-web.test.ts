import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { HERRAMIENTAS, buscarPrecio } from "../gateway/mcp.js";
import { CATALOGO, SIN_FILA_PROPIA, clavesRetiradas } from "../src/pricing/catalogo.js";

/**
 * LOS DOS `price_lookup` DAN LA MISMA RESPUESTA: el de `bvsala mcp`
 * (gateway/mcp.ts) y el del conector público de mcp.untwice.com
 * (apps/web/lib/mcp). Quien use los dos ve los mismos estados, campos y textos,
 * y cambiar un nombre después de publicar rompería a quien ya lo lea.
 *
 * La web no importa de gateway/ ni de src/, así que cada uno lleva su copia: esto
 * las compara enteras. El local puede decir MÁS, y solo en tres sitios: `scope`,
 * el final de `note` (el gateway y BVSALA_PRICES_FILE) y lo que pide `date`.
 */

const WEB = new URL("../apps/web/lib/mcp/herramientas.ts", import.meta.url);

interface HerramientaWeb {
  name: string;
  title: string;
  description: string;
  inputSchema: { properties: Record<string, unknown>; required?: string[] };
}
interface ModuloWeb {
  HERRAMIENTAS: readonly HerramientaWeb[];
  llamarHerramienta(nombre: string, args: Record<string, unknown>, ahora: number): { content: { text: string }[]; isError: boolean } | null;
}

// Hasta que el conector público esté en esta rama no hay con qué comparar.
describe.skipIf(!existsSync(WEB))("price_lookup: el local y el público dicen lo mismo", () => {
  const modulo = () => import(/* @vite-ignore */ WEB.href) as Promise<ModuloWeb>;

  it("el título, la descripción (el local añade detrás) y los argumentos que comparten", async () => {
    const web = (await modulo()).HERRAMIENTAS.find((h) => h.name === "price_lookup")!;
    const local = HERRAMIENTAS.find((h) => h.name === "price_lookup")!;
    expect(local.title).toBe(web.title);
    expect(local.description.startsWith(`${web.description} `)).toBe(true);
    const { date, ...compartidos } = local.inputSchema.properties;
    expect(date).toBeDefined();
    expect(compartidos).toEqual(web.inputSchema.properties);
    expect(local.inputSchema.required).toEqual(web.inputSchema.required);
  });

  it("la respuesta entera, para cada clave, cada forma de escribir el id, con y sin promptTokens, en tres días con y sin cambio de precio", async () => {
    const { llamarHerramienta } = await modulo();
    const sufijos = ["", "-2026-01-01", "-20260101", "-2026-0101", "-202601-01", "-2026-02-30", "-2099-01-01", "-0613", "-latest", "-chat-latest", "-preview", "-preview-05-20", "-mini", ":free", "-9", ".5", "_x"];
    const ids = [...Object.keys(CATALOGO), ...clavesRetiradas(), ...SIN_FILA_PROPIA].flatMap((k) => [...sufijos.map((x) => k + x), `openai/${k}`, k.toUpperCase()]);
    ids.push("gpt-4o-2024-05-13", "gpt-4-1106-vision-preview", "gpt-4-0125-preview", "gpt-3.5-turbo-0613", "constructor", "__proto__", "zz", "gpt-9", "x".repeat(200));
    const estados = new Map<string, number>();
    for (const dia of ["2026-12-17", "2026-12-31", "2027-01-01"]) {
      const ahora = Date.parse(`${dia}T12:00:00Z`);
      for (const model of ids) {
        for (const args of [{ model }, { model, promptTokens: 150_000 }] as Record<string, string | number>[]) {
          const que = `${JSON.stringify(args)} ${dia}`;
          const w = JSON.parse(llamarHerramienta("price_lookup", args, ahora)!.content[0]!.text) as Record<string, unknown>;
          const r = buscarPrecio(args, ahora);
          if (r.tipo !== "resultado") throw new Error(`${que}: ${r.mensaje}`);
          const { scope, note, ...local } = r.datos;
          const { note: notaWeb, ...publica } = w;
          expect(scope, que).toEqual({ readOnly: true, gateway: null, network: false });
          expect(local, que).toEqual(publica);
          expect(Object.keys(local), que).toEqual(Object.keys(publica));
          expect((note as string).startsWith(notaWeb as string), `${que}\n${String(note)}\n${String(notaWeb)}`).toBe(true);
          estados.set(local.status as string, (estados.get(local.status as string) ?? 0) + 1);
        }
      }
    }
    expect([...estados.keys()].sort()).toEqual(["no_price_that_day", "not_in_catalog", "priced"]);
  }, 180_000);
});
