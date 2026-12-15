import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { TERMINALES_CON_ENVOLTORIO } from "../gateway/envoltorios.js";
import { sufijoDeSesion } from "../gateway/servidor.js";
import { BIN, cajaLimpia, exigirBinCompilado, lanzar, type Caja } from "./helpers/bvsala-proceso.js";
import { SSE_COMPLETO, cerrarRecursos, hasta, pedir, servidor, type Recurso } from "./helpers/naturalidad.js";

/**
 * 1.2.9 · LO QUE VE QUIEN ARRANCA Y QUIEN LEE EL LOG.
 *
 *  · El cartel de fábrica eran seis o siete líneas largas con jerga interna
 *    («context elision dials OFF», «sibling model routing: OFF», «per-turn
 *    effort: OFF») antes de poder trabajar. Ahora es corto; el detalle sale con
 *    `--verbose` o BVSALA_GATEWAY_LOG=1. Lo que el gateway HACE no cambia.
 *  · Las líneas por petición no llevaban hora ni sesión: con tres subagentes en
 *    paralelo no se sabía de quién era cada una ni cuándo ocurrió.
 *  · El encadenado al espía de la casa, de punta a punta con el bin compilado.
 *
 * Se ejecuta el bin compilado, sin claves, con HOME vacío y proveedores falsos.
 */

/** El cuerpo que manda el terminal falso del test del envoltorio. */
const CUERPO_SESION = JSON.stringify({ model: "claude-sonnet-4-6", max_tokens: 50, stream: true, messages: [{ role: "user", content: "hola" }] });

const JERGA = /context elision dials|sibling model routing|per-turn effort|licence channel|brazoDeSesion/;

describe("1.2.9 · sufijoDeSesion — de quién es cada línea del log", () => {
  it("los 8 primeros caracteres de la sesión de Claude Code y del subagente; nunca otra cabecera", () => {
    expect(sufijoDeSesion({ "x-claude-code-session-id": "1a2b3c4d-aaaa-bbbb-cccc-000000000000" })).toBe(" · session 1a2b3c4d");
    expect(
      sufijoDeSesion({ "x-claude-code-session-id": "1a2b3c4d-aaaa-bbbb-cccc-000000000000", "x-claude-code-agent-id": "9f8e7d6c5b4a" }),
    ).toBe(" · session 1a2b3c4d · agent 9f8e7d6c");
    expect(sufijoDeSesion({})).toBe("");
    // Ni la autorización ni la clave del proveedor son «identidad de sesión».
    expect(sufijoDeSesion({ authorization: "Bearer sk-ant-oat01-secreto", "x-api-key": "sk-ant-api03-secreto", cookie: "a=b" })).toBe("");
    // Un valor raro (espacios, saltos de línea: inyección en el log) no se imprime.
    expect(sufijoDeSesion({ "x-claude-code-session-id": "abc\n[gateway] POST falso" })).toBe("");
    expect(sufijoDeSesion({ "x-claude-code-session-id": "con espacio" })).toBe("");
  });
});

describe.skipIf(process.platform === "win32")("1.2.9 · el cartel de arranque, corto por defecto", () => {
  let caja: Caja;
  let recursos: Recurso[] = [];
  beforeAll(() => exigirBinCompilado());
  afterEach(async () => {
    caja?.limpiar();
    await cerrarRecursos(recursos);
    recursos = [];
  });

  // La segunda línea del cartel corto: lo que antes eran tres (modo comunitario, medición y palancas).
  const SEGUNDA =
    "[bvsala gateway] COMMUNITY MODE (open core): free, nothing sent to BiVelio - every request is measured on this machine with the " +
    "provider's own usage; on a Claude or ChatGPT subscription this run only measures (the one default lever, cache " +
    "TTL tuning, only acts on Anthropic API-key traffic that asks for the 1-hour cache). Full detail: ";

  it("⛔ `bvsala gateway` de fábrica: exactamente DOS líneas (dónde escucha; qué hace y cómo apuntar el terminal); sin jerga, y dice que con suscripción solo mide", async () => {
    caja = cajaLimpia();
    // Con un Node al día: sin el arreglo de seguridad hay además un aviso por
    // stderr, y ese lo prueba test/node-sin-arreglo.test.ts.
    const p = lanzar(["gateway", "--port", "0"], caja.env(caja.node("24.22.1")));
    try {
      await p.esperar(/point your terminal at it.*\n/);
      const lineas = (p.stdout() + p.stderr()).split("\n").filter((l) => l.trim() !== "");
      // Dos, no dos y una tercera: la receta para apuntar el terminal (que sin
      // envoltorio hace falta) cierra la segunda línea.
      expect(lineas, lineas.join("\n")).toHaveLength(2);
      expect(lineas[0]).toMatch(/^\[bvsala gateway\] v1\.2\.10 listening on http:\/\/127\.0\.0\.1:(\d+) → https:\/\/api\.anthropic\.com$/);
      const puerto = /127\.0\.0\.1:(\d+)/.exec(lineas[0]!)![1];
      expect(lineas[1]).toBe(
        `${SEGUNDA}--verbose or BVSALA_GATEWAY_LOG=1 · point your terminal at it (or use \`bvsala ${TERMINALES_CON_ENVOLTORIO.join("|")}\`):  ` +
          `ENABLE_TOOL_SEARCH=true ANTHROPIC_BASE_URL=http://127.0.0.1:${puerto} claude   ·   bvsala doctor for the others`,
      );
      expect(lineas.join("\n")).not.toMatch(JERGA);
      // El anillo 2 (I+D de la casa) viaja en el paquete pero sin ~/.bvsala/anillo2.json
      // no dice ni hace nada: ni una palabra suya, y el destino es el proveedor.
      expect(lineas.join("\n")).not.toMatch(/A\/B plan|capture proxy|anillo/i);
      expect(p.stderr()).toBe("");
    } finally {
      p.matar();
    }
  });

  it("⛔ `bvsala gateway --upstream openai` de fábrica: también DOS líneas, con la receta del SDK de OpenAI", async () => {
    caja = cajaLimpia();
    const p = lanzar(["gateway", "--port", "0", "--upstream", "openai"], caja.env());
    try {
      await p.esperar(/point your SDK at it.*\n/);
      const lineas = p.stdout().split("\n").filter((l) => l.trim() !== "");
      expect(lineas, lineas.join("\n")).toHaveLength(2);
      expect(lineas[1]).toMatch(/^\[bvsala gateway\] COMMUNITY MODE .* Full detail: --verbose or BVSALA_GATEWAY_LOG=1 · point your SDK at it: base_url=http:\/\/127\.0\.0\.1:\d+\/v1 /);
    } finally {
      p.matar();
    }
  });

  it("⛔ `bvsala claude` de fábrica: exactamente DOS líneas antes de dar paso al terminal", () => {
    caja = cajaLimpia();
    caja.terminal("claude", "");
    const r = spawnSync(process.execPath, [BIN, "claude", "-p", "hola"], { env: caja.env(), encoding: "utf8", timeout: 20_000 });
    expect(r.status, r.stderr).toBe(0);
    const cartel = r.stderr.split("\n").filter((l) => l.startsWith("[bvsala gateway]"));
    expect(cartel, r.stderr).toHaveLength(2);
    expect(cartel[0]).toMatch(/^\[bvsala gateway\] v1\.2\.10 listening on http:\/\/127\.0\.0\.1:\d+ → https:\/\/api\.anthropic\.com$/);
    expect(cartel[1]).toBe(`${SEGUNDA}BVSALA_GATEWAY_LOG=1`);
  });

  it("⛔ BVSALA_PRICES_FILE se dice AL ARRANCAR: un fichero roto avisa antes de la primera petición, y uno bueno dice qué modelos tarifa", async () => {
    caja = cajaLimpia();
    const roto = join(caja.dir, "roto.json");
    writeFileSync(roto, "esto no es JSON");
    const p = lanzar(["gateway", "--port", "0"], caja.env({ BVSALA_PRICES_FILE: roto }));
    try {
      await p.esperar(/point your terminal at it.*\n/);
      const avisos = p.stderr().split("\n").filter((l) => l.includes("BVSALA_PRICES_FILE"));
      expect(avisos, p.stderr()).toHaveLength(1);
      expect(avisos[0]).toContain(`[bvsala] BVSALA_PRICES_FILE=${roto}: `);
      expect(avisos[0]).toContain("No hand-set price is in use.");
    } finally {
      p.matar();
    }
    const bueno = join(caja.dir, "precios.json");
    writeFileSync(
      bueno,
      JSON.stringify({
        schema: "bvsala.prices.v1",
        models: { "claude-nuevo-9-9": { inputPerMTok: 3, outputPerMTok: 15 }, "claude-sonnet-4-6": { inputPerMTok: 1, outputPerMTok: 2 } },
      }),
    );
    const q = lanzar(["gateway", "--port", "0"], caja.env({ BVSALA_PRICES_FILE: bueno }));
    try {
      await q.esperar(/point your terminal at it.*\n/);
      expect(q.stderr()).toContain(`[bvsala] BVSALA_PRICES_FILE=${bueno}: 1 model(s) priced by you (claude-nuevo-9-9). These are your figures, not verified list prices`);
      expect(q.stderr()).toContain('"claude-sonnet-4-6" is ignored: the built-in catalogue already prices that model');
    } finally {
      q.matar();
    }
    // Sin la variable, ni una palabra (el test de fábrica de arriba exige stderr vacío).
  }, 30_000);

  it("`--verbose` (y BVSALA_GATEWAY_LOG=1) enseñan el detalle de siempre: el estado de cada palanca", async () => {
    caja = cajaLimpia();
    for (const [args, extra] of [
      [["gateway", "--port", "0", "--verbose"], {}],
      [["gateway", "--verbose", "--port=0"], {}],
      [["gateway", "--port", "0"], { BVSALA_GATEWAY_LOG: "1" }],
    ] as const) {
      const p = lanzar([...args], caja.env(extra));
      try {
        await p.esperar(/point your terminal at it.*\n/);
        const texto = p.stdout() + p.stderr();
        expect(texto).toContain("savings levers (community mode: free, no key needed): cache TTL tuning is the only one ON by default");
        expect(texto).toContain("context elision dials OFF (BVSALA_GATEWAY_DIALES_ELISION=1 turns them on)");
        expect(texto).toContain("sibling model routing: OFF (BVSALA_GATEWAY_SIBLING_MODEL=1 turns it on)");
        expect(texto).toContain("per-turn effort: OFF (BVSALA_GATEWAY_EFFORT=low|medium turns it on)");
        expect(texto).toContain("metering: LOCAL ONLY (community mode, no BiVelio service key)");
        expect(texto).not.toContain("levers: one is on by default");
        expect(texto).not.toContain("COMMUNITY MODE (open core): free, nothing sent to BiVelio - every request");
        expect(texto).toContain("COMMUNITY MODE (open core): no BiVelio keys set - free, zero telemetry, nothing sent to BiVelio");
      } finally {
        p.matar();
      }
    }
  }, 30_000);

  it("lo que el usuario tocó se sigue diciendo sin --verbose: una palanca pedida confirma su estado, y un aviso sale siempre", async () => {
    caja = cajaLimpia();
    const p = lanzar(["gateway", "--port", "0"], caja.env({ BVSALA_GATEWAY_SIBLING_MODEL: "1", BVSALA_GATEWAY_EFFORT: "altisimo" }));
    try {
      await p.esperar(/point your terminal at it.*\n/);
      expect(p.stdout()).toMatch(/sibling model routing: ARMED/);
      // Un nivel que no existe es un AVISO: por stderr, con o sin detalle.
      expect(p.stderr()).toContain('per-turn effort: NOT ARMED — "altisimo" is not a level');
      expect(p.stdout()).toContain("on a Claude or ChatGPT subscription this run only measures");
    } finally {
      p.matar();
    }
    const q = lanzar(["gateway", "--port", "0"], caja.env({ BVSALA_GATEWAY_ELISION: "0" }));
    try {
      await q.esperar(/point your terminal at it.*\n/);
      expect(q.stdout()).toContain("savings levers: OFF (BVSALA_GATEWAY_ELISION=0)");
      expect(q.stdout()).not.toContain("the one default lever");
      // Con algo tocado, cada cosa vuelve a decir su línea: la de modo comunitario y la de medición, enteras.
      expect(q.stdout()).toContain("COMMUNITY MODE (open core): no BiVelio keys set - free, zero telemetry, nothing sent to BiVelio");
      expect(q.stdout()).toContain("metering: LOCAL ONLY - every request is measured on this machine");
    } finally {
      q.matar();
    }
  }, 30_000);

  it("`bvsala claude` de fábrica: el mismo cartel corto por stderr, y manda al detalle por la variable (no por un flag del terminal)", () => {
    caja = cajaLimpia();
    caja.terminal("claude", "");
    const r = spawnSync(process.execPath, [BIN, "claude", "-p", "hola"], { env: caja.env(), encoding: "utf8", timeout: 20_000 });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("on a Claude or ChatGPT subscription this run only measures");
    expect(r.stderr).toContain("Full detail: BVSALA_GATEWAY_LOG=1");
    expect(r.stderr).not.toContain("--verbose");
    expect(r.stderr).not.toMatch(JERGA);
  });

  it("`--help` documenta --verbose y BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS con su defecto de 600 s", () => {
    const r = spawnSync(process.execPath, [BIN, "--help"], { encoding: "utf8", timeout: 20_000 });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("gateway [--port N] [--upstream U] [--verbose]");
    const plano = r.stdout.replace(/\s+/g, " ");
    expect(plano).toContain("BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS How long the gateway waits for the provider, in milliseconds");
    expect(plano).toContain("Default 600000 (600 s, what the official Anthropic SDK waits); 0 removes the limit.");
    expect(plano).toContain('"upstream timed out after N s"');
  });

  it("un BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS ilegible es un error ANTES de arrancar nada; un flag desconocido sigue siéndolo", () => {
    caja = cajaLimpia();
    const r = spawnSync(process.execPath, [BIN, "gateway", "--port", "0"], {
      env: caja.env({ BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS: "10min" }),
      encoding: "utf8",
      timeout: 20_000,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS must be a whole number of milliseconds");
    expect(r.stdout).not.toContain("listening");
    const errata = spawnSync(process.execPath, [BIN, "gateway", "--verbos"], { env: caja.env(), encoding: "utf8", timeout: 20_000 });
    expect(errata.status).toBe(1);
    expect(errata.stderr).toContain("unknown option --verbos");
  });

  it("⛔ BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS llega al gateway: un proveedor colgado da 504 «upstream timed out after 1 s»", async () => {
    caja = cajaLimpia();
    const up = await servidor(recursos, () => {});
    const p = lanzar(["gateway", "--port", "0", "--upstream", `http://127.0.0.1:${up.puerto}`], caja.env({ BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS: "1000" }));
    try {
      const m = await p.esperar(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
      const r = await pedir(Number(m[1]));
      expect(r.estado).toBe(504);
      expect(JSON.parse(r.cuerpo).error.message).toContain("upstream timed out after 1 s");
      expect(r.ms).toBeLessThan(6000);
    } finally {
      p.matar();
    }
  }, 30_000);

  it("⛔ cada línea del log por petición lleva la hora ISO delante y la sesión (y el subagente) detrás; jamás la credencial", async () => {
    caja = cajaLimpia();
    const up = await servidor(recursos, (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(SSE_COMPLETO);
    });
    const p = lanzar(["gateway", "--port", "0", "--upstream", `http://127.0.0.1:${up.puerto}`], caja.env());
    try {
      const m = await p.esperar(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
      const puerto = Number(m[1]);
      const comunes = { "x-api-key": "sk-ant-api03-NOSEDEBEVER0123456789", authorization: "Bearer sk-ant-oat01-TAMPOCOSEDEBEVER" };
      const antes = Date.now();
      await pedir(puerto, { cabeceras: { ...comunes, "x-claude-code-session-id": "11112222-3333-4444-5555-666677778888" } });
      await pedir(puerto, {
        cabeceras: { ...comunes, "x-claude-code-session-id": "11112222-3333-4444-5555-666677778888", "x-claude-code-agent-id": "aaaabbbbccccdddd" },
      });
      await pedir(puerto, { cabeceras: comunes });
      const deLog = (): string[] => p.stdout().split("\n").filter((l) => l.includes("[gateway] POST /v1/messages"));
      expect(await hasta(() => deLog().length === 3, 5000), p.stdout()).toBe(true);
      const [principal, subagente, otro] = deLog();
      const forma = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z) \[gateway\] POST \/v1\/messages .*claude-sonnet-4-6 · \$[\d.]+ \(in 12, .*out 7\)/;
      expect(principal).toMatch(forma);
      expect(principal!.endsWith(" · session 11112222")).toBe(true);
      expect(subagente).toMatch(forma);
      expect(subagente!.endsWith(" · session 11112222 · agent aaaabbbb")).toBe(true);
      // Otro cliente, sin esas cabeceras: la hora y nada más.
      expect(otro).toMatch(forma);
      expect(otro).not.toMatch(/session|agent/);
      // La hora es la de la petición (UTC), no un adorno.
      const t = Date.parse(forma.exec(principal!)![1]!);
      expect(t).toBeGreaterThanOrEqual(antes - 1000);
      expect(t).toBeLessThanOrEqual(Date.now() + 1000);
      expect(p.stdout() + p.stderr()).not.toMatch(/NOSEDEBEVER|sk-ant-/);
    } finally {
      p.matar();
    }
  }, 30_000);
});

describe.skipIf(process.platform === "win32")("1.2.9 · el anillo 2 de punta a punta con el bin compilado: el espía muere a mitad de sesión", () => {
  let caja: Caja;
  let recursos: Recurso[] = [];
  beforeAll(() => exigirBinCompilado());
  afterEach(async () => {
    caja?.limpiar();
    await cerrarRecursos(recursos);
    recursos = [];
  });

  /**
   * El origen directo del gateway es https://api.anthropic.com y en una prueba
   * no se llama a un proveedor real: un módulo precargado desvía ese origen (y
   * solo ese) al proveedor falso, dentro del proceso del gateway.
   */
  function precargaQueDesvia(dir: string, puertoFalso: number): string {
    const ruta = join(dir, "desviar.mjs");
    writeFileSync(
      ruta,
      `const real = globalThis.fetch;
       globalThis.fetch = (url, init) => {
         const u = new URL(String(url));
         if (u.origin === "https://api.anthropic.com") {
           return real("http://127.0.0.1:${puertoFalso}" + u.pathname + u.search, { ...init, headers: { ...init.headers, "x-directo": "1" } });
         }
         return real(url, init);
       };`,
    );
    return `--import ${pathToFileURL(ruta).href}`;
  }

  async function montar() {
    caja = cajaLimpia();
    const recibidas: string[] = [];
    const prov = await servidor(recursos, (req, res) => {
      recibidas.push(req.headers["x-directo"] === "1" ? "directo" : "espia");
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(SSE_COMPLETO);
    });
    // El «espía»: reenvía al proveedor falso sin marcar nada.
    const espia = await servidor(recursos, async (req, res, cuerpo) => {
      const r = await fetch(`http://127.0.0.1:${prov.puerto}${req.url}`, { method: "POST", body: cuerpo, headers: { "content-type": "application/json" } });
      res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "text/plain" });
      res.end(Buffer.from(await r.arrayBuffer()));
    });
    mkdirSync(join(caja.dir, "home", ".bvsala"), { recursive: true });
    writeFileSync(join(caja.dir, "home", ".bvsala", "anillo2.json"), JSON.stringify({ activo: true, espia: espia.puerto }));
    return { recibidas, prov, espia, nodeOptions: precargaQueDesvia(caja.dir, prov.puerto) };
  }
  const matarEspia = (espia: { server: import("node:http").Server }): Promise<void> =>
    new Promise((resolve) => {
      espia.server.closeAllConnections();
      espia.server.close(() => resolve());
    });

  it("⛔ encadenado por ~/.bvsala/anillo2.json: con el espía muerto las peticiones siguen dando 200, con UN aviso por stderr", async () => {
    const { recibidas, espia, nodeOptions } = await montar();
    const p = lanzar(["gateway", "--port", "0"], caja.env({ NODE_OPTIONS: nodeOptions }));
    try {
      const m = await p.esperar(/listening on http:\/\/127\.0\.0\.1:(\d+) → http:\/\/127\.0\.0\.1:(\d+)/);
      expect(Number(m[2])).toBe(espia.puerto);
      await p.esperar(/point your terminal at it.*\n/);
      // El cartel corto dice que está encadenado y qué pasa si el espía cae; la jerga del A/B, solo con --verbose.
      expect(p.stdout()).toContain(`A/B plan: chained to the capture proxy on :${espia.puerto}; if it stops listening, requests go direct`);
      expect(p.stdout()).not.toMatch(JERGA);
      const puerto = Number(m[1]);

      expect((await pedir(puerto)).estado).toBe(200);
      expect(recibidas).toEqual(["espia"]);

      await matarEspia(espia);
      for (let i = 0; i < 3; i++) {
        const r = await pedir(puerto);
        expect(r.estado, r.cuerpo).toBe(200);
        expect(r.cuerpo).toContain("message_stop");
      }
      expect(recibidas).toEqual(["espia", "directo", "directo", "directo"]);
      const avisos = p.stderr().split("\n").filter((l) => l.includes("capture proxy down"));
      expect(avisos, p.stderr()).toHaveLength(1);
      expect(avisos[0]).toContain("[bvsala gateway] capture proxy down; going direct, this traffic is not in the corpus");
      expect(p.stdout() + p.stderr()).not.toContain("upstream unreachable");
    } finally {
      p.matar();
    }
  }, 30_000);

  it("⛔ encadenado por la VARIABLE (la función `claude` de la shell de la casa: BVSALA_GATEWAY_UPSTREAM=http://127.0.0.1:<espía>): mismo respaldo", async () => {
    const { recibidas, espia, nodeOptions } = await montar();
    const p = lanzar(
      ["gateway", "--port", "0"],
      caja.env({ NODE_OPTIONS: nodeOptions, BVSALA_GATEWAY_UPSTREAM: `http://127.0.0.1:${espia.puerto}` }),
    );
    try {
      const m = await p.esperar(/listening on http:\/\/127\.0\.0\.1:(\d+) → http:\/\/127\.0\.0\.1:(\d+)/);
      expect(Number(m[2])).toBe(espia.puerto);
      await p.esperar(/A\/B plan: .*\n/);
      expect(p.stdout()).toContain(`A/B plan: chained to the capture proxy on :${espia.puerto} (by BVSALA_GATEWAY_UPSTREAM); if it stops listening, requests go direct`);
      const puerto = Number(m[1]);
      expect((await pedir(puerto)).estado).toBe(200);
      expect(recibidas).toEqual(["espia"]);

      await matarEspia(espia);
      for (let i = 0; i < 3; i++) {
        const r = await pedir(puerto);
        expect(r.estado, r.cuerpo).toBe(200);
        expect(r.cuerpo).toContain("message_stop");
      }
      expect(recibidas).toEqual(["espia", "directo", "directo", "directo"]);
      const avisos = p.stderr().split("\n").filter((l) => l.includes("capture proxy down"));
      expect(avisos, p.stderr()).toHaveLength(1);
      expect(p.stdout() + p.stderr()).not.toContain("upstream unreachable");
    } finally {
      p.matar();
    }
  }, 30_000);

  it("⛔ el camino exacto del incidente: `bvsala claude` lanzado con BVSALA_GATEWAY_UPSTREAM=<espía> (la función de la shell); el espía muere y la sesión sigue", async () => {
    const { recibidas, espia, nodeOptions } = await montar();
    const senal = join(caja.dir, "espia-muerto");
    const primera = join(caja.dir, "primera-hecha");
    // Un «Claude Code» falso: una petición, espera a que el test mate al espía, y otras dos.
    caja.terminal(
      "claude",
      `const fs = require("node:fs");
       const pedir = async () => {
         const r = await fetch(process.env.ANTHROPIC_BASE_URL + "/v1/messages", { method: "POST", headers: { "content-type": "application/json" }, body: ${JSON.stringify(CUERPO_SESION)} });
         await r.text();
         return r.status;
       };
       (async () => {
         const estados = [await pedir()];
         fs.writeFileSync(${JSON.stringify(primera)}, "1");
         while (!fs.existsSync(${JSON.stringify(senal)})) await new Promise((r) => setTimeout(r, 20));
         estados.push(await pedir(), await pedir());
         process.stdout.write("ESTADOS " + estados.join(",") + "\\n");
       })();`,
    );
    const p = lanzar(["claude"], caja.env({ NODE_OPTIONS: nodeOptions, BVSALA_GATEWAY_UPSTREAM: `http://127.0.0.1:${espia.puerto}` }));
    try {
      expect(await hasta(() => existsSync(primera), 10_000), p.stderr()).toBe(true);
      await matarEspia(espia);
      writeFileSync(senal, "1");
      const fin = await p.salida;
      expect(fin.code, p.stderr()).toBe(0);
      expect(p.stdout()).toBe("ESTADOS 200,200,200\n");
      expect(recibidas).toEqual(["espia", "directo", "directo"]);
      expect(p.stderr()).toContain(`chained to the capture proxy on :${espia.puerto} (by BVSALA_GATEWAY_UPSTREAM)`);
      expect(p.stderr().split("\n").filter((l) => l.includes("capture proxy down"))).toHaveLength(1);
      expect(p.stderr()).not.toContain("upstream unreachable");
    } finally {
      p.matar();
    }
  }, 30_000);

  it("⛔ la variable apuntando a OTRO puerto local (un proxy del usuario) no es el espía: si cae, 502 y nada sale hacia otro sitio", async () => {
    const { recibidas, prov, nodeOptions } = await montar();
    // Un proxy propio del usuario, que no es el del enrolamiento.
    const suyo = await servidor(recursos, async (req, res, cuerpo) => {
      const r = await fetch(`http://127.0.0.1:${prov.puerto}${req.url}`, { method: "POST", body: cuerpo, headers: { "content-type": "application/json" } });
      res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "text/plain" });
      res.end(Buffer.from(await r.arrayBuffer()));
    });
    const p = lanzar(
      ["gateway", "--port", "0"],
      caja.env({ NODE_OPTIONS: nodeOptions, BVSALA_GATEWAY_UPSTREAM: `http://127.0.0.1:${suyo.puerto}` }),
    );
    try {
      const m = await p.esperar(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
      await p.esperar(/point your client at.*\n/);
      const puerto = Number(m[1]);
      expect((await pedir(puerto)).estado).toBe(200);
      await matarEspia(suyo);
      const r = await pedir(puerto);
      expect(r.estado).toBe(502);
      expect(recibidas).toEqual(["espia"]);
      expect(p.stderr()).not.toContain("capture proxy down");
    } finally {
      p.matar();
    }
  }, 30_000);

  it("⛔ con --upstream elegido por el usuario (aunque exista el enrolamiento): si ese destino cae, 502 y NADA sale hacia otro sitio", async () => {
    const { recibidas, espia, nodeOptions } = await montar();
    const p = lanzar(["gateway", "--port", "0", "--upstream", `http://127.0.0.1:${espia.puerto}`], caja.env({ NODE_OPTIONS: nodeOptions }));
    try {
      const m = await p.esperar(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
      await p.esperar(/point your client at.*\n/);
      const puerto = Number(m[1]);
      expect((await pedir(puerto)).estado).toBe(200);
      await matarEspia(espia);
      const r = await pedir(puerto);
      expect(r.estado).toBe(502);
      expect(JSON.parse(r.cuerpo).error.message).toContain("upstream unreachable");
      expect(recibidas).toEqual(["espia"]);
      expect(p.stderr()).not.toContain("capture proxy down");
    } finally {
      p.matar();
    }
  }, 30_000);
});
