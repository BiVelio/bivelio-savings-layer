import { generateKeyPairSync, sign } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSavingsLayer, DEFAULT_MAX_STALENESS_SECONDS } from "../src/pipeline/create.js";
import { LicenseError } from "../src/license/errors.js";
import type { Provider } from "../src/providers/types.js";

/**
 * LA RECETA DEL PLAN GRATIS NO SE PARA SI savings.bivelio.com NO RESPONDE (17-12-2026).
 *
 * Dueño: «OK a lo de la clave para que no deje de funcionar». Hasta hoy el panel
 * le decía a quien reclamaba la licencia gratuita Measure que la usara como
 * BIVELIO_LICENSE_KEY, y la receta del panel y de `init` pone `licenseServerUrl`:
 * con las dos, una capa que pasa 72 h sin respuesta confirmada de
 * savings.bivelio.com lanza `LicenseError` `stale` en cada llamada. Y Measure no
 * ganaba nada a cambio: aplica las mismas palancas que sin clave.
 *
 * La receta del plan gratis pasa a ser SOLO la clave de servicio (con
 * `licenseServerUrl`, que es adonde va el uso). Aquí se prueba, sin red y sin
 * producción, lo que eso promete:
 *
 *   1. el SDK con solo `serviceAccountKey` sigue sirviendo a las 200 h con el
 *      servidor caído, y no pide ni revocaciones ni licencia: solo manda el uso;
 *   2. el control: la misma capa con la licencia Measure en `licenseKey` se
 *      cierra con `stale` pasadas las 72 h (lo que se evita);
 *   3. el lote que ese SDK emite de verdad, entregado a la ruta de ingesta de
 *      verdad (apps/web/app/api/metering/usage/route.ts), entra para una
 *      organización con licencia Measure aunque el SDK no lleve ninguna clave de
 *      licencia: la ingesta decide por la licencia de la ORGANIZACIÓN en la base.
 *      Y una organización sin ninguna licencia recibe 402 (hay que reclamar
 *      Measure en el panel; no hace falta pegarla en el código).
 *
 * Solo la base (Supabase) va simulada, como en api/metering/usage/medir.test.ts.
 */

const H = 3600;
const DIA = 86_400;
const T0 = 1_800_000_000;
const ORG = "99999999-9999-4999-8999-999999999999";

const proveedor: Provider = {
  id: "stub",
  generate: async () => ({ text: "ok", usage: { inputTokens: 10, outputTokens: 2 } }),
};
const peticion = (i: number) => ({
  model: "openai/gpt-4o-mini",
  messages: [{ role: "user" as const, content: `Write a haiku about the sea, take ${i}` }],
});

/** La URL de una llamada de fetch, como la pase el SDK (string, URL o Request). */
const urlDe = (input: unknown): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;

// ── La licencia Measure, firmada como la emite el servidor (lib/license/medir.ts) ──
const kp = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
function token(payload: Record<string, unknown>): string {
  const head = b64url(JSON.stringify({ alg: "EdDSA", typ: "BVL", v: 1 }));
  const body = b64url(JSON.stringify(payload));
  return `${head}.${body}.${b64url(sign(null, Buffer.from(`${head}.${body}`), kp.privateKey))}`;
}
const MEASURE = token({
  jti: "measure-1",
  org_id: ORG,
  plan: "measure",
  seats: 5,
  features: [],
  issued_at: T0,
  // Como la emite el servidor: «caducada» para un verificador que no conoce el
  // plan, y la vigencia real (3650 días + 30 de gracia) en sus campos propios.
  expires_at: T0,
  grace_days: 0,
  measure_expires_at: T0 + 3650 * DIA,
  measure_grace_days: 30,
  iss: "bivelio-measure",
});

// El gate tiene que mandar de verdad: la suite corre con BVSALA_DEV_OPEN=1.
let devOpenGuardado: string | undefined;
beforeEach(() => {
  devOpenGuardado = process.env.BVSALA_DEV_OPEN;
  delete process.env.BVSALA_DEV_OPEN;
});
afterEach(() => {
  if (devOpenGuardado !== undefined) process.env.BVSALA_DEV_OPEN = devOpenGuardado;
});

describe("1-2 · el SDK con la receta del plan gratis, con savings.bivelio.com caído", () => {
  function capa(conLicenciaMeasure: boolean) {
    const reloj = { ahora: T0 * 1000 };
    const pedidas: string[] = [];
    // El servidor no contesta NUNCA: ni revocaciones, ni licencia, ni ingesta.
    const caido = (async (input: unknown) => {
      pedidas.push(urlDe(input));
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const sdk = createSavingsLayer({
      provider: proveedor,
      ...(conLicenciaMeasure ? { licenseKey: MEASURE, licensePublicKey: kp.publicKey } : {}),
      serviceAccountKey: "bvk_test",
      licenseServerUrl: "https://savings.bivelio.com",
      metering: { seatId: "seat-a" },
      licenseFetch: caido,
      meteringFetch: caido,
      silenceWarnings: true,
      now: () => reloj.ahora,
    });
    return { sdk, reloj, pedidas };
  }

  it("solo la clave de servicio: sirve a las 0, 73 y 200 h; nunca pide revocaciones ni licencia, solo manda el uso", async () => {
    const { sdk, reloj, pedidas } = capa(false);
    try {
      for (const [i, horas] of [0, 73, 200].entries()) {
        reloj.ahora = (T0 + horas * H) * 1000;
        const r = await sdk.generate(peticion(i));
        expect(r.text, `a las ${horas} h`).toBe("ok");
      }
    } finally {
      await sdk.close();
    }
    expect(pedidas.length).toBeGreaterThan(0);
    expect(pedidas.every((u) => u === "https://savings.bivelio.com/api/metering/usage")).toBe(true);
  });

  it("control: con la licencia Measure en `licenseKey`, pasadas las 72 h se cierra con `stale`", async () => {
    const { sdk, reloj, pedidas } = capa(true);
    try {
      reloj.ahora = (T0 + H) * 1000;
      await expect(sdk.generate(peticion(0))).resolves.toBeDefined();
      reloj.ahora = (T0 + DEFAULT_MAX_STALENESS_SECONDS + H) * 1000;
      const error = await sdk.generate(peticion(1)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(LicenseError);
      expect((error as LicenseError).status).toBe("stale");
    } finally {
      await sdk.close();
    }
    // Esta sí depende del servidor: pide la lista de revocaciones.
    expect(pedidas).toContain("https://savings.bivelio.com/licenses/revocations");
  });
});

// ── 3 · el lote del SDK, a la ruta de ingesta de verdad ─────────────────────────

let licencias: unknown[] = [];
let rpc: { p_org: string; records: Array<Record<string, unknown>> } | null = null;

function consulta(tabla: string) {
  const q: Record<string, unknown> = {};
  q["select"] = () => q;
  q["gte"] = () => Promise.resolve({ data: [], error: null });
  q["eq"] = () => {
    if (tabla === "service_accounts") return { maybeSingle: async () => ({ data: { org_id: ORG }, error: null }) };
    if (tabla === "licenses") return Promise.resolve({ data: licencias, error: null });
    if (tabla === "subscriptions") return Promise.resolve({ data: [], error: null });
    return q;
  };
  q["maybeSingle"] = async () => ({ data: tabla === "usage_daily" ? { requests: 0 } : null, error: null });
  q["update"] = () => ({ eq: async () => ({ error: null }) });
  return q;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabla: string) => consulta(tabla),
    rpc: async (_n: string, args: { p_org: string; records: Array<Record<string, unknown>> }) => {
      rpc = args;
      return { data: args.records.length, error: null };
    },
  }),
}));
vi.mock("@/lib/observabilidad/alerta", () => ({ alertar: async () => {} }));
vi.mock("@/lib/stripe/env", () => ({ preciosSinComision: () => ({ pro: [], equipo: [] }) }));

describe("3 · el uso que manda ese SDK entra en la ingesta por la licencia de la organización", () => {
  let POST: (req: Request) => Promise<Response>;

  beforeAll(async () => {
    // `after()` de Next solo existe dentro de una petición de Next: fuera, como
    // aquí, lanza. Se sustituye en EL MISMO fichero que importa la ruta (el
    // `next` de apps/web; la raíz no lo tiene), como en medir.test.ts.
    const nextServer = createRequire(join(__dirname, "../apps/web/package.json")).resolve("next/server");
    vi.doMock(nextServer, async (importOriginal) => ({
      ...(await importOriginal<Record<string, unknown>>()),
      after: () => {},
    }));
    // Por una variable, no un literal: el `tsc` de la raíz (que incluye test/) no
    // conoce el alias `@/` ni `next`; vitest sí lo resuelve (vitest.config.ts).
    const ruta = "@/app/api/metering/usage/route";
    ({ POST } = (await import(/* @vite-ignore */ ruta)) as { POST: (req: Request) => Promise<Response> });
  });

  async function enviarDesdeElSdk(): Promise<{ estados: number[]; cabeceras: string[] }> {
    const estados: number[] = [];
    let cabeceras: string[] = [];
    const sdk = createSavingsLayer({
      provider: proveedor,
      // LA RECETA DEL PLAN GRATIS: sin `licenseKey`.
      serviceAccountKey: "bvk_test",
      licenseServerUrl: "https://savings.bivelio.com",
      metering: { seatId: "seat-a" },
      meteringFetch: (async (input: unknown, init?: RequestInit) => {
        const req = new Request(urlDe(input), init);
        cabeceras = [...req.headers.keys()].sort();
        const res = await POST(req);
        estados.push(res.status);
        return res;
      }) as unknown as typeof fetch,
      silenceWarnings: true,
    });
    try {
      for (let i = 0; i < 3; i++) await sdk.generate(peticion(i));
    } finally {
      await sdk.close();
    }
    return { estados, cabeceras };
  }

  beforeEach(() => {
    rpc = null;
  });

  it("organización con licencia Measure viva: 202 y los tres registros llegan a la RPC de esa organización", async () => {
    licencias = [{ revoked: false, expires_at: "2099-01-01T00:00:00Z", grace_days: 30, plan: "measure" }];
    const { estados, cabeceras } = await enviarDesdeElSdk();
    expect(estados).toEqual([202]);
    expect(rpc?.p_org).toBe(ORG);
    expect(rpc?.records).toHaveLength(3);
    // El SDK no manda ninguna licencia: solo la clave de servicio y su versión.
    expect(cabeceras).toEqual(["authorization", "content-type", "x-bvsala-version"]);
  });

  it("organización sin ninguna licencia: 402 y nada entra (hay que reclamar Measure en el panel, no pegarla)", async () => {
    licencias = [];
    const { estados } = await enviarDesdeElSdk();
    expect(estados).toEqual([402]);
    expect(rpc).toBeNull();
  });
});
