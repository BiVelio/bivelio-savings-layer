/**
 * EL TOPE DE GASTO de la batería. Suma el coste MEDIDO de cada caso y decide,
 * antes de cada caso, si cabe. No es el límite duro: ese es el del espacio de
 * trabajo de la consola de Anthropic, y el arnés lo dice al arrancar.
 */
export interface Apunte {
  caso: string;
  /** Coste medido del caso, en USD (el mayor de las fuentes disponibles). */
  usd: number;
  /** De dónde sale la cifra: recibos del gateway, usage del SDK, total_cost_usd de Claude Code… */
  fuente: string;
  acumuladoUsd: number;
}

export class Caja {
  readonly topeUsd: number;
  readonly apuntes: Apunte[] = [];
  #acumulado = 0;
  constructor(topeUsd: number) {
    if (!(topeUsd > 0) || !Number.isFinite(topeUsd)) throw new Error("--tope-usd debe ser un número mayor que 0");
    this.topeUsd = topeUsd;
  }
  get acumuladoUsd(): number {
    return this.#acumulado;
  }
  get restanteUsd(): number {
    return Math.max(0, this.topeUsd - this.#acumulado);
  }
  /** ¿Cabe un caso con este coste estimado (peor caso) sin pasarse del tope? */
  cabe(estimadoUsd: number): boolean {
    return this.#acumulado + estimadoUsd <= this.topeUsd + 1e-9;
  }
  /** Lo más que puede gastar el siguiente caso: su techo propio o lo que queda, lo menor. */
  techoPara(techoDelCasoUsd: number): number {
    return Math.max(0, Math.min(techoDelCasoUsd, this.restanteUsd));
  }
  apuntar(caso: string, usd: number, fuente: string): Apunte {
    const limpio = Number.isFinite(usd) && usd > 0 ? usd : 0;
    this.#acumulado += limpio;
    const a = { caso, usd: limpio, fuente, acumuladoUsd: this.#acumulado };
    this.apuntes.push(a);
    return a;
  }
}

export const usd = (n: number | null | undefined, decimales = 4): string =>
  n === null || n === undefined || !Number.isFinite(n) ? "—" : `${n.toFixed(decimales).replace(".", ",")} $`;
