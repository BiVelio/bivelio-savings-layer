import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

/**
 * scripts/espia-anthropic.mjs — el espía del anillo 2 (I+D de la casa, no va en
 * el paquete). El 14-12-2026 UN reset de la conexión con el proveedor lo mató y
 * dejó en 502 a todas las sesiones encadenadas. Estas verjas lo arrancan de
 * verdad contra un proveedor falso local: un corte de red, un cliente que
 * corta, un log o una captura que no se pueden escribir… nada lo tumba ni lo
 * deja colgado, y lo que graba queda 600/700.
 *
 * Sin red: todo en 127.0.0.1, con HOME temporal. Jamás toca ~/.bvsala-f0.
 */
const ESPIA = fileURLToPath(new URL("../scripts/espia-anthropic.mjs", import.meta.url));
const SCRIPTS = fileURLToPath(new URL("../scripts", import.meta.url));
const CLAVE = "clave-FALSA-de-prueba-0123456789";
const duerme = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SSE = "text/event-stream";
const ev = (tipo: string, extra = "") => `event: ${tipo}\ndata: {"type":"${tipo}"${extra}}\n\n`;

/** Proveedor falso: el modo va en la cabecera x-fake-mode. */
function proveedorFalso() {
  const estado = { cuelgan: 0, soltadas: 0, cabeceras: [] as http.IncomingHttpHeaders[] };
  const server = http.createServer((req, res) => {
    req.resume();
    req.on("error", () => {});
    res.on("error", () => {});
    req.on("end", () => {
      const modo = req.headers["x-fake-mode"] ?? "ok";
      estado.cabeceras.push(req.headers);
      if (modo === "json") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ type: "message", usage: { input_tokens: 3, output_tokens: 2 } }));
        return;
      }
      if (modo === "cuelga") {
        estado.cuelgan += 1;
        req.socket.on("close", () => {
          estado.cuelgan -= 1;
          estado.soltadas += 1;
        });
        return;
      }
      res.writeHead(200, { "content-type": SSE });
      res.write(ev("message_start", ',"message":{"usage":{"input_tokens":10,"output_tokens":1}}'));
      res.write(ev("content_block_delta"));
      setTimeout(() => {
        if (modo === "rst-sse") return void res.socket?.resetAndDestroy();
        if (modo === "fin-limpio-sin-stop") return void res.end();
        if (modo === "error-sse") return void res.end(ev("error", ',"error":{"type":"overloaded_error"}'));
        res.write(ev("message_delta", ',"usage":{"output_tokens":42}'));
        res.end(ev("message_stop"));
      }, 40);
    });
  });
  return new Promise<{ puerto: number; estado: typeof estado; cierra: () => void }>((ok) =>
    server.listen(0, "127.0.0.1", () =>
      ok({
        puerto: (server.address() as net.AddressInfo).port,
        estado,
        cierra: () => {
          server.closeAllConnections();
          server.close();
        },
      }),
    ),
  );
}

const puertoLibre = () =>
  new Promise<number>((ok) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => ok(p));
    });
  });

async function escucha(puerto: number, ms = 5000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const si = await new Promise<boolean>((ok) => {
      const s = net.connect(puerto, "127.0.0.1");
      s.on("connect", () => (s.destroy(), ok(true)));
      s.on("error", () => ok(false));
    });
    if (si) return true;
    await duerme(40);
  }
  return false;
}

type Visto = { status?: number; completa?: boolean; corte?: string; sinRespuesta?: string; texto: string };
function pide(puerto: number, modo: string, { cierra = false, cuerpo = '{"model":"x","messages":[{"role":"user","content":"hola"}]}' } = {}) {
  return new Promise<Visto>((ok) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: puerto,
        path: "/v1/messages",
        method: "POST",
        agent: cierra ? false : new http.Agent({ keepAlive: true, maxSockets: 1 }),
        headers: { "content-type": "application/json", "x-api-key": CLAVE, "x-fake-mode": modo, "content-length": Buffer.byteLength(cuerpo) },
      },
      (res) => {
        let texto = "";
        res.on("data", (c) => (texto += c));
        res.on("error", (e: NodeJS.ErrnoException) => ok({ status: res.statusCode, corte: e.code ?? e.message, texto }));
        res.on("close", () => ok({ status: res.statusCode, completa: res.complete, corte: res.complete ? undefined : "cerrada-sin-fin", texto }));
      },
    );
    req.setTimeout(4000, () => req.destroy(new Error("timeout-cliente")));
    req.on("error", (e: NodeJS.ErrnoException) => ok({ sinRespuesta: e.code ?? e.message, texto: "" }));
    req.end(cuerpo);
  });
}

/** El cliente anuncia 100 000 B, manda 2 000 y hace RST. */
function subidaCortada(puerto: number) {
  return new Promise<void>((ok) => {
    const s = net.connect(puerto, "127.0.0.1", () => {
      s.write(`POST /v1/messages HTTP/1.1\r\nhost: x\r\ncontent-type: application/json\r\ncontent-length: 100000\r\n\r\n${"{".padEnd(2000, " ")}`);
      setTimeout(() => (s.resetAndDestroy(), ok()), 60);
    });
    s.on("error", () => ok());
  });
}

const montados: { dir: string; para: () => Promise<unknown> }[] = [];

async function monta(opts: { pre?: string; env?: Record<string, string>; preparar?: (home: string) => void } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "bvsala-espia-"));
  const home = join(dir, "home");
  mkdirSync(home);
  opts.preparar?.(home);
  const up = await proveedorFalso();
  const puerto = await puertoLibre();
  let log = "";
  const hijo: ChildProcess = spawn("/bin/sh", ["-c", `${opts.pre ? `${opts.pre}; ` : ""}exec "${process.execPath}" "${ESPIA}" ${puerto}`], {
    stdio: ["ignore", "pipe", "pipe"],
    // Sin suelo de disco por defecto: un runner con poco sitio no cambia el resultado.
    env: { PATH: process.env.PATH ?? "", HOME: home, BVSALA_ESPIA_UPSTREAM: `http://127.0.0.1:${up.puerto}`, BVSALA_ESPIA_MIN_LIBRE: "0", ...opts.env },
  });
  let salida: number | NodeJS.Signals | null | undefined;
  hijo.on("exit", (c, s) => (salida = c ?? s));
  hijo.stdout?.on("data", (c) => (log += c));
  hijo.stderr?.on("data", (c) => (log += c));
  const arriba = await escucha(puerto);
  const capturas = join(home, ".bvsala-f0");
  const m = {
    dir,
    home,
    capturas,
    puerto,
    up,
    hijo,
    arriba,
    vivo: () => salida === undefined,
    log: () => log,
    ficheros: () => (existsSync(capturas) && lstatSync(capturas).isDirectory() ? readdirSync(capturas).filter((f) => /^captura-.*\.jsonl$/.test(f)) : []),
    /** Registros válidos de todas las capturas, y cuántas líneas no son JSON. */
    registros: () => {
      const out: Record<string, any>[] = [];
      let rotas = 0;
      for (const f of m.ficheros()) {
        for (const l of readFileSync(join(capturas, f), "utf8").split("\n").filter(Boolean)) {
          try {
            out.push(JSON.parse(l));
          } catch {
            rotas += 1;
          }
        }
      }
      return { registros: out, rotas };
    },
    para: async () => {
      if (salida === undefined) hijo.kill("SIGTERM");
      for (let i = 0; i < 50 && salida === undefined; i++) await duerme(20);
      if (salida === undefined) hijo.kill("SIGKILL");
      up.cierra();
      return salida;
    },
  };
  montados.push(m);
  return m;
}

afterEach(async () => {
  for (const m of montados.splice(0)) {
    await m.para();
    rmSync(m.dir, { recursive: true, force: true });
  }
});

const modo = (ruta: string) => (lstatSync(ruta).mode & 0o777).toString(8);

describe("espia-anthropic.mjs — un corte no tumba el proceso", () => {
  it("⛔ RST del proveedor a mitad de SSE: sigue vivo, el cliente ve el corte, la siguiente funciona y la captura lo registra", async () => {
    const m = await monta();
    const cortada = await pide(m.puerto, "rst-sse");
    expect(cortada.status).toBe(200);
    expect(cortada.corte).toBeTruthy(); // jamás una respuesta truncada entregada como completa
    await duerme(100);
    expect(m.vivo()).toBe(true);
    const buena = await pide(m.puerto, "ok");
    expect(buena.completa).toBe(true);
    expect(buena.texto).toContain("message_stop");
    await m.para();
    const { registros, rotas } = m.registros();
    expect(rotas).toBe(0);
    expect(registros).toHaveLength(2);
    const [corte, entera] = registros as [Record<string, any>, Record<string, any>];
    expect(corte.error).toMatch(/terminated|ECONNRESET/);
    expect(corte.corte.fase).toBe("respuesta-proveedor");
    expect(corte.corte.sse.eventos.message_start).toBe(1);
    // Un registro cortado NO lleva los campos que el arnés lee como respuesta completa.
    expect("sse" in corte).toBe(false);
    expect("responseBodyBase64" in corte).toBe(false);
    expect(entera.sse.eventos.message_stop).toBe(1);
    expect(entera.responseBodyBase64).toBeTruthy();
    // Las credenciales no llegan a disco ni al log.
    expect(corte.requestHeaders["x-api-key"]).toBe("«presente, redactado»");
    expect(JSON.stringify(registros)).not.toContain(CLAVE);
    expect(m.log()).not.toContain(CLAVE);
  });

  it("⛔ el cliente corta a mitad de la subida: sigue vivo y queda registrado", async () => {
    const m = await monta();
    await subidaCortada(m.puerto);
    await duerme(150);
    expect(m.vivo()).toBe(true);
    expect((await pide(m.puerto, "ok")).completa).toBe(true);
    await m.para();
    const cortado = m.registros().registros.find((r) => r.error);
    expect(cortado?.corte.fase).toBe("subida-cliente");
    expect(cortado?.requestBytes).toBe(2000);
  });

  it("⛔ 20 cortes seguidos y 20 concurrentes (mitad del proveedor, mitad del cliente): vivo, sin excepciones sueltas", async () => {
    const m = await monta();
    const uno = (i: number) => (i % 2 ? subidaCortada(m.puerto).then(() => null) : pide(m.puerto, "rst-sse"));
    const vistos: (Visto | null)[] = [];
    for (let i = 0; i < 20; i++) vistos.push(await uno(i));
    vistos.push(...(await Promise.all(Array.from({ length: 20 }, (_, i) => uno(i)))));
    await duerme(300);
    expect(m.vivo()).toBe(true);
    expect(vistos.filter((v) => v?.completa)).toHaveLength(0);
    expect(vistos.filter((v) => v?.corte)).toHaveLength(20);
    const buenas = await Promise.all(Array.from({ length: 5 }, () => pide(m.puerto, "ok")));
    expect(buenas.filter((b) => b.completa)).toHaveLength(5);
    await m.para();
    const { registros } = m.registros();
    expect(registros).toHaveLength(45);
    expect(registros.filter((r) => r.error)).toHaveLength(40);
    expect(m.log()).not.toMatch(/no recogida|no manejado|fuera del manejador/);
  });

  it("⛔ «Connection: close» del cliente no convierte un RST en respuesta completa (las cabeceras de salto no se reenvían)", async () => {
    const m = await monta();
    const v = await pide(m.puerto, "rst-sse", { cierra: true });
    expect(v.corte).toBeTruthy();
    expect(m.up.estado.cabeceras[0]?.connection).not.toBe("close");
    await m.para();
    expect(m.registros().registros[0]?.corte?.fase).toBe("respuesta-proveedor");
  });

  it("un SSE que acaba LIMPIO sin message_stop es un corte; si acaba con un evento error, es una respuesta entera", async () => {
    const m = await monta();
    const sinFinal = await pide(m.puerto, "fin-limpio-sin-stop");
    expect(sinFinal.corte).toBeTruthy();
    const conError = await pide(m.puerto, "error-sse");
    expect(conError.completa).toBe(true);
    await m.para();
    const [a, b] = m.registros().registros;
    expect(a?.error).toMatch(/sin message_stop/);
    expect("sse" in (a ?? {})).toBe(false);
    expect(b?.sse.eventos.error).toBe(1);
  });

  it("si el cliente se va antes de que el proveedor conteste, la petición al proveedor se suelta y queda registrada", async () => {
    const m = await monta();
    await Promise.all(
      Array.from(
        { length: 10 },
        () =>
          new Promise<void>((ok) => {
            const s = net.connect(m.puerto, "127.0.0.1", () => {
              s.write("POST /v1/messages HTTP/1.1\r\nhost: x\r\nx-fake-mode: cuelga\r\ncontent-length: 2\r\n\r\n{}");
              setTimeout(() => s.resetAndDestroy(), 150);
            });
            s.on("close", () => ok());
            s.on("error", () => ok());
          }),
      ),
    );
    for (let i = 0; i < 50 && m.up.estado.soltadas < 10; i++) await duerme(40);
    expect(m.up.estado).toMatchObject({ cuelgan: 0, soltadas: 10 });
    const { registros } = m.registros(); // ANTES de parar: no esperan al tiempo límite de undici
    expect(registros.filter((r) => /cliente se fue/.test(r.error ?? ""))).toHaveLength(10);
  });
});

describe("espia-anthropic.mjs — ni el log ni la captura pueden pararlo", () => {
  it("⛔ con la tubería del log cerrada sigue contestando (antes: bucle sin fin en el manejador global)", async () => {
    const m = await monta();
    m.hijo.stdout?.destroy();
    m.hijo.stderr?.destroy();
    await duerme(50);
    for (let i = 0; i < 12; i++) expect((await pide(m.puerto, "json")).status).toBe(200);
    expect(m.vivo()).toBe(true);
    await m.para();
    expect(m.registros().registros).toHaveLength(12);
  });

  // `ulimit -f` da EFBIG en macOS (node ignora SIGXFSZ); en otros sistemas la
  // señal puede matar al proceso antes de llegar al código que se prueba.
  it.skipIf(process.platform !== "darwin")("⛔ con el log y la captura sin poder escribirse (tope de tamaño = disco lleno) sigue contestando", async () => {
    const m = await monta({ pre: "ulimit -f 1" });
    expect(m.arriba).toBe(true);
    for (let i = 0; i < 12; i++) expect((await pide(m.puerto, "json")).status).toBe(200);
    expect(m.vivo()).toBe(true);
  });

  it("⛔ una captura que se rompe no contamina la siguiente: se abre un fichero nuevo y se dice", async () => {
    // Tope de 8 KiB por fichero: el 3.er o 4.º registro no cabe.
    const m = await monta({ pre: "ulimit -f 16" });
    for (let i = 0; i < 12; i++) expect((await pide(m.puerto, "ok")).completa).toBe(true);
    await m.para();
    const { registros, rotas } = m.registros();
    expect(m.ficheros().length).toBeGreaterThan(1);
    expect(registros).toHaveLength(12); // ninguno perdido: el que no cupo entró en la captura nueva
    expect(rotas).toBeGreaterThan(0); // la línea a medias se queda sola al final de la vieja
    expect(m.log()).toMatch(/no puedo escribir la captura .*pruebo en una captura nueva/);
  }, 15_000);

  it("⛔ sin poder grabar sigue reenviando, cuenta lo perdido y vuelve a grabar solo cuando puede", async () => {
    const m = await monta({ env: { BVSALA_ESPIA_MAX_CAPTURA: "1" } }); // cada registro, fichero nuevo
    expect((await pide(m.puerto, "ok")).completa).toBe(true);
    await duerme(100);
    renameSync(m.capturas, `${m.capturas}.apartada`);
    writeFileSync(m.capturas, "en el sitio de la carpeta hay un fichero");
    for (let i = 0; i < 4; i++) expect((await pide(m.puerto, "ok")).completa).toBe(true);
    await duerme(100);
    expect(m.log()).toMatch(/CAPTURA PARADA: 1 registros sin grabar/);
    rmSync(m.capturas);
    renameSync(`${m.capturas}.apartada`, m.capturas);
    await duerme(5200); // el reintento va espaciado (5 s)
    expect((await pide(m.puerto, "ok")).completa).toBe(true);
    await duerme(100);
    expect(m.log()).toMatch(/CAPTURA REANUDADA en .* tras 4 registros sin grabar/);
    expect(m.registros()).toMatchObject({ rotas: 0, registros: { length: 2 } });
  }, 20_000);

  it("arranca aunque no pueda abrir la captura (antes salía con 1 y launchd lo relanzaba cada 10 s)", async () => {
    const m = await monta({ preparar: (home) => writeFileSync(join(home, ".bvsala-f0"), "soy un fichero") });
    expect(m.arriba).toBe(true);
    expect((await pide(m.puerto, "ok")).completa).toBe(true);
    expect(m.log()).toMatch(/SIN CAPTURA/);
  });

  it("suelo de disco: con menos libre que BVSALA_ESPIA_MIN_LIBRE no graba, lo dice y sigue reenviando", async () => {
    const m = await monta({ env: { BVSALA_ESPIA_MIN_LIBRE: "1000000000000000" } });
    for (let i = 0; i < 3; i++) expect((await pide(m.puerto, "ok")).completa).toBe(true);
    await duerme(100);
    expect(m.log()).toMatch(/CAPTURA PARADA: 1 registros sin grabar.*BVSALA_ESPIA_MIN_LIBRE/);
    expect(m.registros().registros).toHaveLength(0);
  });

  it("rota la captura por tamaño sin perder ni partir registros", async () => {
    const m = await monta({ env: { BVSALA_ESPIA_MAX_CAPTURA: "5000" } });
    for (let i = 0; i < 8; i++) expect((await pide(m.puerto, "ok")).completa).toBe(true);
    await m.para();
    expect(m.ficheros().length).toBeGreaterThan(2);
    expect(m.registros()).toMatchObject({ rotas: 0, registros: { length: 8 } });
  });
});

describe("espia-anthropic.mjs — lo que graba no lo lee otra cuenta", () => {
  it("⛔ con umask 022 la carpeta queda 700 y la captura 600, y las capturas y logs viejos se cierran", async () => {
    const m = await monta({
      pre: "umask 022",
      preparar: (home) => {
        const d = join(home, ".bvsala-f0");
        mkdirSync(d);
        chmodSync(d, 0o755);
        for (const f of ["captura-vieja.jsonl", "espia.log.1", "otro.txt"]) {
          writeFileSync(join(d, f), "{}\n");
          chmodSync(join(d, f), 0o644);
        }
      },
    });
    expect((await pide(m.puerto, "ok")).completa).toBe(true);
    await duerme(100);
    expect(modo(m.capturas)).toBe("700");
    const nuevas = m.ficheros().filter((f) => f !== "captura-vieja.jsonl");
    expect(nuevas).toHaveLength(1);
    expect(modo(join(m.capturas, nuevas[0]!))).toBe("600");
    expect(modo(join(m.capturas, "captura-vieja.jsonl"))).toBe("600");
    expect(modo(join(m.capturas, "espia.log.1"))).toBe("600");
    expect(modo(join(m.capturas, "otro.txt"))).toBe("644"); // lo que no es del espía no se toca
    // Rotar no borra: lo acumulado se dice al arrancar (la captura nueva no cuenta).
    expect(m.log()).toMatch(/\[espia\] 1 capturas anteriores en .*: 0\.00 GiB \(el espía no archiva ni borra\)/);
  });
});

/**
 * scripts/launchd/instalar.sh con un launchctl de mentira (un fichero hace de
 * «agente cargado» y guarda el código que había al cargarlo) y HOME temporal.
 * Solo macOS: el instalador se niega en cualquier otro sistema.
 */
describe.skipIf(process.platform !== "darwin")("launchd/instalar.sh — lo que está EN MARCHA es lo instalado", () => {
  function banco() {
    const dir = mkdtempSync(join(tmpdir(), "bvsala-inst-"));
    const home = join(dir, "home con espacio");
    mkdirSync(join(dir, "bin"), { recursive: true });
    mkdirSync(home);
    cpSync(SCRIPTS, join(dir, "scripts"), { recursive: true });
    const copia = join(home, ".bvsala", "espia", "espia-anthropic.mjs");
    const cargado = join(dir, "cargado");
    writeFileSync(
      join(dir, "bin", "launchctl"),
      `#!/bin/sh
case "$1" in
  print) [ -e "${cargado}" ] && exit 0 || exit 113 ;;
  bootstrap) cp "${copia}" "${cargado}"; exit 0 ;;
  bootout) [ -n "$FALSO_NO_SUELTA" ] || rm -f "${cargado}"; exit 0 ;;
esac
exit 0
`,
      { mode: 0o755 },
    );
    const origen = join(dir, "scripts", "espia-anthropic.mjs");
    return {
      dir,
      home,
      instala: (env: Record<string, string> = {}) =>
        spawnSync("bash", [join(dir, "scripts", "launchd", "instalar.sh")], {
          encoding: "utf8",
          env: { PATH: `${join(dir, "bin")}:${process.env.PATH}`, HOME: home, ...env },
        }),
      cambiaElEspia: () => writeFileSync(origen, `${readFileSync(origen, "utf8")}\n// cambio\n`),
      enMarchaAlDia: () => existsSync(cargado) && readFileSync(cargado, "utf8") === readFileSync(origen, "utf8"),
      plist: join(home, "Library", "LaunchAgents", "com.bivelio.bvsala-espia.plist"),
    };
  }

  it("la plantilla versionada y el plist generado (HOME con espacios) pasan plutil -lint; segunda pasada sin cambios no reinicia", () => {
    const b = banco();
    try {
      expect(spawnSync("plutil", ["-lint", join(SCRIPTS, "launchd", "com.bivelio.bvsala-espia.plist")]).status).toBe(0);
      expect(b.instala().status).toBe(0);
      expect(spawnSync("plutil", ["-lint", b.plist]).status).toBe(0);
      expect(b.enMarchaAlDia()).toBe(true);
      expect(b.instala().stdout).toMatch(/ya instalado y sin cambios/);
      expect(modo(join(b.home, ".bvsala-f0"))).toBe("700");
      expect(modo(b.plist)).toBe("600");
    } finally {
      rmSync(b.dir, { recursive: true, force: true });
    }
  });

  it("se niega a instalar un espía que importe algo que no sea node:* (se copia UN fichero), también con import dinámico", () => {
    for (const linea of ['import { x } from "./otro.mjs";', 'const y = await import("./otro.mjs");', 'import "./otro.mjs";']) {
      const b = banco();
      try {
        const origen = join(b.dir, "scripts", "espia-anthropic.mjs");
        writeFileSync(origen, `${readFileSync(origen, "utf8")}\n${linea}\n`);
        const r = b.instala();
        expect(r.status, linea).toBe(1);
        expect(r.stderr).toMatch(/importa algo que no es node:\*/);
        expect(existsSync(b.plist)).toBe(false);
      } finally {
        rmSync(b.dir, { recursive: true, force: true });
      }
    }
  });

  it("⛔ tras una pasada con BVSALA_ESPIA_SIN_CARGAR, la pasada normal REINICIA aunque los ficheros ya coincidan", () => {
    const b = banco();
    try {
      expect(b.instala().status).toBe(0);
      b.cambiaElEspia();
      expect(b.instala({ BVSALA_ESPIA_SIN_CARGAR: "1" }).stdout).toMatch(/QUEDA PENDIENTE/);
      expect(b.enMarchaAlDia()).toBe(false);
      const r = b.instala();
      expect(r.stdout).toMatch(/reinicio pendiente/);
      expect(b.enMarchaAlDia()).toBe(true);
      expect(b.instala().stdout).toMatch(/ya instalado y sin cambios/);
    } finally {
      rmSync(b.dir, { recursive: true, force: true });
    }
  });

  it("⛔ si launchd no suelta el agente, el reintento REINICIA (antes decía «sin cambios» con el espía viejo en marcha)", () => {
    const b = banco();
    try {
      expect(b.instala().status).toBe(0);
      b.cambiaElEspia();
      const atascado = b.instala({ FALSO_NO_SUELTA: "1" });
      expect(atascado.status).toBe(1);
      expect(atascado.stderr).toMatch(/SIGUE EN MARCHA EL ESPÍA ANTERIOR/);
      expect(b.enMarchaAlDia()).toBe(false);
      expect(b.instala().status).toBe(0);
      expect(b.enMarchaAlDia()).toBe(true);
    } finally {
      rmSync(b.dir, { recursive: true, force: true });
    }
  }, 30_000);
});

/** La función `claude` de scripts/anillo2-ab.zsh con launchctl y bvsala de mentira. */
const hayZsh = spawnSync("zsh", ["-c", "true"]).status === 0;
describe.skipIf(!hayZsh)("anillo2-ab.zsh — el espía vigilado por launchd", () => {
  function lanza(cargado: boolean, env: Record<string, string> = {}) {
    const dir = mkdtempSync(join(tmpdir(), "bvsala-ab-"));
    const lanzados = join(dir, "node-lanzado");
    mkdirSync(join(dir, "bin"));
    mkdirSync(join(dir, "home"));
    mkdirSync(join(dir, "clon", "benchmarks", "anillo2"), { recursive: true });
    mkdirSync(join(dir, "clon", "scripts"));
    writeFileSync(join(dir, "clon", "benchmarks", "anillo2", "arnes.ts"), "");
    writeFileSync(join(dir, "clon", "package.json"), "{}");
    // Un «espía» que solo deja constancia de que alguien lo lanzó, y sale.
    writeFileSync(join(dir, "clon", "scripts", "espia-anthropic.mjs"), `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(lanzados)}, "1");\n`);
    writeFileSync(join(dir, "bin", "launchctl"), `#!/bin/sh\n[ "$1" = print ] && exit ${cargado ? 0 : 113}\nexit 0\n`, { mode: 0o755 });
    writeFileSync(join(dir, "bin", "bvsala"), '#!/bin/sh\necho "BVSALA $* UPSTREAM=[${BVSALA_GATEWAY_UPSTREAM:-sin}]"\n', { mode: 0o755 });
    const SCRIPT = join(SCRIPTS, "anillo2-ab.zsh");
    try {
      const r = spawnSync("zsh", ["-c", `source ${SCRIPT}; bvsala-ab-informes() { : }; claude -p hola; echo rc=$?`], {
        encoding: "utf8",
        env: {
          PATH: `${join(dir, "bin")}:${process.env.PATH}`,
          HOME: join(dir, "home"),
          BIVELIO_SERVICE_KEY: "no-es-una-clave",
          BVSALA_AB_REPO: join(dir, "clon"),
          BVSALA_AB_PUERTO_ESPIA: "1", // nadie escucha en el puerto 1
          BVSALA_AB_ESPERA_ESPIA: "2",
          ...env,
        },
      });
      return { ...r, lanzoOtroEspia: existsSync(lanzados) };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("⛔ con el LaunchAgent cargado NO lanza un segundo espía; si no escucha, abre la sesión SIN encadenar y lo dice", () => {
    const r = lanza(true);
    expect(r.lanzoOtroEspia).toBe(false);
    expect(r.stderr).toMatch(/SIN ESPÍA: abro la sesión igualmente, SIN encadenar/);
    expect(r.stdout).toContain("BVSALA claude -p hola UPSTREAM=[sin]");
    expect(r.stdout).toMatch(/rc=0/);
  });

  it("sin LaunchAgent lo intenta lanzar él (como siempre) y, si no arranca, también abre sin encadenar", () => {
    const r = lanza(false);
    expect(r.lanzoOtroEspia).toBe(true);
    expect(r.stdout).toContain("UPSTREAM=[sin]");
  });

  it("sin espía, un BVSALA_GATEWAY_UPSTREAM heredado que apunta a su puerto no se pasa al gateway (serían 502)", () => {
    const r = lanza(true, { BVSALA_GATEWAY_UPSTREAM: "http://127.0.0.1:1" });
    expect(r.stdout).toContain("UPSTREAM=[sin]");
    // …pero uno que apunta a OTRO sitio es cosa del usuario y se respeta
    expect(lanza(true, { BVSALA_GATEWAY_UPSTREAM: "http://127.0.0.1:2" }).stdout).toContain("UPSTREAM=[http://127.0.0.1:2]");
  });

  it("BVSALA_AB_EXIGIR_ESPIA=1 conserva el comportamiento estricto: sin espía no abre, y dice cómo seguir", () => {
    const r = lanza(true, { BVSALA_AB_EXIGIR_ESPIA: "1" });
    expect(r.stdout).not.toContain("BVSALA claude");
    expect(r.stdout).toMatch(/rc=1/);
    expect(r.stderr).toMatch(/command claude/);
  });
});
