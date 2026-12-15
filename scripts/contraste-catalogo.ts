/**
 * E4 · EL CONTRASTE DEL CATÁLOGO — `pnpm catalogo:contraste`.
 *
 * Compara los precios con los que BV-SALA mide y factura (src/pricing/: la fila
 * de CATALOGO del día, las primas de escritura de caché y las tarifas de tier)
 * con la tabla pública de LiteLLM (`model_prices_and_context_window.json`,
 * BerriAI/litellm, licencia MIT) FIJADA a un commit, y lista cada discrepancia
 * como ALARMA.
 *
 * DOCTRINA (la del vigía de precios de 2026-08-23, retirado el 2026-09-28 porque
 * este contraste compara todo lo que él comparaba y más): la tabla de
 * LiteLLM es una ALARMA, nunca una fuente. Este script no escribe en
 * src/pricing/ ni propone líneas para pegar: una discrepancia se resuelve
 * leyendo la página OFICIAL del proveedor, y lo que esa página diga queda
 * anotado en REVISADAS con su URL y su fecha. Si nos da la razón a nosotros, la
 * alarma se apaga mientras LiteLLM siga diciendo lo mismo; si se la da a ellos,
 * se corrige el catálogo, a mano, en su propio commit y con su fuente.
 *
 * Qué se compara, por fila del catálogo (todo modelo al que ponemos precio, que
 * es todo lo que podemos medir y facturar), en USD por 1K tokens:
 *   · estándar: entrada, salida, lectura de caché, escritura de caché a 5 min
 *     (`entrada × primaDeEscritura`) y, en Anthropic, a 1 h;
 *   · cada tier de TARIFAS_DE_TIER vigente ese día (flex, batch…; la fila
 *     anterior si la nueva aún no regía), contra los campos `_flex` /
 *     `_batches` / `_priority` de LiteLLM.
 * Y, sin mirar LiteLLM, las filas nuestras que ese día ya no tienen precio
 * (vigencia acabada sin fila que la releve) y las que se quedan sin él en los
 * próximos DIAS_DE_AVISO_DE_CADUCIDAD días: también piden a una persona. Las
 * segundas, ANTES de que pase: el lunes de antes hay tiempo de leer la página y
 * poner la fila nueva (V1: las de gpt-5.6-sol caducaron el 30-11 y nadie lo vio).
 * Salvo las RETIRADAS: filas que se quedan sin precio A PROPÓSITO (el proveedor
 * retiró el modelo y no publica a qué precio factura sus peticiones), anotadas
 * con su URL oficial, su fecha y la cita literal, como REVISADAS. Esas salen en
 * el informe aparte y no lo ponen en rojo; cualquier otra fila que caduque, sí.
 * Contra la entrada de LiteLLM del MISMO proveedor (`litellm_provider`
 * openai / anthropic / gemini): la de Vertex o Azure con el mismo nombre puede
 * tener otro precio y no es la factura de quien habla con el API del proveedor.
 *
 * Uso:
 *   pnpm catalogo:contraste                        # contra el commit fijado
 *   pnpm catalogo:contraste --commit main          # contra el último de main (lo resuelve y lo anota)
 *   pnpm catalogo:contraste --fichero <json>       # contra un fichero local, sin red
 *   pnpm catalogo:contraste --guardar              # benchmarks/evidencia/contraste-catalogo-<día>.json
 *   pnpm catalogo:contraste --salida <ruta.json>   # el informe donde se diga (el artefacto del workflow)
 *   pnpm catalogo:contraste --estricto             # sale con 1 si hay alarmas sin revisar o filas caducadas o por caducar
 *   pnpm catalogo:contraste --dia 2026-09-27       # el precio del catálogo en ese día
 *
 * La única red: raw.githubusercontent.com (la tabla) y, con `--commit main`,
 * api.github.com (qué commit es main). Nada más, y ninguna credencial.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { esElPrincipal } from "../benchmarks/latencia-gateways/nucleo.js";
import { CATALOGO, PRECIOS_AL_DIA, diaUtc, precioDeLista, tramosDePrecio } from "../src/pricing/catalogo.js";
import { primaDeEscritura, primaDeEscritura1h } from "../src/pricing/primas.js";
import {
  TABLAS_DE_TIER,
  TARIFAS_DE_TIER_AL_DIA,
  familiaDeTarifa,
  filaDeTierDelDia,
  type OrigenDeTarifa,
  type TablasDeTier,
  type TarifaDeTier,
} from "../src/pricing/tarifas-de-tier.js";

// ── La referencia fijada ───────────────────────────────────────────────────

export const REPOSITORIO_LITELLM = "BerriAI/litellm";
export const RUTA_TABLA_LITELLM = "model_prices_and_context_window.json";
/**
 * El commit de `main` de LiteLLM con el último cambio de la tabla el
 * 2026-09-27 (16:14 UTC, «update azure_ai/grok-4.6 input price…», #43446), y la
 * suma sha256 del fichero en ese commit. La 1.102.1 del experimento E6 es la
 * etiqueta `v1.102.1` (d09bbae1…), cuatro días anterior.
 */
export const COMMIT_FIJADO = "22b36cbcf6583e2d6b552cc0e87ae6ab82c46341";
export const SHA256_FIJADO = "71c2cd53d220c973d83bd78c805f147f212e1e0d978de85633f0d32acba7f3c6";

export const urlDeLaTabla = (commit: string): string =>
  `https://raw.githubusercontent.com/${REPOSITORIO_LITELLM}/${commit}/${RUTA_TABLA_LITELLM}`;

// ── Lo nuestro ─────────────────────────────────────────────────────────────

export type Campo = "entrada" | "salida" | "lectura" | "escritura" | "escritura1h";
export type Tramo = "estandar" | "flex" | "batch" | "priority";
export const CAMPOS: readonly Campo[] = ["entrada", "salida", "lectura", "escritura", "escritura1h"];

/** Precios comparables, en USD por 1K tokens. Un campo ausente es «no publicado». */
export type PrecioComparable = Partial<Record<Campo, number>>;

export interface FilaPropia {
  /** Clave de CATALOGO. */
  clave: string;
  origen: OrigenDeTarifa;
  tramo: Tramo;
  precio: PrecioComparable;
  /** De dónde sale cada cifra nuestra. */
  deDonde: string;
}

/**
 * Nuestras filas comparables el día `dia` (AAAA-MM-DD): una estándar por clave
 * de CATALOGO con precio ese día, y una por cada tier vigente de
 * TARIFAS_DE_TIER. Las claves sin familia de proveedor conocida no se comparan.
 * `tablas`, las de tier (las de verdad salvo en un test).
 */
export function filasPropias(dia: string, tablas: TablasDeTier = TABLAS_DE_TIER): FilaPropia[] {
  const instante = Date.parse(`${dia}T12:00:00Z`);
  const out: FilaPropia[] = [];
  for (const clave of Object.keys(CATALOGO).sort()) {
    const origen = familiaDeTarifa(clave);
    const p = precioDeLista(clave, instante);
    if (!origen || !p) continue;
    const precio: PrecioComparable = {
      entrada: p.inputPer1k,
      salida: p.outputPer1k,
      escritura: p.inputPer1k * primaDeEscritura(clave),
    };
    if (p.cachedInputPer1k !== undefined) precio.lectura = p.cachedInputPer1k;
    // El TTL de 1 h solo existe en Anthropic (primas.ts): en los demás la función
    // devuelve la prima normal y no hay nada nuevo que comparar.
    if (origen === "anthropic") precio.escritura1h = p.inputPer1k * primaDeEscritura1h(clave);
    out.push({ clave, origen, tramo: "estandar", precio, deDonde: `src/pricing/catalogo.ts (PRECIOS_AL_DIA ${PRECIOS_AL_DIA}) + primas.ts` });
  }
  for (const { origen, tier, tramo, clave } of clavesDeTier(tablas)) {
    // La fila de ESE día: la vigente o la anterior que lo cubra (una fila que
    // relevó a otra el 1-dic no se compara en noviembre, ni la de noviembre en
    // diciembre). Una caducada sin relevo no se compara: sale en `caducadas`.
    const f = filaDeTierDelDia(origen, tier, clave, dia, tablas);
    if (!f) continue;
    const precio: PrecioComparable = { entrada: f.inputPer1k, salida: f.outputPer1k };
    if (f.cachedInputPer1k !== undefined) precio.lectura = f.cachedInputPer1k;
    if (f.cacheWritePer1k !== undefined) precio.escritura = f.cacheWritePer1k;
    out.push({ clave, origen, tramo, precio, deDonde: `src/pricing/tarifas-de-tier.ts (${f.fuente}, leída ${f.consultado})` });
  }
  return out;
}

/** Cada (origen, tier, clave) que tiene o tuvo fila de tier: la vigente y las anteriores. */
function clavesDeTier(tablas: TablasDeTier): { origen: OrigenDeTarifa; tier: string; tramo: Tramo; clave: string }[] {
  const vistas = new Set<string>();
  const out: { origen: OrigenDeTarifa; tier: string; tramo: Tramo; clave: string }[] = [];
  for (const tabla of [tablas.actuales, tablas.anteriores] as const) {
    for (const [origen, porTier] of Object.entries(tabla) as [OrigenDeTarifa, Readonly<Record<string, Readonly<Record<string, unknown>>>>][]) {
      for (const [tier, porClave] of Object.entries(porTier ?? {})) {
        const tramo = tramoDeTier(tier);
        if (!tramo) continue;
        for (const clave of Object.keys(porClave)) {
          const id = `${origen}/${tier}/${clave}`;
          if (vistas.has(id)) continue;
          vistas.add(id);
          out.push({ origen, tier, tramo, clave });
        }
      }
    }
  }
  return out;
}

/**
 * Una fila nuestra que el día `dia` ya NO tiene precio: su vigencia acabó y
 * nadie puso detrás la que la releva. Desde ese día su tráfico cae al respaldo
 * ilustrativo (estándar) o deja de acreditar (tier). Es una ALARMA aunque
 * LiteLLM coincida en todo lo demás: el precio cambió y nadie leyó la página.
 * (Así se escondieron durante quince días las filas Flex y Batch de
 * gpt-5.6-sol y la Flex de gemini-4-carbon y -argon, caducadas el 30-11-2026.)
 */
export interface FilaCaducada {
  clave: string;
  origen: OrigenDeTarifa;
  tramo: Tramo;
  /** Último día con precio (AAAA-MM-DD, inclusive). */
  hasta: string;
}

/** Las filas nuestras sin precio el día `dia`: estándar sin tramo que lo cubra y tiers caducados sin relevo. */
export function filasCaducadas(dia: string, tablas: TablasDeTier = TABLAS_DE_TIER): FilaCaducada[] {
  const instante = Date.parse(`${dia}T12:00:00Z`);
  const out: FilaCaducada[] = [];
  for (const clave of Object.keys(CATALOGO).sort()) {
    const origen = familiaDeTarifa(clave);
    if (!origen || precioDeLista(clave, instante) !== undefined) continue;
    // `vigenteHasta` de un tramo de CATALOGO es EXCLUIDO: el último día es el anterior.
    const fines = tramosDePrecio(clave).flatMap((t) => (t.vigenteHasta ? [t.vigenteHasta] : []));
    const fin = fines.sort().at(-1);
    if (fin === undefined || fin > dia) continue; // aún no empieza: no es una caducidad
    const hasta = new Date(Date.parse(`${fin}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    out.push({ clave, origen, tramo: "estandar", hasta });
  }
  for (const { origen, tier, tramo, clave } of clavesDeTier(tablas)) {
    if (filaDeTierDelDia(origen, tier, clave, dia, tablas)) continue;
    const actual = tablas.actuales[origen]?.[tier]?.[clave];
    const filas: TarifaDeTier[] = [...(actual ? [actual] : []), ...(tablas.anteriores[origen]?.[tier]?.[clave] ?? [])];
    const hasta = filas.flatMap((f) => (f.vigenteHasta ? [f.vigenteHasta] : [])).sort().at(-1);
    if (hasta === undefined || hasta >= dia) continue;
    out.push({ clave, origen, tramo, hasta });
  }
  return out;
}

/**
 * Cuántos días antes de quedarse sin precio una fila SIN relevo se pone el
 * contraste en rojo. El workflow corre los lunes: catorce días son, al menos,
 * un lunes de margen antes de la fecha para leer la página y poner la fila
 * nueva (o decidir que no la hay).
 */
export const DIAS_DE_AVISO_DE_CADUCIDAD = 14;

/**
 * Las filas que el día `dia` todavía tienen precio pero se quedan sin él antes
 * de `dia + dias` (su último día, `hasta`, cae en ese tramo) sin otra que las
 * releve. Las que ya tienen relevo (un tramo anunciado, una fila con
 * `vigenteDesde`) no salen: ese cambio ya está puesto.
 */
export function filasQueCaducan(
  dia: string,
  dias: number = DIAS_DE_AVISO_DE_CADUCIDAD,
  tablas: TablasDeTier = TABLAS_DE_TIER,
): FilaCaducada[] {
  const limite = new Date(Date.parse(`${dia}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
  const id = (f: FilaCaducada): string => `${f.origen}/${f.tramo}/${f.clave}`;
  const yaCaducadas = new Set(filasCaducadas(dia, tablas).map(id));
  return filasCaducadas(limite, tablas).filter((f) => !yaCaducadas.has(id(f)) && f.hasta >= dia);
}

function tramoDeTier(tier: string): Tramo | null {
  if (tier === "flex" || tier === "batch" || tier === "priority") return tier;
  return null;
}

// ── Lo suyo ────────────────────────────────────────────────────────────────

/** `litellm_provider` de la entrada que corresponde al API de cada proveedor. */
const PROVEEDOR_LITELLM: Readonly<Record<OrigenDeTarifa, { proveedor: string; prefijo: string }>> = {
  openai: { proveedor: "openai", prefijo: "openai" },
  anthropic: { proveedor: "anthropic", prefijo: "anthropic" },
  google: { proveedor: "gemini", prefijo: "gemini" },
  deepseek: { proveedor: "deepseek", prefijo: "deepseek" },
  qwen: { proveedor: "qwen", prefijo: "qwen" },
  glm: { proveedor: "zhipu", prefijo: "zhipu" },
};

export type TablaLiteLLM = Readonly<Record<string, unknown>>;

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * La entrada de LiteLLM para una clave nuestra: la clave tal cual o con el
 * prefijo del proveedor (`gemini/…`), y si no, su instantánea con fecha más
 * reciente (`claude-3-opus-20240229`). Siempre del MISMO proveedor.
 */
export function buscarEnLiteLLM(
  tabla: TablaLiteLLM,
  clave: string,
  origen: OrigenDeTarifa,
): { clave: string; datos: Record<string, unknown> } | null {
  const { proveedor, prefijo } = PROVEEDOR_LITELLM[origen];
  const delProveedor = (k: string): Record<string, unknown> | null => {
    const d = tabla[k];
    return esObjeto(d) && d["litellm_provider"] === proveedor ? d : null;
  };
  for (const k of [clave, `${prefijo}/${clave}`]) {
    const d = delProveedor(k);
    if (d) return { clave: k, datos: d };
  }
  const fechada = new RegExp(`^(?:${prefijo}/)?${clave.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d{8}|\\d{4}-\\d{2}-\\d{2})$`);
  const fecha = (k: string): string => (fechada.exec(k)?.[1] ?? "").replace(/-/g, "");
  const candidatas = Object.keys(tabla)
    .filter((k) => fechada.test(k) && delProveedor(k))
    .sort((a, b) => fecha(b).localeCompare(fecha(a)) || a.localeCompare(b));
  const k = candidatas[0];
  return k ? { clave: k, datos: delProveedor(k)! } : null;
}

const SUFIJO: Readonly<Record<Tramo, string>> = { estandar: "", flex: "_flex", batch: "_batches", priority: "_priority" };

/** Los precios de una entrada de LiteLLM para un tramo, pasados de por token a por 1K. */
export function precioDeLiteLLM(datos: Record<string, unknown>, tramo: Tramo): PrecioComparable {
  const s = SUFIJO[tramo];
  const porMil = (campo: string): number | undefined => {
    const v = datos[campo];
    return typeof v === "number" && Number.isFinite(v) ? v * 1000 : undefined;
  };
  const out: PrecioComparable = {};
  const poner = (c: Campo, v: number | undefined) => {
    if (v !== undefined) out[c] = v;
  };
  poner("entrada", porMil(`input_cost_per_token${s}`));
  poner("salida", porMil(`output_cost_per_token${s}`));
  poner("lectura", porMil(`cache_read_input_token_cost${s}`));
  poner("escritura", porMil(`cache_creation_input_token_cost${s}`));
  if (tramo === "estandar") poner("escritura1h", porMil("cache_creation_input_token_cost_above_1hr"));
  return out;
}

// ── El contraste ───────────────────────────────────────────────────────────

/** Iguales salvo el ruido de pasar de por token a por 1K (y de los literales). */
export function iguales(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-12 + 1e-6 * Math.max(Math.abs(a), Math.abs(b));
}

/**
 * Una discrepancia ya contrastada con la página OFICIAL del proveedor. Vale
 * mientras LiteLLM siga diciendo `suyo`: si su cifra cambia, la alarma vuelve.
 */
export interface Revision {
  clave: string;
  tramo: Tramo;
  campo: Campo;
  /** Lo que decía LiteLLM (USD por 1K) cuando se revisó. */
  suyo: number;
  /** Lo que dice la página oficial: a quién le da la razón. */
  veredicto: "nosotros" | "litellm";
  /** URL oficial consultada. */
  fuente: string;
  /** AAAA-MM-DD en que se leyó. */
  consultado: string;
  /** Lo que dice la página, en corto. */
  nota: string;
  /**
   * AAAA-MM-DD: solo vale desde ese día. Para un precio que la página anuncia
   * con fecha (el nuestro ya lleva el tramo nuevo, LiteLLM aún el de antes):
   * antes de ese día las dos cifras coinciden y no hay nada que revisar.
   */
  desde?: string;
}

export type TipoDeDiferencia = "difiere" | "solo-nuestro" | "solo-suyo";

export interface Diferencia {
  campo: Campo;
  tipo: TipoDeDiferencia;
  nuestro?: number;
  suyo?: number;
  /** La revisión que la cubre (solo `difiere`), si la hay y sigue vigente. */
  revision?: Revision;
}

export interface FilaContrastada {
  clave: string;
  origen: OrigenDeTarifa;
  tramo: Tramo;
  /** La clave de LiteLLM con la que se comparó, o null si no hay. */
  claveLiteLLM: string | null;
  estado: "coincide" | "difiere" | "sin-referencia";
  diferencias: Diferencia[];
  nuestro: PrecioComparable;
  suyo: PrecioComparable | null;
}

/** Una fila caducada (o por caducar) que cubre una RETIRADA: sin precio a propósito. */
export interface FilaRetirada extends FilaCaducada {
  retirada: Retirada;
}

export interface Informe {
  dia: string;
  filas: FilaContrastada[];
  /** Filas nuestras que ese día ya no tienen precio (vigencia acabada sin relevo). También piden una persona. */
  caducadas: FilaCaducada[];
  /** Filas que se quedan sin precio en los próximos DIAS_DE_AVISO_DE_CADUCIDAD días, sin relevo. También piden una persona. */
  porCaducar: FilaCaducada[];
  /**
   * Filas caducadas o por caducar que cubre una RETIRADA: se quedan sin precio
   * a propósito, con su fuente. Informativo: no piden a nadie.
   */
  retiradas: FilaRetirada[];
  resumen: {
    filas: number;
    coinciden: number;
    conDiferencias: number;
    sinReferencia: number;
    /** `difiere` sin revisión vigente: lo que pide una persona. */
    alarmas: number;
    /** `difiere` cubiertas por una revisión vigente. */
    revisadas: number;
    /** Campos que solo publica uno de los dos (informativo). */
    soloUnLado: number;
    /** Filas caducadas sin relevo (`caducadas`): con `--estricto`, también rojo. */
    caducadas: number;
    /** Filas que caducan pronto sin relevo (`porCaducar`): con `--estricto`, también rojo. */
    porCaducar: number;
    /** Filas sin precio a propósito (`retiradas`): informativo, nunca rojo. */
    retiradas: number;
  };
}

/**
 * ¿Dicen lo mismo nuestra escritura de caché estándar y la de LiteLLM, aunque
 * los números difieran? Solo en un caso: el proveedor NO cobra recargo por
 * escribir (prima 1 en primas.ts: DeepSeek, Qwen, GLM, Gemini, OpenAI antes de
 * la 5.6) y LiteLLM lo anota como 0. Nosotros tarifamos esa escritura como
 * entrada normal (entrada × 1), que es lo que factura el proveedor: el token
 * escrito es un fallo de caché más. LiteLLM pone 0 porque no hay escritura
 * aparte que cobrar. Comparar las dos cifras era una alarma que ninguna página
 * oficial puede resolver (las de DeepSeek, del 2026-10-12 al 2026-12-14).
 * Cualquier otro valor de LiteLLM sí se compara: si un proveedor empieza a
 * cobrar la escritura, la alarma salta.
 */
function sinRecargoDeEscrituraEnLosDos(propia: FilaPropia, campo: Campo, suyo: number): boolean {
  return campo === "escritura" && propia.tramo === "estandar" && primaDeEscritura(propia.clave) === 1 && suyo === 0;
}

export function contrastar(
  tabla: TablaLiteLLM,
  opts: { dia: string; revisadas?: readonly Revision[]; retiradas?: readonly Retirada[]; tablasDeTier?: TablasDeTier },
): Informe {
  const revisadas = opts.revisadas ?? REVISADAS;
  const retiradas = opts.retiradas ?? RETIRADAS;
  const tablas = opts.tablasDeTier ?? TABLAS_DE_TIER;
  const filas: FilaContrastada[] = [];
  for (const propia of filasPropias(opts.dia, tablas)) {
    const entrada = buscarEnLiteLLM(tabla, propia.clave, propia.origen);
    const suyo = entrada ? precioDeLiteLLM(entrada.datos, propia.tramo) : null;
    // Un tier sin ningún campo en LiteLLM es «sin referencia», no «solo nuestro».
    if (!entrada || !suyo || (propia.tramo !== "estandar" && Object.keys(suyo).length === 0)) {
      filas.push({ ...base(propia), claveLiteLLM: entrada?.clave ?? null, estado: "sin-referencia", diferencias: [], suyo: null });
      continue;
    }
    const diferencias: Diferencia[] = [];
    for (const campo of CAMPOS) {
      const n = propia.precio[campo];
      const s = suyo[campo];
      if (n === undefined && s === undefined) continue;
      if (n !== undefined && s !== undefined) {
        if (iguales(n, s) || sinRecargoDeEscrituraEnLosDos(propia, campo, s)) continue;
        const revision = revisadas.find(
          (r) =>
            r.clave === propia.clave &&
            r.tramo === propia.tramo &&
            r.campo === campo &&
            iguales(r.suyo, s) &&
            (r.desde === undefined || opts.dia >= r.desde),
        );
        diferencias.push({ campo, tipo: "difiere", nuestro: n, suyo: s, ...(revision ? { revision } : {}) });
      } else if (n !== undefined) {
        // Nuestra escritura a 5 min sale SIEMPRE (entrada × prima); que LiteLLM no
        // la publique donde la prima es 1 (OpenAI antes de 5.6, Gemini) no dice nada.
        if (campo === "escritura" && propia.tramo === "estandar" && primaDeEscritura(propia.clave) === 1) continue;
        diferencias.push({ campo, tipo: "solo-nuestro", nuestro: n });
      } else {
        diferencias.push({ campo, tipo: "solo-suyo", suyo: s });
      }
    }
    const difiere = diferencias.some((d) => d.tipo === "difiere");
    filas.push({ ...base(propia), claveLiteLLM: entrada.clave, estado: difiere ? "difiere" : "coincide", diferencias, suyo });
  }
  const todas = filas.flatMap((f) => f.diferencias);
  // Las que cubre una RETIRADA salen aparte: sin precio a propósito, con su
  // fuente. Las demás siguen pidiendo una persona.
  const [caducadas, caducadasRetiradas] = separarRetiradas(filasCaducadas(opts.dia, tablas), retiradas);
  const [porCaducar, porCaducarRetiradas] = separarRetiradas(filasQueCaducan(opts.dia, DIAS_DE_AVISO_DE_CADUCIDAD, tablas), retiradas);
  const sinPrecioAProposito = [...caducadasRetiradas, ...porCaducarRetiradas];
  return {
    dia: opts.dia,
    filas,
    caducadas,
    porCaducar,
    retiradas: sinPrecioAProposito,
    resumen: {
      filas: filas.length,
      coinciden: filas.filter((f) => f.estado === "coincide").length,
      conDiferencias: filas.filter((f) => f.estado === "difiere").length,
      sinReferencia: filas.filter((f) => f.estado === "sin-referencia").length,
      alarmas: todas.filter((d) => d.tipo === "difiere" && !d.revision).length,
      revisadas: todas.filter((d) => d.tipo === "difiere" && d.revision).length,
      soloUnLado: todas.filter((d) => d.tipo !== "difiere").length,
      caducadas: caducadas.length,
      porCaducar: porCaducar.length,
      retiradas: sinPrecioAProposito.length,
    },
  };
}

/** El día anterior a `dia` (AAAA-MM-DD, UTC). */
function diaAntes(dia: string): string {
  return new Date(Date.parse(`${dia}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

/**
 * La retirada que cubre una fila caducada (o por caducar), si alguna: la MISMA
 * clave y su último día con precio justo el anterior a `desde`. Si la fila
 * caduca otro día (alguien movió su vigencia, o es otra fila de esa clave que
 * acaba antes), la retirada no la cubre y vuelve a pedir una persona.
 */
export function retiradaQueLaCubre(f: FilaCaducada, retiradas: readonly Retirada[] = RETIRADAS): Retirada | undefined {
  return retiradas.find((r) => r.clave === f.clave && f.hasta === diaAntes(r.desde));
}

/** [las que piden una persona, las retiradas a propósito]. */
function separarRetiradas(filas: readonly FilaCaducada[], retiradas: readonly Retirada[]): [FilaCaducada[], FilaRetirada[]] {
  const piden: FilaCaducada[] = [];
  const aProposito: FilaRetirada[] = [];
  for (const f of filas) {
    const retirada = retiradaQueLaCubre(f, retiradas);
    if (retirada) aProposito.push({ ...f, retirada });
    else piden.push(f);
  }
  return [piden, aProposito];
}

/**
 * ¿Pide el informe que lo mire una persona? Alarmas sin revisar, filas
 * caducadas sin relevo o filas que caducan pronto sin él. El rojo de
 * `--estricto`; el verde, «nada ha cambiado y nada va a cambiar sin fila». Las
 * RETIRADAS a propósito no cuentan: ya las miró alguien, con su fuente.
 */
export function hayQueMirar(informe: Informe): boolean {
  return informe.resumen.alarmas > 0 || informe.resumen.caducadas > 0 || informe.resumen.porCaducar > 0;
}

function base(p: FilaPropia): Pick<FilaContrastada, "clave" | "origen" | "tramo" | "nuestro"> {
  return { clave: p.clave, origen: p.origen, tramo: p.tramo, nuestro: p.precio };
}

/** Las discrepancias que piden una persona: `difiere` sin revisión vigente. */
export function alarmas(informe: Informe): { fila: FilaContrastada; diferencia: Diferencia }[] {
  return informe.filas.flatMap((fila) =>
    fila.diferencias.filter((d) => d.tipo === "difiere" && !d.revision).map((diferencia) => ({ fila, diferencia })),
  );
}

const porMillon = (v: number | undefined): string => (v === undefined ? "—" : `$${+(v * 1000).toPrecision(6)}`);

/** El informe para una persona: alarmas primero, luego lo revisado y lo informativo. */
export function informeEnTexto(inf: Informe, referencia: string): string {
  const l: string[] = [];
  const r = inf.resumen;
  l.push(`Contraste del catálogo de BV-SALA con la tabla de LiteLLM (${referencia}) · precios del ${inf.dia}`);
  l.push(
    `${r.filas} filas: ${r.coinciden} coinciden, ${r.conDiferencias} con diferencias, ${r.sinReferencia} sin referencia · ` +
      `${r.alarmas} ALARMA(S) · ${r.caducadas} caducada(s) sin relevo · ${r.porCaducar} por caducar sin relevo · ` +
      `${r.revisadas} revisada(s) · ${r.retiradas} retirada(s) a propósito · ` +
      `${r.soloUnLado} campo(s) que solo publica un lado`,
  );
  l.push("LiteLLM es una alarma, no una fuente: nada de esto cambia el catálogo. Cada alarma se resuelve con la página oficial del proveedor.");
  const al = alarmas(inf);
  if (al.length > 0) {
    l.push("", "ALARMAS (sin revisar):");
    for (const { fila, diferencia: d } of al) {
      l.push(`  ⛔ ${fila.clave} [${fila.tramo}] ${d.campo}: nuestro ${porMillon(d.nuestro)}/1M · LiteLLM (${fila.claveLiteLLM}) ${porMillon(d.suyo)}/1M`);
    }
  }
  if (inf.caducadas.length > 0) {
    l.push("", "CADUCADAS SIN RELEVO (el precio cambió y nadie leyó la página; desde el día siguiente no se tarifa o no se acredita):");
    for (const c of inf.caducadas) l.push(`  ⛔ ${c.clave} [${c.tramo}]: último día con precio ${c.hasta}`);
  }
  if (inf.porCaducar.length > 0) {
    l.push(
      "",
      `POR CADUCAR SIN RELEVO en los próximos ${DIAS_DE_AVISO_DE_CADUCIDAD} días (hay que leer la página y poner la fila nueva, o decidir que no la hay, antes de esa fecha):`,
    );
    for (const c of inf.porCaducar) l.push(`  ⛔ ${c.clave} [${c.tramo}]: último día con precio ${c.hasta}`);
  }
  if (inf.retiradas.length > 0) {
    l.push("", "Retiradas a propósito (sin relevo por decisión, con su fuente; no piden a nadie):");
    for (const c of inf.retiradas) {
      const q = c.retirada;
      l.push(`  ✓ ${c.clave} [${c.tramo}]: último día con precio ${c.hasta}, sin precio desde ${q.desde} (${q.fuente}, ${q.consultado}): «${q.cita}»`);
    }
  }
  const rev = inf.filas.flatMap((f) => f.diferencias.filter((d) => d.revision).map((d) => ({ f, d })));
  if (rev.length > 0) {
    l.push("", "Revisadas contra la página oficial:");
    for (const { f, d } of rev) {
      const q = d.revision!;
      l.push(
        `  ✓ ${f.clave} [${f.tramo}] ${d.campo}: nuestro ${porMillon(d.nuestro)} · LiteLLM ${porMillon(d.suyo)} → ` +
          `razón a ${q.veredicto === "nosotros" ? "BV-SALA" : "LiteLLM"} (${q.fuente}, ${q.consultado}): ${q.nota}`,
      );
    }
  }
  const unLado = inf.filas.flatMap((f) => f.diferencias.filter((d) => d.tipo !== "difiere").map((d) => ({ f, d })));
  if (unLado.length > 0) {
    l.push("", "Solo lo publica un lado (informativo):");
    for (const { f, d } of unLado) {
      l.push(
        `  · ${f.clave} [${f.tramo}] ${d.campo}: ${d.tipo === "solo-nuestro" ? `solo nosotros ${porMillon(d.nuestro)}` : `solo LiteLLM ${porMillon(d.suyo)}`}`,
      );
    }
  }
  const sin = inf.filas.filter((f) => f.estado === "sin-referencia");
  if (sin.length > 0) {
    l.push("", `Sin referencia en LiteLLM (${sin.length}): ${sin.map((f) => `${f.clave} [${f.tramo}]`).join(", ")}`);
  }
  return l.join("\n");
}

// ── Lo revisado ────────────────────────────────────────────────────────────

/**
 * Discrepancias YA contrastadas con la página oficial del proveedor. Cada una
 * con la cifra de LiteLLM que se revisó: si LiteLLM la cambia, vuelve a ser
 * alarma. Las que dieron la razón a LiteLLM no se quedan aquí: se corrigen en
 * el catálogo (con su fuente) y la diferencia desaparece.
 */
export const REVISADAS: readonly Revision[] = [
  {
    // LiteLLM v1.102.1 (la tabla que trae la rueda del experimento E6) dice
    // 1.375e-07 por token; su `main` ya dice 1.38e-07, como nosotros.
    clave: "o4-mini",
    tramo: "flex",
    campo: "lectura",
    suyo: 0.0001375,
    veredicto: "nosotros",
    fuente: "https://developers.openai.com/api/docs/pricing",
    consultado: "2026-09-27",
    nota:
      "tabla «Flex pricing data»: o4-mini $0.55 / $0.138 / - / $2.20 (entrada, entrada cacheada, escritura, salida). " +
      "Si la factura fuera 0,1375 (la mitad de 0,275), 0,138 deja el ahorro de Flex en la lectura por DEBAJO, el lado que no infla la comisión.",
  },
  ...geminiFlash2027("gemini-3.8-flash"),
  ...geminiFlash2027("gemini-3.6-flash"),
];

/**
 * gemini-3.8-flash y gemini-3.6-flash DOBLAN el 2027-01-01, en estándar y en
 * Flex, y LiteLLM (main del 2026-12-15) aún lleva el precio de 2026 en los
 * dos. Releída ese día la página oficial (pestañas «Standard» y «Flex» de cada
 * modelo, columna «Paid Tier, per 1M tokens in USD»): nos da la razón a
 * nosotros desde el 1-ene. Si LiteLLM se pone al día, la diferencia desaparece
 * sola; si cambia a otra cifra, vuelve a ser alarma.
 *
 * gemini-3.7-flash NO está aquí: la página de precios ya no lo lista, así que
 * no tiene precio de 2027 que revisar. Desde la versión 2026-12-15 del catálogo
 * no tiene ninguno desde el 1-ene: está en RETIRADAS, más abajo.
 */
function geminiFlash2027(clave: string): Revision[] {
  const fuente = "https://ai.google.dev/gemini-api/docs/pricing";
  const consultado = "2026-12-15";
  const desde = "2027-01-01";
  const base = { clave, veredicto: "nosotros" as const, fuente, consultado, desde };
  return [
    { ...base, tramo: "estandar", campo: "entrada", suyo: 0.00075, nota: "«Standard» · Input price: «$0.75 through December 31, 2026. $1.50 starting January 1, 2027.»" },
    { ...base, tramo: "estandar", campo: "salida", suyo: 0.00375, nota: "«Standard» · Output price (including thinking tokens): «$3.75 through December 31, 2026. $7.50 starting January 1, 2027.»" },
    { ...base, tramo: "estandar", campo: "lectura", suyo: 0.000075, nota: "«Standard» · Context caching price: «$0.075 through December 31, 2026. $0.15 starting January 1, 2027.»" },
    { ...base, tramo: "flex", campo: "entrada", suyo: 0.000375, nota: "«Flex» · Input price: «$0.375 through December 31, 2026. $0.75 starting January 1, 2027.»" },
    { ...base, tramo: "flex", campo: "salida", suyo: 0.001875, nota: "«Flex» · Output price (including thinking tokens): «$1.875 through December 31, 2026. $3.75 starting January 1, 2027.»" },
    { ...base, tramo: "flex", campo: "lectura", suyo: 0.0000375, nota: "«Flex» · Context caching price: «$0.0375 through December 31, 2026. $0.075 starting January 1, 2027.»" },
  ];
}

// ── Lo retirado ────────────────────────────────────────────────────────────

/**
 * Una clave de CATALOGO que se queda SIN PRECIO A PROPÓSITO desde un día: el
 * proveedor retiró el modelo (o dejó de publicar su precio) y no hay página
 * oficial de la que sacar el siguiente. Una fila caducada sin relevo es una
 * alarma porque casi siempre es un olvido (V1: gpt-5.6-sol el 30-11); ésta no
 * lo es, y avisar de ella cada lunes taparía las que sí lo son.
 *
 * Cubre la fila estándar y TODAS las filas de tier de esa clave, pero solo si
 * su último día con precio es justo el anterior a `desde`: una fila de la misma
 * clave que caduque otro día sigue siendo alarma.
 */
export interface Retirada {
  /** Clave de CATALOGO. */
  clave: string;
  /** AAAA-MM-DD: el primer día SIN precio (el último con precio es el anterior). */
  desde: string;
  /** URL oficial que dice que el modelo se retiró, o por qué no hay precio que poner. */
  fuente: string;
  /** AAAA-MM-DD en que se leyó. */
  consultado: string;
  /** Lo que dice esa página, LITERAL. */
  cita: string;
  /** Por qué no hay relevo, en corto: qué se miró y qué se decidió. */
  nota: string;
}

/**
 * Las retiradas decididas. Cada una con la página oficial que la justifica, su
 * fecha y la cita literal, como REVISADAS. `test/contraste-catalogo.test.ts`
 * comprueba que cada una cubre de verdad las filas que caducan ese día (ni una
 * más), así que una retirada que se quede vieja (alguien le pone relevo, o
 * mueve su fecha) se dice sola.
 */
export const RETIRADAS: readonly Retirada[] = [
  {
    clave: "gemini-3.7-flash",
    desde: "2027-01-01",
    fuente: "https://ai.google.dev/gemini-api/docs/deprecations",
    consultado: "2026-12-15",
    cita:
      "`gemini-3.8-flash` (`gemini-3.7-flash` is no longer available in Google AI Studio; the endpoint is not shutting " +
      "down and automatically routes API requests to `gemini-3.8-flash`)",
    nota:
      "tabla «Gemini 3 models», fila `gemini-3.7-flash`, columna «Recommended replacement» (la página redirige a " +
      "https://aistudio.google.com/docs/deprecations). Ni esa página ni la de precios " +
      "(https://ai.google.dev/gemini-api/docs/pricing, el mismo día), que ya no lista gemini-3.7-flash, dicen a qué " +
      "precio se facturan sus peticiones desde el 2027-01-01. Su precio de 2026 rige hasta el 2026-12-31 (estándar y " +
      "Flex); el de 2027 que la página daba el 2026-09-27 no se puede reconfirmar, y tarifarlo con el de " +
      "gemini-3.8-flash sería una inferencia, no una fuente. Desde el 1-ene su tráfico va «not metered».",
  },
];

// ── La tabla, fijada ───────────────────────────────────────────────────────

export interface TablaDescargada {
  tabla: TablaLiteLLM;
  commit: string | null;
  url: string | null;
  sha256: string;
}

export function sha256(texto: string | Buffer): string {
  return createHash("sha256").update(texto).digest("hex");
}

async function resolverMain(): Promise<string> {
  const r = await fetch(
    `https://api.github.com/repos/${REPOSITORIO_LITELLM}/commits?path=${RUTA_TABLA_LITELLM}&sha=main&per_page=1`,
    { headers: { accept: "application/vnd.github+json", "user-agent": "bvsala-contraste-catalogo" } },
  );
  if (!r.ok) throw new Error(`no se pudo resolver main de ${REPOSITORIO_LITELLM}: HTTP ${r.status}`);
  const lista = (await r.json()) as { sha?: string }[];
  const sha = lista[0]?.sha;
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) throw new Error("respuesta de GitHub sin sha de commit");
  return sha;
}

export async function descargarTabla(commitPedido: string): Promise<TablaDescargada> {
  const commit = commitPedido === "main" ? await resolverMain() : commitPedido;
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`commit no válido: ${commit} (40 hex, o «main»)`);
  const url = urlDeLaTabla(commit);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`no se pudo bajar la tabla: HTTP ${r.status} (${url})`);
  const crudo = Buffer.from(await r.arrayBuffer());
  const suma = sha256(crudo);
  if (commit === COMMIT_FIJADO && suma !== SHA256_FIJADO) {
    throw new Error(`la tabla del commit fijado no tiene la suma fijada: ${suma} (se esperaba ${SHA256_FIJADO})`);
  }
  return { tabla: JSON.parse(crudo.toString("utf8")) as TablaLiteLLM, commit, url, sha256: suma };
}

// ── Como proceso propio ────────────────────────────────────────────────────

function arg(nombre: string): string | undefined {
  const i = process.argv.indexOf(nombre);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function principal(): Promise<void> {
  const dia = arg("--dia") ?? diaUtc();
  const fichero = arg("--fichero");
  const t: TablaDescargada = fichero
    ? (() => {
        const crudo = readFileSync(fichero);
        return { tabla: JSON.parse(crudo.toString("utf8")) as TablaLiteLLM, commit: null, url: null, sha256: sha256(crudo) };
      })()
    : await descargarTabla(arg("--commit") ?? COMMIT_FIJADO);
  const informe = contrastar(t.tabla, { dia });
  const referencia = t.commit ? `${REPOSITORIO_LITELLM}@${t.commit.slice(0, 12)}, sha256 ${t.sha256.slice(0, 12)}…` : `${fichero}, sha256 ${t.sha256.slice(0, 12)}…`;
  console.log(informeEnTexto(informe, referencia));

  const documento = {
    que: "Contraste del catálogo de precios de BV-SALA con la tabla de LiteLLM (experimento E4). ALARMA, nunca fuente.",
    generado: new Date().toISOString(),
    referencia: {
      repositorio: REPOSITORIO_LITELLM,
      fichero: RUTA_TABLA_LITELLM,
      licencia: "MIT",
      commit: t.commit,
      url: t.url,
      sha256: t.sha256,
      entradas: Object.keys(t.tabla).length,
    },
    catalogo: { preciosAlDia: PRECIOS_AL_DIA, tarifasDeTierAlDia: TARIFAS_DE_TIER_AL_DIA, dia },
    resumen: informe.resumen,
    alarmas: alarmas(informe).map(({ fila, diferencia }) => ({ clave: fila.clave, tramo: fila.tramo, claveLiteLLM: fila.claveLiteLLM, ...diferencia })),
    caducadas: informe.caducadas,
    porCaducar: informe.porCaducar,
    retiradas: informe.retiradas,
    filas: informe.filas,
  };
  const destinos: string[] = [];
  if (process.argv.includes("--guardar")) {
    destinos.push(join(dirname(fileURLToPath(import.meta.url)), "..", "benchmarks", "evidencia", `contraste-catalogo-${dia}.json`));
  }
  const salida = arg("--salida");
  if (salida) destinos.push(salida);
  for (const d of destinos) {
    mkdirSync(dirname(d), { recursive: true });
    writeFileSync(d, `${JSON.stringify(documento, null, 2)}\n`);
    console.log(`\nInforme: ${d}`);
  }
  if (process.argv.includes("--estricto") && hayQueMirar(informe)) process.exitCode = 1;
}

if (esElPrincipal(import.meta.url)) await principal();
