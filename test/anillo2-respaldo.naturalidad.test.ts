import { request as peticionHttp } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { AVISO_CAPTURA_CAIDA, REINTENTO_DE_CAPTURA_MS, RespaldoDeCaptura, esConexionRechazada, planDeAnillo2 } from "../gateway/anillo2.js";
import { arrancarGateway } from "../gateway/servidor.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";
import { SSE_COMPLETO, cerrarRecursos, dormir, hasta, pedir, servidor, type Recurso } from "./helpers/naturalidad.js";

/**
 * 1.2.9 · EL ESPÍA MUERE A MITAD DE SESIÓN (el incidente del 14-12-2026).
 *
 * Cadena de aquel día: Claude Code → gateway → espía de captura (:8402) →
 * api.anthropic.com. El espía (una herramienta de I+D, encadenada por
 * `~/.bvsala/anillo2.json`) murió con un reset de red, y el gateway, que solo
 * comprobaba que vivía al arrancar, respondió «502 upstream unreachable …
 * ECONNREFUSED 127.0.0.1:8402» a la sesión principal y a los subagentes hasta
 * que alguien relanzó el espía a mano.
 *
 * Ahora, y SOLO cuando el upstream lo impuso el enrolamiento: ante una conexión
 * rechazada la petición va directa al origen que habría habido sin encadenar,
 * se avisa una vez y se vuelve al espía cuando revive. Con un upstream elegido
 * por el usuario no cambia nada: su 502 es la respuesta correcta.
 */

let recursos: Recurso[] = [];
let warn: MockInstance;
beforeEach(() => {
  reiniciarAvisos();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  warn.mockRestore();
  await cerrarRecursos(recursos);
  recursos = [];
});

describe("1.2.9 · RespaldoDeCaptura — cuándo se prueba el espía y qué se dice", () => {
  it("el aviso es el del incidente, una vez por caída; se vuelve a probar cada 30 s y se dice cuando revive", () => {
    let ahora = 1_000_000;
    const avisos: string[] = [];
    const r = new RespaldoDeCaptura({ captura: "http://127.0.0.1:8402", avisar: (l) => avisos.push(l), now: () => ahora });
    expect(REINTENTO_DE_CAPTURA_MS).toBe(30_000);
    expect(r.caida).toBe(false);
    expect(r.intentarCaptura()).toBe(true);
    // Mientras responde, ni una línea.
    r.anotarRespuesta();
    expect(avisos).toEqual([]);

    r.anotarRechazo();
    expect(r.caida).toBe(true);
    expect(avisos).toEqual([
      "[bvsala gateway] capture proxy down; going direct, this traffic is not in the corpus " +
        "(http://127.0.0.1:8402 refused the connection; checked again every 30 s)",
    ]);
    expect(avisos[0]).toContain(AVISO_CAPTURA_CAIDA);
    // Dentro de los 30 s ni se prueba: todo va directo, sin más líneas.
    ahora += 29_999;
    expect(r.intentarCaptura()).toBe(false);
    ahora += 1;
    expect(r.intentarCaptura()).toBe(true);
    // Sigue caído: se anota, se espera otros 30 s, y NO se repite el aviso.
    r.anotarRechazo();
    expect(avisos).toHaveLength(1);
    expect(r.intentarCaptura()).toBe(false);
    ahora += 30_000;
    expect(r.intentarCaptura()).toBe(true);
    // Revive.
    r.anotarRespuesta();
    expect(r.caida).toBe(false);
    expect(avisos).toHaveLength(2);
    expect(avisos[1]).toBe("[bvsala gateway] capture proxy is back on http://127.0.0.1:8402 after 60 s; chaining again");
    expect(r.intentarCaptura()).toBe(true);
    // Una segunda caída es otra noticia: se vuelve a avisar.
    r.anotarRechazo();
    expect(avisos).toHaveLength(3);
  });

  it("esConexionRechazada: solo ECONNREFUSED (nada salió); un reset, un tiempo agotado o un corte NO", () => {
    const con = (code: string): TypeError => new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
    expect(esConexionRechazada(con("ECONNREFUSED"))).toBe(true);
    for (const otro of ["ECONNRESET", "ETIMEDOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_SOCKET", "EPIPE", "ENOTFOUND"]) {
      expect(esConexionRechazada(con(otro)), otro).toBe(false);
    }
    expect(esConexionRechazada(new TypeError("terminated"))).toBe(false);
    expect(esConexionRechazada(null)).toBe(false);
    expect(esConexionRechazada("ECONNREFUSED")).toBe(false);
    const varios = (codigos: string[]): TypeError =>
      new TypeError("fetch failed", { cause: new AggregateError(codigos.map((c) => Object.assign(new Error(c), { code: c }))) });
    expect(esConexionRechazada(varios(["ECONNREFUSED", "ECONNREFUSED"]))).toBe(true);
    expect(esConexionRechazada(varios(["ECONNREFUSED", "ECONNRESET"]))).toBe(false);
  });

  it("planDeAnillo2: el aviso del espía apagado ya no manda a un script que no existe, y hay línea corta para el cartel", () => {
    const base = { upstreamEnv: undefined, elisionEnv: undefined, hoyUtcIso: "2026-12-14" };
    const apagado = planDeAnillo2({ ...base, enrolamiento: { activo: true, espia: 8402 }, espiaVivo: false });
    expect(apagado.aviso).toBe(true);
    expect(apagado.linea).not.toContain("pnpm anillo2:espia");
    expect(apagado.linea).toContain("`node scripts/espia-anthropic.mjs 8402`");
    const vivo = planDeAnillo2({ ...base, enrolamiento: { activo: true, espia: 8402 }, espiaVivo: true });
    expect(vivo.upstream).toBe("http://127.0.0.1:8402");
    expect(vivo.lineaCorta).toBe(
      "A/B plan: chained to the capture proxy on :8402; if it stops listening, requests go direct to the provider and say so",
    );
    // La jerga del protocolo se queda en la línea larga (la de --verbose).
    expect(vivo.lineaCorta).not.toMatch(/dials|brazoDeSesion|arm /);
    expect(vivo.linea).toContain("context elision dials OFF");
    const delUsuario = planDeAnillo2({ ...base, upstreamEnv: "https://mi.proxy", enrolamiento: { activo: true, espia: 8402 }, espiaVivo: true });
    expect(delUsuario.upstream).toBeUndefined();
    expect(delUsuario.lineaCorta).toContain("upstream kept from the environment");
  });
});

describe("1.2.9 · el espía muere a mitad de sesión: el gateway va directo, avisa una vez y vuelve cuando revive", () => {
  /** El proveedor falso: cuenta lo que recibe y si le llegó por el espía (`x-via-espia`). */
  async function proveedor() {
    const recibidas: { via: string }[] = [];
    const s = await servidor(recursos, (req, res) => {
      recibidas.push({ via: req.headers["x-via-espia"] === "1" ? "espia" : "directo" });
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(SSE_COMPLETO);
    });
    return { puerto: s.puerto, recibidas };
  }
  /** El espía: un proxy que reenvía al proveedor marcando la petición. */
  function espia(puertoProveedor: number, puerto = 0) {
    return servidor(
      recursos,
      (req, res, cuerpo) => {
        const salida = peticionHttp(
          { host: "127.0.0.1", port: puertoProveedor, path: req.url, method: req.method, headers: { ...req.headers, "x-via-espia": "1" }, agent: false },
          (r) => {
            res.writeHead(r.statusCode ?? 502, r.headers);
            r.pipe(res);
          },
        );
        salida.on("error", () => res.destroy());
        salida.end(cuerpo);
      },
      puerto,
    );
  }
  const cerrar = (s: { server: import("node:http").Server }): Promise<void> =>
    new Promise((resolve) => {
      s.server.closeAllConnections();
      s.server.close(() => resolve());
    });

  it("⛔ con el upstream IMPUESTO por el enrolamiento: 200 con el espía muerto, un solo aviso, y de vuelta al espía cuando revive", async () => {
    const prov = await proveedor();
    let e = await espia(prov.puerto);
    const avisos: string[] = [];
    const lineas: string[] = [];
    const gw = await arrancarGateway({
      puerto: 0,
      upstream: `http://127.0.0.1:${e.puerto}`,
      respaldoDeCaptura: { directo: `http://127.0.0.1:${prov.puerto}`, reintentoMs: 400 },
      log: (l) => lineas.push(l),
      warn: (l) => avisos.push(l),
    });
    recursos.push(gw);

    // 1 · con el espía vivo, todo pasa por él.
    expect((await pedir(gw.puerto)).estado).toBe(200);
    expect(prov.recibidas.map((r) => r.via)).toEqual(["espia"]);
    expect(avisos).toEqual([]);

    // 2 · el espía muere a mitad de sesión.
    await cerrar(e);
    const tras = await pedir(gw.puerto);
    expect(tras.estado, tras.cuerpo).toBe(200);
    expect(tras.fin).toBe("end");
    expect(tras.cuerpo).toContain("message_stop");
    expect(prov.recibidas.map((r) => r.via)).toEqual(["espia", "directo"]);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain("capture proxy down; going direct, this traffic is not in the corpus");

    // 3 · más peticiones mientras sigue muerto: directas, medidas, y ni un aviso más.
    for (let i = 0; i < 3; i++) expect((await pedir(gw.puerto)).estado).toBe(200);
    expect(prov.recibidas.map((r) => r.via)).toEqual(["espia", "directo", "directo", "directo", "directo"]);
    expect(avisos).toHaveLength(1);
    expect(await hasta(() => gw.medicion().medidas === 5)).toBe(true);
    expect(lineas.join("\n")).not.toContain("upstream unreachable");

    // 4 · el espía revive en su puerto: pasada la espera, el tráfico vuelve a él y se dice.
    e = await espia(prov.puerto, e.puerto);
    await dormir(450);
    expect((await pedir(gw.puerto)).estado).toBe(200);
    expect(prov.recibidas.at(-1)!.via).toBe("espia");
    expect(avisos).toHaveLength(2);
    expect(avisos[1]).toMatch(/capture proxy is back on http:\/\/127\.0\.0\.1:\d+ after \d+ s; chaining again/);
    expect((await pedir(gw.puerto)).estado).toBe(200);
    expect(prov.recibidas.at(-1)!.via).toBe("espia");
    expect(avisos).toHaveLength(2);
  });

  it("⛔ NUNCA con un upstream elegido por el usuario: su proxy caído sigue siendo un 502 claro, y nada sale hacia otro sitio", async () => {
    const prov = await proveedor();
    const e = await espia(prov.puerto);
    const avisos: string[] = [];
    // Sin `respaldoDeCaptura`: es lo que pasa bin.ts con --upstream, la variable o un base URL heredado.
    const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${e.puerto}`, log: () => {}, warn: (l) => avisos.push(l) });
    recursos.push(gw);
    expect((await pedir(gw.puerto)).estado).toBe(200);
    await cerrar(e);
    const r = await pedir(gw.puerto);
    expect(r.estado).toBe(502);
    expect(JSON.parse(r.cuerpo).error.message).toContain("upstream unreachable");
    expect(prov.recibidas.map((x) => x.via)).toEqual(["espia"]);
    expect(avisos).toEqual([]);
  });

  it("solo ante una conexión RECHAZADA: si el espía acepta y corta (la petición pudo salir), no se reintenta por otro camino", async () => {
    const prov = await proveedor();
    // Un «espía» que acepta la petición y resetea el socket sin responder.
    const roto = await servidor(recursos, (req) => {
      req.socket.resetAndDestroy();
    });
    const avisos: string[] = [];
    const gw = await arrancarGateway({
      puerto: 0,
      upstream: `http://127.0.0.1:${roto.puerto}`,
      respaldoDeCaptura: { directo: `http://127.0.0.1:${prov.puerto}` },
      log: () => {},
      warn: (l) => avisos.push(l),
    });
    recursos.push(gw);
    const r = await pedir(gw.puerto);
    expect(r.estado).toBe(502);
    expect(prov.recibidas).toEqual([]);
    expect(avisos).toEqual([]);
  });
});
