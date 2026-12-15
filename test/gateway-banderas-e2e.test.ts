import { createServer, type Server } from "node:http";

import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { cajaLimpia, exigirBinCompilado, lanzar, type Caja } from "./helpers/bvsala-proceso.js";

/**
 * paquete-H2 (auditoría del 15-12-2026), con el bin COMPILADO: lo que hace
 * `bvsala gateway` con una bandera de sí o no escrita como la escribe la gente.
 * Hasta la 1.2.9, `BVSALA_GATEWAY_OBSERVE_ONLY=true` arrancaba con las palancas
 * actuando y `BVSALA_GATEWAY_ELISION=off` con todas armadas, sin una palabra.
 */

const LISTO = /point your terminal at it.*\n/;

describe.skipIf(process.platform === "win32")("paquete-H2 · las banderas del gateway, de punta a punta", () => {
  let caja: Caja;
  let servidores: Server[] = [];
  beforeAll(() => exigirBinCompilado());
  afterEach(async () => {
    caja?.limpiar();
    for (const s of servidores) await new Promise((r) => s.close(r));
    servidores = [];
  });

  it("⛔ BVSALA_GATEWAY_OBSERVE_ONLY=true pone el modo solo-observar, como =1, sin avisos", async () => {
    caja = cajaLimpia();
    const p = lanzar(["gateway", "--port", "0"], caja.env({ BVSALA_GATEWAY_OBSERVE_ONLY: "true" }));
    try {
      await p.esperar(LISTO);
      const texto = p.stdout() + p.stderr();
      expect(texto).toContain("savings levers: OBSERVE-ONLY");
      expect(texto).not.toContain("is not a value this flag understands");
    } finally {
      p.matar();
    }
  });

  it("⛔ BVSALA_GATEWAY_ELISION=off apaga las palancas, como =0", async () => {
    caja = cajaLimpia();
    const p = lanzar(["gateway", "--port", "0", "--verbose"], caja.env({ BVSALA_GATEWAY_ELISION: "Off" }));
    try {
      await p.esperar(LISTO);
      const texto = p.stdout() + p.stderr();
      expect(texto).toContain("savings levers: OFF (BVSALA_GATEWAY_ELISION=0)");
      expect(texto).not.toContain("cache TTL tuning is the only one ON by default");
    } finally {
      p.matar();
    }
  });

  it("⛔ un valor que no se entiende: UNA línea por stderr que lo nombra y dice qué rige, y el gateway arranca con el valor por defecto", async () => {
    caja = cajaLimpia();
    const p = lanzar(
      ["gateway", "--port", "0", "--verbose"],
      caja.env({ BVSALA_GATEWAY_OBSERVE_ONLY: "si", BVSALA_GATEWAY_ELISION: "apagado" }),
    );
    try {
      await p.esperar(LISTO);
      const avisos = p.stderr().split("\n").filter((l) => l.includes("is not a value this flag understands"));
      expect(avisos).toEqual([
        '[bvsala] BVSALA_GATEWAY_OBSERVE_ONLY="si" is not a value this flag understands, so it is ignored and the default applies (off). Use 1/0, true/false, yes/no or on/off.',
        '[bvsala] BVSALA_GATEWAY_ELISION="apagado" is not a value this flag understands, so it is ignored and the default applies (on). Use 1/0, true/false, yes/no or on/off.',
      ]);
      const texto = p.stdout() + p.stderr();
      expect(texto).not.toContain("OBSERVE-ONLY");
      expect(texto).toContain("cache TTL tuning is the only one ON by default");
    } finally {
      p.matar();
    }
  });

  it("⛔ los envoltorios normalizan igual: `bvsala claude` con BVSALA_GATEWAY_LOG=yes enseña el log por petición, como =1", async () => {
    // Un proveedor falso local (nada sale a Internet) y un «claude» falso que
    // pide una vez a la base URL del envoltorio y sale.
    const upstream = await new Promise<number>((resolve) => {
      const s = createServer(async (req, res) => {
        for await (const _ of req) {
          /* consumir */
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "m", type: "message", model: "claude-sonnet-4-6", usage: { input_tokens: 20, output_tokens: 3 } }));
      });
      servidores.push(s);
      s.listen(0, "127.0.0.1", () => resolve((s.address() as { port: number }).port));
    });
    caja = cajaLimpia();
    caja.terminal(
      "claude",
      `fetch(process.env.ANTHROPIC_BASE_URL + "/v1/messages", {
         method: "POST",
         headers: { "content-type": "application/json", "x-api-key": "clave-inventada-de-prueba" },
         body: JSON.stringify({ model: "claude-sonnet-4-6", max_tokens: 5, messages: [{ role: "user", content: "hola" }] }),
       }).then(async (r) => { await r.text(); }, (e) => { console.error(String(e)); process.exit(3); });`,
    );
    const p = lanzar(["claude"], caja.env({ BVSALA_GATEWAY_UPSTREAM: `http://127.0.0.1:${upstream}`, BVSALA_GATEWAY_LOG: "yes" }));
    try {
      const fin = await p.salida;
      const err = p.stderr();
      expect(fin.code, err).toBe(0);
      expect(err).not.toContain("is not a value this flag understands");
      expect(err).toMatch(/\[gateway\] POST \/v1\/messages .*claude-sonnet-4-6 · \$/);
      expect(err).toContain("Per-request detail: the log lines above.");
    } finally {
      p.matar();
    }
  }, 30_000);
});
