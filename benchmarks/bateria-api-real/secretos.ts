/**
 * LAS CLAVES DE PAGO Y EL FILTRO DE SECRETOS de la batería con API real.
 *
 * Reglas (encargo del 14-12-2026, regla 0c):
 *   · La clave se obtiene SOLO aquí, en tiempo de ejecución, del llavero de macOS
 *     (`security find-generic-password -s <servicio> -w`). Vive en memoria, en un
 *     campo privado; no se imprime, no se serializa, no va a argv ni a un fichero.
 *   · Solo sale por `paraEntorno()`, para el entorno del proceso hijo que la usa.
 *   · TODA salida (la del arnés y la de sus hijos) pasa por `redactar`, que quita
 *     tanto los valores exactos registrados como cualquier cosa con forma de clave.
 */
import { execFile } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Transform } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { inspect } from "node:util";

export const SERVICIO_ANTHROPIC = "untwice-pruebas-anthropic";
export const SERVICIO_OPENAI = "untwice-pruebas-openai";
export const REDACTADO = "[redactado]";

/** Valores exactos a borrar de cualquier salida (las claves leídas en esta ejecución). */
const literales = new Set<string>();

/** Una clave en memoria. Nada de lo que la serializa enseña su valor. */
export class Clave {
  readonly #valor: string;
  readonly servicio: string;
  constructor(servicio: string, valor: string) {
    this.servicio = servicio;
    this.#valor = valor;
    literales.add(valor);
    // Un trozo de la clave también la delata (Claude Code, por ejemplo, guarda en su
    // configuración los últimos 20 caracteres de una clave aprobada): la cola y la
    // cabeza se borran igual que el valor entero.
    if (valor.length >= 40) {
      literales.add(valor.slice(-20));
      literales.add(valor.slice(0, 28));
    }
  }
  /** El ÚNICO uso legítimo: el entorno del proceso hijo que la necesita. */
  paraEntorno(): string {
    return this.#valor;
  }
  toString(): string {
    return `[clave:${this.servicio}]`;
  }
  toJSON(): string {
    return this.toString();
  }
  [inspect.custom](): string {
    return this.toString();
  }
}

/**
 * Quita de un texto todo lo que sea o parezca una credencial: los valores exactos
 * leídos en esta ejecución, `sk-…` / `sk-ant-…`, `Bearer …`, y el valor de
 * cualquier `x-api-key` o `authorization` (en forma de cabecera o de JSON).
 */
export function redactar(texto: string): string {
  let t = texto;
  for (const l of literales) if (l.length >= 6) t = t.split(l).join(REDACTADO);
  return t
    .replace(/\b(x-api-key|authorization|proxy-authorization|api[-_]?key|anthropic[-_]api[-_]key|openai[-_]api[-_]key)(["']?\s*[:=]\s*["']?)(?:Bearer\s+)?[^\s"',;}]+/gi, `$1$2${REDACTADO}`)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=*-]+/gi, `Bearer ${REDACTADO}`)
    .replace(/\bsk-[A-Za-z0-9*_-]{4,}/g, REDACTADO);
}

/** Un `Transform` que redacta línea a línea (una clave partida entre dos trozos no se escapa). */
export function filtroDeLineas(): Transform {
  let resto = "";
  // Con decodificador: un carácter de varios bytes partido entre dos trozos no se estropea.
  const deco = new StringDecoder("utf8");
  return new Transform({
    transform(trozo, _enc, hecho) {
      resto += typeof trozo === "string" ? trozo : deco.write(trozo as Buffer);
      const corte = resto.lastIndexOf("\n");
      if (corte >= 0) {
        this.push(redactar(resto.slice(0, corte + 1)));
        resto = resto.slice(corte + 1);
      }
      hecho();
    },
    flush(hecho) {
      resto += deco.end();
      if (resto) this.push(redactar(resto));
      hecho();
    },
  });
}

let instalado = false;
/** Pasa `process.stdout` y `process.stderr` por `redactar`. Idempotente. */
export function instalarFiltroGlobal(): void {
  if (instalado) return;
  instalado = true;
  for (const flujo of [process.stdout, process.stderr]) {
    const original = flujo.write.bind(flujo) as (...a: unknown[]) => boolean;
    (flujo as unknown as { write: (...a: unknown[]) => boolean }).write = (trozo: unknown, ...resto: unknown[]) =>
      original(typeof trozo === "string" ? redactar(trozo) : trozo instanceof Uint8Array ? redactar(Buffer.from(trozo).toString("utf8")) : trozo, ...resto);
  }
}

export type ResultadoDeClave = { ok: true; clave: Clave } | { ok: false; motivo: string };

/**
 * Lee una clave del llavero. `bin` es `/usr/bin/security`; el ensayo en seco pasa
 * un `security` de mentira (seco/security-falso.mjs) para recorrer EXACTAMENTE
 * este mismo camino sin tocar el llavero real. La salida del comando se queda en
 * memoria; su stderr se descarta entero (nunca se imprime ni se guarda), y un
 * fallo solo dice el servicio y el código de salida.
 */
export function leerClaveDelLlavero(servicio: string, bin = "/usr/bin/security"): Promise<ResultadoDeClave> {
  return new Promise((resolve) => {
    execFile(bin, ["find-generic-password", "-s", servicio, "-w"], { encoding: "utf8", timeout: 60_000, maxBuffer: 64 * 1024 }, (err, stdout) => {
      if (err) {
        const codigo = (err as NodeJS.ErrnoException & { code?: number | string }).code;
        resolve({ ok: false, motivo: `no hay clave en el llavero con el servicio «${servicio}» (security salió con ${String(codigo ?? "error")})` });
        return;
      }
      const valor = stdout.replace(/\r?\n$/, "");
      if (valor.trim().length < 8) {
        resolve({ ok: false, motivo: `la entrada «${servicio}» del llavero está vacía o es demasiado corta para ser una clave` });
        return;
      }
      resolve({ ok: true, clave: new Clave(servicio, valor) });
    });
  });
}

export interface Barrido {
  revisados: number;
  /** Ficheros donde había una clave (o un trozo de ella) y se ha tachado. Solo rutas, nunca contenido. */
  tachados: string[];
  /** Ficheros que no se pudieron revisar (demasiado grandes o ilegibles). */
  sinRevisar: string[];
}

/**
 * EL BARRIDO FINAL. El filtro solo ve lo que los hijos escriben por su salida; lo
 * que un hijo escribe ÉL MISMO en disco (la configuración de Claude Code en el
 * HOME aislado, un volcado de depuración, un artefacto) no pasa por él. Al acabar
 * se recorren las carpetas de la batería y, donde aparezca una clave leída en esta
 * ejecución o un trozo suyo de 16 caracteres o más, se tacha en el propio fichero.
 */
export function barrerSecretos(raices: readonly string[], maxBytes = 64 * 1024 * 1024): Barrido {
  const b: Barrido = { revisados: 0, tachados: [], sinRevisar: [] };
  const enteros = [...literales].filter((l) => l.length >= 6).sort((x, y) => y.length - x.length);
  const ventanas = new Set<string>();
  for (const l of enteros) for (let i = 0; i + 16 <= l.length; i++) ventanas.add(l.slice(i, i + 16));
  if (enteros.length === 0) return b;
  const andar = (ruta: string): void => {
    let st;
    try {
      st = lstatSync(ruta);
    } catch {
      return;
    }
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) {
      let nombres: string[] = [];
      try {
        nombres = readdirSync(ruta);
      } catch {
        b.sinRevisar.push(ruta);
      }
      for (const n of nombres) andar(join(ruta, n));
      return;
    }
    if (!st.isFile()) return;
    if (st.size > maxBytes) {
      b.sinRevisar.push(ruta);
      return;
    }
    try {
      b.revisados++;
      // latin1: cada byte es un carácter, así que un binario se reescribe sin estropearse.
      const antes = readFileSync(ruta).toString("latin1");
      let t = antes;
      for (const l of enteros) if (t.includes(l)) t = t.split(l).join(REDACTADO);
      for (const v of ventanas) if (t.includes(v)) t = t.split(v).join(REDACTADO);
      if (t !== antes) {
        writeFileSync(ruta, Buffer.from(t, "latin1"));
        b.tachados.push(ruta);
      }
    } catch {
      b.sinRevisar.push(ruta);
    }
  };
  for (const r of raices) andar(r);
  return b;
}
