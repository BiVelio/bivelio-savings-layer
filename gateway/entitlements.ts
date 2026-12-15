/**
 * S4a · el canal mínimo de entitlements de la pasarela.
 *
 * La pasarela verifica la LICENCIA por su cuenta (gateway/license.ts). Este canal
 * responde a otras dos preguntas, con la clave de servicio y una caché:
 *
 *   · qué FEATURES concede la org — FAIL-CLOSED A APAGADO: cualquier fallo (red,
 *     4xx/5xx, JSON raro, timeout) deja el set VACÍO y la palanca no se enciende.
 *     La retirada de un feature se propaga en ≤ ttlMs.
 *   · si el control plane da a la org por BLOQUEADA (`reason` en un 200). Es
 *     PEGAJOSO: solo lo pone o lo quita otro 200. Un fallo de red no es una
 *     revocación, así que no lo toca — ni para bien ni para mal.
 *
 * Ni `tiene()` ni `blockReason()` bloquean jamás: responden con lo último que se
 * supo y, si el TTL venció, disparan un refresco en segundo plano. Los dos llevan
 * el MISMO disparador, así que cualquier ruta del gateway refresca el canal (no
 * solo /v1/messages, que es la única que pregunta por features).
 */

export interface OpcionesCanal {
  /** URL completa del endpoint de entitlements. */
  url: string;
  /** Clave de servicio bvk_… (Bearer). */
  serviceAccountKey: string;
  /** TTL de la caché; también el techo de propagación de una retirada. */
  ttlMs?: number;
  fetchImpl?: typeof fetch;
  log?: (linea: string) => void;
  /**
   * Por dónde salen las líneas que el usuario NO puede perderse: las palancas
   * apagadas por un canal caído con una licencia de pago (fail-closed), la clave
   * que dejó de valer (401) y la vuelta tras cualquiera de las dos (dicha como
   * es: {@link lineaDeVuelta}). En el gateway es su `warn` (stderr), que los
   * envoltorios NO silencian:
   * por `log` no se veían sin BVSALA_GATEWAY_LOG=1 (paquete-H3, 15-12-2026).
   * Una vez por caída, nunca una por petición. Sin ella, van por `log`.
   */
  avisar?: (linea: string) => void;
  /**
   * ¿Las palancas cuelgan ahora de esta lista? (1.2.4) Sí con una licencia de
   * PAGO, como en la 1.2.3; no con Medir, que las concede localmente como sin
   * claves. Solo elige la línea que se escribe cuando el canal se cierra. Sin
   * ella, se asume que sí (el comportamiento de la 1.2.3).
   */
  palancasDependen?: () => boolean;
}

const TTL_POR_DEFECTO_MS = 300_000;
const TIMEOUT_MS = 10_000;

/**
 * La forma común del canal de entitlements: responde si la org (o el modo) tiene
 * un feature y si el control plane bloquea. `CanalDeEntitlements` la resuelve
 * contra savings.bivelio.com; `CanalComunitario` la concede entera, localmente.
 */
export interface FuenteDeEntitlements {
  tiene(feature: string): boolean;
  blockReason(): string | null;
}

/**
 * EL CANAL COMUNITARIO (open core). Sin clave de servicio no hay org que
 * consultar, así que el gateway concede LOCALMENTE las palancas de la casa:
 * la rebaja de TTL (`cache_ttl_tuning`), la elisión (`context_elision`), el
 * modelo hermano (`sibling_model_routing`) y el techo de esfuerzo
 * (`per_turn_effort`). Nada llama a la red: es el ahorro entero, gratis, y
 * lo que un license key añade es la nube (dashboard, org, metering de equipo).
 */
export class CanalComunitario implements FuenteDeEntitlements {
  tiene(): boolean {
    return true;
  }
  blockReason(): string | null {
    return null;
  }
}

/**
 * La clave dejó de valer con el proceso vivo (borrada o rotada). No corta nada.
 * Con una licencia de pago, como en la 1.2.3, las palancas caen con las features
 * (fail-closed); con Medir siguen, porque no cuelgan de la lista.
 */
const ARREGLO_401 = "create a new key at https://app.untwice.com/dashboard/install and relaunch";
const LINEA_401_PAGO =
  "[gateway] entitlements: BIVELIO_SERVICE_KEY is no longer recognised (HTTP 401): savings features disabled " +
  `and usage is not being reported; ${ARREGLO_401}`;
const LINEA_401_MEDIR =
  "[gateway] entitlements: BIVELIO_SERVICE_KEY is no longer recognised (HTTP 401): usage is not being reported " +
  `to your dashboard (the free Measure license keeps the levers working); ${ARREGLO_401}`;

export class CanalDeEntitlements {
  private readonly url: string;
  private readonly clave: string;
  private readonly ttlMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly log: (l: string) => void;
  private readonly avisar: (l: string) => void;
  private readonly palancasDependen: () => boolean;

  private features = new Set<string>();
  private razonDeBloqueo: string | null = null;
  private validoHasta = 0;
  private enVuelo: Promise<void> | null = null;
  private avisado = false;
  /** El último cierre salió por `avisar`: la vuelta a la normalidad también se dice por ahí. */
  private avisadoPorAviso = false;

  constructor(opts: OpcionesCanal) {
    this.url = opts.url;
    this.clave = opts.serviceAccountKey;
    this.ttlMs = opts.ttlMs ?? TTL_POR_DEFECTO_MS;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.log = opts.log ?? (() => {});
    this.avisar = opts.avisar ?? this.log;
    this.palancasDependen = opts.palancasDependen ?? (() => true);
    // Primer refresco en el arranque, sin bloquear a nadie.
    void this.refrescar();
  }

  /**
   * ¿La org tiene este feature AHORA según lo último que se supo?
   * Nunca bloquea: responde con la caché (vacía al inicio = apagado) y, si el
   * TTL venció, dispara un refresco en segundo plano.
   */
  tiene(feature: string): boolean {
    this.refrescarSiVencio();
    return this.features.has(feature);
  }

  /**
   * El último `reason` DEFINITIVO del control plane (un 200 con `reason`), o
   * null. Pegajoso: solo lo cambia otro 200. Dispara el mismo refresco por TTL
   * que `tiene()`.
   */
  blockReason(): string | null {
    this.refrescarSiVencio();
    return this.razonDeBloqueo;
  }

  /** Refresco explícito (los tests esperan a esta promesa). Jamás lanza. */
  refrescar(): Promise<void> {
    if (this.enVuelo) return this.enVuelo;
    this.enVuelo = this.pedir().finally(() => {
      this.enVuelo = null;
    });
    return this.enVuelo;
  }

  private refrescarSiVencio(): void {
    if (Date.now() > this.validoHasta && this.enVuelo === null) void this.refrescar();
  }

  private async pedir(): Promise<void> {
    try {
      const res = await this.fetchImpl(this.url, {
        method: "GET",
        headers: { authorization: `Bearer ${this.clave}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 401) {
        // Una clave borrada o rotada NO se cura sola, y el emisor tampoco puede
        // reportar con ella: se dice una vez, con el arreglo. La licencia ya
        // verificada sigue sirviendo. La caché de features se vacía: con una
        // licencia de pago caen con ella las palancas (fail-closed, como en la
        // 1.2.3); con Medir no cuelgan de ella y lo que se pierde es el reporte.
        this.cerrar("entitlements HTTP 401", this.palancasDependen() ? LINEA_401_PAGO : LINEA_401_MEDIR);
        return;
      }
      if (!res.ok) {
        this.cerrar(`entitlements HTTP ${res.status}`);
        return;
      }
      const json = (await res.json()) as { features?: unknown; refreshAfterSeconds?: unknown; reason?: unknown };
      if (!Array.isArray(json.features) || !json.features.every((f) => typeof f === "string")) {
        this.cerrar("entitlements response has an unexpected shape");
        return;
      }
      this.features = new Set(json.features);
      // Contrato del control plane: `reason` presente ⇔ org bloqueada.
      this.razonDeBloqueo = typeof json.reason === "string" && json.reason.trim() !== "" ? json.reason.trim() : null;
      const refresco = typeof json.refreshAfterSeconds === "number" && json.refreshAfterSeconds > 0
        ? Math.min(json.refreshAfterSeconds * 1000, this.ttlMs)
        : this.ttlMs;
      this.validoHasta = Date.now() + refresco;
      if (this.avisadoPorAviso) {
        // Quien leyó «disabled» por stderr tiene que leer también que volvió:
        // si no, se queda creyendo que la sesión entera corre sin palancas.
        // Pero «back to normal» solo si es verdad (lineaDeVuelta).
        const vuelta = lineaDeVuelta(this.razonDeBloqueo, this.features.size, this.palancasDependen());
        if (vuelta !== null) this.avisar(vuelta);
        this.avisadoPorAviso = false;
      }
      this.avisado = false;
    } catch (err) {
      this.cerrar(String(err));
    }
  }

  /**
   * Fail-closed: sin respuesta fiable no hay features — y se reintenta pronto.
   * (1.2.4: con una licencia de pago las palancas del gateway cuelgan de esta
   * lista, como en la 1.2.3; con Medir `servidor.ts` las concede localmente,
   * como sin claves. El bloqueo viaja en `reason`.)
   * NO toca `razonDeBloqueo`: un fallo de red no es una revocación.
   */
  private cerrar(motivo: string, linea?: string): void {
    this.features = new Set();
    // Reintento más frecuente que el TTL normal: estar apagados de más también cuesta.
    this.validoHasta = Date.now() + Math.min(60_000, this.ttlMs);
    if (!this.avisado) {
      this.avisado = true;
      // Por `avisar` (stderr, visible en los envoltorios) lo que cambia lo que
      // el usuario obtiene o le pide hacer algo: las palancas apagadas con una
      // licencia de pago, o la clave que ya no vale (401, `linea`). Con Medir y
      // la nube caída no se pierde nada (las palancas se conceden aquí): esa
      // línea sigue en `log`, sin pintar encima del terminal.
      const importa = linea !== undefined || this.palancasDependen();
      (importa ? this.avisar : this.log)(
        linea ??
          (this.palancasDependen()
            ? `[gateway] entitlements unavailable (${motivo}) — savings features disabled (fail-closed); traffic keeps flowing`
            : `[gateway] entitlements unavailable (${motivo}) — the organization status could not be refreshed; the free Measure license keeps the levers working and traffic keeps flowing`),
      );
      this.avisadoPorAviso = importa;
    }
  }
}

/** La vuelta tras un cierre avisado: el canal respondió bien otra vez y todo vuelve a ser como antes. */
export const LINEA_CANAL_DE_VUELTA =
  "[gateway] entitlements available again (your organization's license channel answers): back to normal from the next request";

/** La vuelta cuando el canal responde, pero la lista que trae no enciende ninguna palanca. */
export const LINEA_CANAL_SIN_FEATURES =
  "[gateway] entitlements available again (your organization's license channel answers), but it grants no savings features: the levers stay off; traffic keeps flowing";

/**
 * Qué decir cuando el canal vuelve a responder (un 200 con la forma buena)
 * tras un cierre que se avisó por `avisar`. «back to normal» SOLO si lo es:
 *
 *   · `reason` presente (org bloqueada, licencia revocada o caducada): ninguna
 *     línea aquí. Lo dice la transición de licencia del gateway, con su propia
 *     línea y su 402, en la siguiente petición; decir «back to normal» antes
 *     sería mentir.
 *   · la lista llega vacía y las palancas cuelgan de ella (licencia de pago):
 *     {@link LINEA_CANAL_SIN_FEATURES}, porque siguen apagadas.
 *   · si no, {@link LINEA_CANAL_DE_VUELTA}. Con Medir las palancas no cuelgan
 *     de la lista: una lista vacía tras un 401 es la normalidad (vuelve el
 *     reporte).
 */
export function lineaDeVuelta(razonDeBloqueo: string | null, features: number, palancasDependen: boolean): string | null {
  if (razonDeBloqueo !== null) return null;
  if (features === 0 && palancasDependen) return LINEA_CANAL_SIN_FEATURES;
  return LINEA_CANAL_DE_VUELTA;
}
