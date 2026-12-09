import { BANCO_EN_VIVO } from "@/lib/portada/banco-en-vivo";

/**
 * TWO REAL REQUESTS OF THE PUBLISHED RUN (level 2c, 09-12-2026).
 *
 * The receipt in the home's scene shows two rows of the live GSM8K run of
 * 28 Sep 2026 (SDK 0.4.31, gpt-4o-mini, arm B: through the layer with the
 * default configuration), the same two that untwice.com tells its story with:
 *
 *   · request #3 went to the provider: the provider's counter says what it
 *     cost (basis: measured);
 *   · request #13 is the same request again (same fingerprint): it was answered
 *     from the exact cache, with no provider call (basis: reference).
 *
 * The numbers are written by hand for the same reason as in
 * `lib/portada/banco-en-vivo.ts` (the home is ISR and does not read `docs/` on
 * Vercel), and with the same kind of gate: `dos-peticiones.test.ts` reads the
 * report's JSON and requires every figure here to be the one in the file.
 * `numero` is the position in the stream counted from 1 (`pos` + 1).
 */
export const DOS_PETICIONES = {
  informe: BANCO_EN_VIVO.openai.informe,
  modelo: BANCO_EN_VIVO.openai.modelo,
  brazo: "B",
  huella: "c21f6c550251",
  proveedor: { numero: 3, entrada: 1287, salida: 129, costeUsd: 0.00018405, latenciaMs: 1624.796125 },
  atajo: { numero: 13, llamadas: 0, costeUsd: 0, latenciaMs: 1.626 },
} as const;
