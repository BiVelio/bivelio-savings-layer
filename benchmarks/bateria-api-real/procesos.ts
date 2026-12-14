/**
 * PROCESOS HIJOS de la batería: todos se lanzan con un entorno EXPLÍCITO (nada se
 * hereda sin querer), su salida pasa por el filtro de secretos antes de tocar un
 * fichero o la memoria, y sus PID quedan apuntados para pararlos por PID al acabar.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, createWriteStream, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname } from "node:path";

import { filtroDeLineas } from "./secretos.js";

const vivos = new Map<number, { nombre: string; hijo: ChildProcess }>();
let ficheroDePids: string | null = null;

export function apuntarPidsEn(ruta: string): void {
  ficheroDePids = ruta;
  mkdirSync(dirname(ruta), { recursive: true });
}
function apuntar(nombre: string, hijo: ChildProcess): void {
  if (hijo.pid === undefined) return;
  vivos.set(hijo.pid, { nombre, hijo });
  if (ficheroDePids) appendFileSync(ficheroDePids, `${nombre} ${hijo.pid}\n`);
  hijo.once("exit", () => vivos.delete(hijo.pid!));
}

/** Para, por PID, todo lo que este arnés lanzó y sigue vivo. */
export function pararTodo(): string[] {
  const parados: string[] = [];
  for (const [pid, { nombre, hijo }] of vivos) {
    try {
      hijo.kill("SIGTERM");
      parados.push(`${nombre} (pid ${pid})`);
    } catch {
      /* ya no estaba */
    }
  }
  return parados;
}

/** El entorno mínimo de un hijo: sin claves, con el HOME aislado de la batería. */
export function entornoBase(home: string): Record<string, string> {
  return {
    PATH: process.env["PATH"] ?? "/usr/bin:/bin",
    HOME: home,
    TMPDIR: process.env["TMPDIR"] ?? "/tmp",
    LANG: process.env["LANG"] ?? "en_US.UTF-8",
    NO_PROXY: "127.0.0.1,localhost",
  };
}

export interface Lanzamiento {
  nombre: string;
  cmd: string;
  args: readonly string[];
  env: Record<string, string>;
  cwd?: string;
  /** Fichero de log (ya filtrado). */
  log: string;
  plazoMs?: number;
  /**
   * Vigilante: recibe cada trozo de stdout (ya filtrado) y, si devuelve un texto,
   * el hijo se para en el acto con ese motivo (freno de gasto en vivo).
   */
  vigilar?: (trozo: string) => string | null;
}
export interface Terminado {
  codigo: number | null;
  /** stdout ya filtrado. */
  stdout: string;
  ms: number;
  cortadoPorPlazo: boolean;
  /** Motivo, si lo paró el vigilante. */
  cortadoPorVigilante: string | null;
}

/**
 * Conecta la salida del hijo al filtro y al log. La promesa se cumple cuando los
 * DOS filtros han soltado su última línea: quien espera al hijo debe esperarla
 * también, o puede perder el final de la salida (la línea de resultado) y el log
 * puede recibir una escritura después de cerrado.
 */
function conectar(hijo: ChildProcess, log: string, alStdout?: (s: string) => void): Promise<void> {
  mkdirSync(dirname(log), { recursive: true });
  const fichero = createWriteStream(log, { flags: "a", mode: 0o600 });
  fichero.on("error", () => {
    /* un log que no se puede escribir no debe tumbar la batería */
  });
  const out = hijo.stdout!.pipe(filtroDeLineas());
  const err = hijo.stderr!.pipe(filtroDeLineas());
  out.on("data", (d: Buffer) => {
    const s = d.toString("utf8");
    fichero.write(s);
    alStdout?.(s);
  });
  err.on("data", (d: Buffer) => fichero.write(d.toString("utf8").replace(/^(?=.)/gm, "[stderr] ")));
  const fin = (f: NodeJS.ReadableStream): Promise<void> => new Promise((r) => {
    f.once("end", () => r());
    f.once("error", () => r());
    f.once("close", () => r());
  });
  const todo = Promise.all([fin(out), fin(err)]).then(() => undefined);
  // Si el hijo no llegó a arrancar, sus tuberías pueden no cerrarse nunca: no se espera para siempre.
  hijo.once("error", () => setTimeout(() => fichero.end(), 200));
  void todo.then(() => fichero.end());
  return todo;
}

/** Lanza un hijo y espera a que acabe. Nunca hereda stdio: todo pasa por el filtro. */
export function ejecutar(l: Lanzamiento): Promise<Terminado> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let stdout = "";
    let cortado = false;
    let vigilante: string | null = null;
    let resuelto = false;
    const hijo = spawn(l.cmd, [...l.args], { env: l.env, cwd: l.cwd, stdio: ["ignore", "pipe", "pipe"] });
    apuntar(l.nombre, hijo);
    const matar = (): void => {
      hijo.kill("SIGTERM");
      setTimeout(() => hijo.kill("SIGKILL"), 5000).unref();
    };
    const salidaCerrada = conectar(hijo, l.log, (s) => {
      if (stdout.length < 64 * 1024 * 1024) stdout += s;
      if (l.vigilar && vigilante === null) {
        const motivo = l.vigilar(s);
        if (motivo) {
          vigilante = motivo;
          matar();
        }
      }
    });
    const plazo = l.plazoMs
      ? setTimeout(() => {
          cortado = true;
          matar();
        }, l.plazoMs)
      : null;
    const acabar = (codigo: number | null): void => {
      if (resuelto) return;
      resuelto = true;
      if (plazo) clearTimeout(plazo);
      resolve({ codigo, stdout, ms: Date.now() - t0, cortadoPorPlazo: cortado, cortadoPorVigilante: vigilante });
    };
    hijo.once("error", () => acabar(127));
    // Tras cerrar el hijo se espera a que el filtro suelte su última línea (con un margen por si un nieto retiene la tubería).
    hijo.once("close", (codigo) => void Promise.race([salidaCerrada, new Promise((r) => setTimeout(r, 3000))]).then(() => acabar(codigo)));
  });
}

export interface EnFondo {
  pid: number;
  log: string;
  parar(): Promise<void>;
  vivo(): boolean;
}

/** Lanza un proceso de fondo (gateway, proveedor falso). */
export function enFondo(l: Lanzamiento): EnFondo {
  const hijo = spawn(l.cmd, [...l.args], { env: l.env, cwd: l.cwd, stdio: ["ignore", "pipe", "pipe"] });
  apuntar(l.nombre, hijo);
  void conectar(hijo, l.log);
  let acabado = false;
  hijo.once("exit", () => (acabado = true));
  hijo.once("error", () => (acabado = true));
  return {
    pid: hijo.pid ?? -1,
    log: l.log,
    vivo: () => !acabado,
    parar: () =>
      new Promise<void>((resolve) => {
        if (acabado) return resolve();
        hijo.once("exit", () => resolve());
        hijo.kill("SIGTERM");
        setTimeout(() => {
          if (!acabado) hijo.kill("SIGKILL");
        }, 4000).unref();
      }),
  };
}

/**
 * ¿Está libre este puerto local? Si otro proceso ya escucha ahí (otra sesión, otro
 * gateway), el arnés NO debe usarlo: su hijo no podría abrirlo y las peticiones
 * —con la clave en la cabecera— irían a parar al proceso ajeno.
 */
export function puertoLibre(puerto: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createServer();
    s.once("error", () => resolve(false));
    s.listen(puerto, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

/** Espera a que una URL local responda 200 (o cualquier estado, con `cualquiera`). */
export async function esperarUrl(url: string, plazoMs = 15_000, cualquiera = false): Promise<boolean> {
  const fin = Date.now() + plazoMs;
  while (Date.now() < fin) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1500) });
      await r.arrayBuffer();
      if (r.ok || cualquiera) return true;
    } catch {
      /* aún no */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

export async function leerJson<T>(url: string, plazoMs = 5000): Promise<T | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(plazoMs) });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}
