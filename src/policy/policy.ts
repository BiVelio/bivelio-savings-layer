import type { CanonicalRequest } from "../canonicalization/canonicalize.js";
import { normalizeText } from "../canonicalization/canonicalize.js";
import { primeraPersonaEnNormalizado } from "./primera-persona.js";
import { salidaVariableEnTextos } from "./salida-variable.js";
import { temaSensibleEnTextos } from "./tema-sensible.js";

/**
 * Policy engine: risk and freshness.
 *
 * This is the gate that decides which savings are *safe* for a given request.
 * The most dangerous failure of a savings layer is not a cache miss — it is
 * confidently returning a wrong answer (a stale price, another tenant's data, a
 * reused answer for a side-effecting action). The policy engine exists to make
 * those outcomes structurally impossible, not merely unlikely.
 */
export interface Policy {
  /** May the exact cache be read/written for this request? */
  allowExactCache: boolean;
  /** May the semantic cache even be *considered*? (still verified later) */
  allowSemanticCache: boolean;
  /** May concurrent equivalent requests be coalesced? */
  allowSingleflight: boolean;
  /** May we run natural-language compression on the context? */
  allowCompression: boolean;
  /**
   * May the SDK elide old, large tool_results before resending? Computed, not
   * hardcoded like `allowCompression`: eliding drops whole tool outputs, so it
   * honors the same vetoes as the semantic cache — write tools, freshness,
   * personalization, stochastic sampling and `day`.
   */
  allowElision: boolean;
  /** Does the request demand current/live data? */
  requiresFreshData: boolean;
  /** Does the request have (or request) side effects? */
  hasSideEffects: boolean;
  /** Is the response personalized to a user/account? */
  isPersonalized: boolean;
  /**
   * Is this agentic traffic? True when the request declares tools (read-only
   * ones included), carries tool calls or tool results, or holds more than one
   * user turn.
   *
   * Agentic traffic is kept out of the semantic cache by default, and only by
   * default: `savings.semanticCache: "include-agentic"` lets it in. Two runs of
   * an agent loop can differ only in what a tool returned, and the
   * deterministic guard compares figures, negation and word overlap, not
   * whether a tool said something else in words. The exact cache and elision
   * are not affected by this flag.
   */
  isAgentic: boolean;
  /**
   * Techo de antigüedad para una entrada de caché exacta, derivado del
   * `freshnessBucket`. `null` = sin techo propio (manda el TTL por defecto).
   * Existe porque el bucket NO particiona la clave —va crudo al hash y no rota—,
   * así que sin esto "hour" y "day" no significaban nada operativamente.
   */
  maxCacheAgeMs: number | null;
  /**
   * The user turns touch a sensitive topic (self-harm or suicide, a mental
   * health crisis, a medical emergency), or null. With a topic, neither the
   * exact nor the semantic cache is used and no reference record is left: the
   * answer is measured and served, never replayed or credited as a saving.
   */
  sensitiveTopic: "self-harm" | "mental-health-crisis" | "medical-emergency" | null;
  reasons: string[];
}

/**
 * Marcadores léxicos, en los 12 idiomas que el producto sirve.
 *
 * Estaban SOLO en inglés y español. Como de `PERSONAL_MARKERS` sale lo único que
 * apaga la caché exacta, el singleflight y la caché semántica cuando no hay
 * `principal`, en los otros 10 idiomas el guardarraíl no casaba nunca: dos
 * usuarios del mismo tenant preguntando «Wie hoch ist mein Kontostand?»
 * compartían entrada de caché y el segundo recibía el saldo del primero — y el
 * informe lo apuntaba como acierto de caché, o sea como AHORRO.
 *
 * Las preguntas en primera persona SIN ninguna de estas palabras («How much do I
 * owe?», «¿Cuánto debo?») las reconoce `primera-persona.ts` (GW-1, 2026-12-15), y
 * cuentan igual.
 *
 * Sigue siendo una heurística léxica, con sus falsos negativos. Es una red de
 * seguridad para quien no pasa `context.sessionId`; el aislamiento de verdad lo da
 * el `principal`, que mete al usuario en la clave. Por eso conviene leer esto como
 * "reduce el daño por defecto", no como "garantiza el aislamiento".
 */
const FRESHNESS_MARKERS = new RegExp(
  "\\b(" +
    [
      // en
      "now|today|current|currently|latest|live|price|prices|stock|availability|weather|score|breaking",
      // es
      "ahora|hoy|actual|actualmente|ultimo|último|precio|precios|disponibilidad|cotizacion|cotización",
      // ca
      "ara|avui|preu|preus|disponibilitat|darrer",
      // fr
      "maintenant|aujourd'hui|actuel|actuelle|dernier|prix|disponibilite|disponibilité|meteo|météo",
      // de
      "jetzt|heute|aktuell|aktuelle|neueste|preis|preise|verfugbarkeit|verfügbarkeit|wetter|kurs",
      // it
      "adesso|oggi|attuale|ultimo|prezzo|prezzi|disponibilita|disponibilità|meteo",
      // pt
      "agora|hoje|atual|ultimo|último|preco|preço|precos|preços|disponibilidade|cotacao|cotação",
      // nl
      "nu|vandaag|huidige|laatste|prijs|prijzen|beschikbaarheid|weer|koers",
      // pl
      "teraz|dzisiaj|dzis|dziś|aktualny|aktualna|najnowszy|cena|ceny|dostepnosc|dostępność|pogoda",
      // tr
      "simdi|şimdi|bugun|bugün|guncel|güncel|son|fiyat|fiyatlar|stok|hava",
      // id
      "sekarang|hari ini|terkini|terbaru|harga|ketersediaan|cuaca",
      // vi
      "bay gio|bây giờ|hom nay|hôm nay|hien tai|hiện tại|moi nhat|mới nhất|gia|giá|thoi tiet|thời tiết",
    ].join("|") +
    ")\\b",
  "i",
);

const PERSONAL_MARKERS = new RegExp(
  "\\b(" +
    [
      // en
      "my|mine|our|ours|account|balance|subscription|invoice|order|profile",
      // es
      "mi|mis|mio|mío|nuestro|nuestra|cuenta|factura|pedido|saldo|suscripcion|suscripción|perfil",
      // ca
      "meu|meva|nostre|compte|factura|comanda|saldo|subscripcio|subscripció|perfil",
      // fr
      "mon|ma|mes|notre|nos|compte|solde|facture|commande|abonnement|profil",
      // de
      "mein|meine|meinem|unser|unsere|konto|kontostand|saldo|rechnung|bestellung|abo|abonnement|profil",
      // it
      "mio|mia|miei|nostro|nostra|conto|saldo|fattura|ordine|abbonamento|profilo",
      // pt
      "meu|minha|meus|nosso|nossa|conta|saldo|fatura|pedido|assinatura|perfil",
      // nl
      "mijn|onze|ons|rekening|saldo|factuur|bestelling|abonnement|profiel",
      // pl
      "moj|mój|moja|moje|nasz|nasza|konto|saldo|faktura|zamowienie|zamówienie|subskrypcja|profil",
      // tr
      "benim|bizim|hesap|hesabim|hesabım|bakiye|fatura|siparis|sipariş|abonelik|profil",
      // id
      "saya|kami|akun|saldo|tagihan|pesanan|langganan|profil",
      // vi
      "cua toi|của tôi|tai khoan|tài khoản|so du|số dư|hoa don|hóa đơn|don hang|đơn hàng|thue bao|thuê bao",
    ].join("|") +
    ")\\b",
  "i",
);

/**
 * ¿Habla este texto normalizado de los datos de alguien? La misma regla para la
 * petición y para lo que ya está guardado: el pipeline la usa para no servir una
 * respuesta de la caché semántica que escribió una versión con menos palabras.
 */
export function textoPersonal(normalizado: string): boolean {
  return PERSONAL_MARKERS.test(normalizado) || primeraPersonaEnNormalizado(normalizado);
}

/**
 * Las reglas de la política se compilan la primera vez que se usan, y en la 1.2.11
 * son muchas más (las preguntas personales en doce idiomas): unos cientos de
 * milisegundos de CPU. `createSavingsLayer` llama a esto para que los pague al
 * crearse la capa y no la primera petición, que es la que mide quien llama. Una
 * vez por proceso; importar el paquete sigue sin pagarlo (`bvsala --version`).
 */
let politicaPreparada = false;
export function prepararPolitica(): void {
  if (politicaPreparada) return;
  politicaPreparada = true;
  // Dos pasadas: el motor compila cada expresión en la primera y la pasa a código
  // nativo en la segunda. Sin coincidencias, para que se prueben las trece; con
  // letras de varias escrituras, cifras, € y un emoji, para los pliegues.
  const muestras = [
    "Résumé of the café notes: naïve façade, Ærø, Łódź, straße, 12,50 € and ½ — сводка 概要 😀 `code` \"cita\"",
    "ok",
  ];
  // Solo es un adelanto: si algo fallara aquí, que lo vea la primera petición, como antes, y no
  // que tumbe createSavingsLayer.
  try {
    for (let i = 0; i < 2; i++) {
      for (const m of muestras) {
        const n = normalizeText(m);
        PERSONAL_MARKERS.test(n);
        primeraPersonaEnNormalizado(n);
        temaSensibleEnTextos([m]);
        salidaVariableEnTextos([n], false);
      }
    }
  } catch {
    // nada: la primera petición compila lo que falte
  }
}

export function evaluatePolicy(c: CanonicalRequest): Policy {
  const reasons: string[] = [];
  const text = c.normalizedText;
  const turnosDeUsuarioNormalizados = c.messages
    .filter((m) => m.role === "user")
    .map((m) => (typeof m.content === "string" ? normalizeText(m.content) : ""));

  const hasWriteTools = (c.original.tools ?? []).some(
    (t) => t.risk === "write" || t.risk === "destructive",
  );
  const requiresFreshData =
    c.freshnessBucket === "live" ||
    c.freshnessBucket === "hour" ||
    FRESHNESS_MARKERS.test(text);
  // La personalización la delata el TEXTO, no el tenant. La condición
  // `tenantId !== "anonymous"` dejaba el guardarraíl muerto justo en la
  // configuración por defecto —que es la que más protección necesita, no la que
  // menos— porque canonicalize() rellena tenantId con "anonymous" cuando no se
  // pasa contexto.
  //
  // Los posesivos se buscan en toda la conversación, como siempre; la primera
  // persona, solo en los turnos de USUARIO: el «I» del asistente es el asistente.
  const isPersonalized =
    PERSONAL_MARKERS.test(text) || turnosDeUsuarioNormalizados.some(primeraPersonaEnNormalizado);
  const stochastic = (c.temperature ?? 0) > 0.3 && c.seed == null;
  // TEMA SENSIBLE (2026-09-29, decisión del dueño): una petición sobre
  // autolesión, una crisis de salud mental o una emergencia médica no se
  // cachea, aunque la respuesta sea útil. Solo los turnos de USUARIO: que el
  // asistente haya remitido a una línea de crisis no hace sensible la petición.
  const sensitiveTopic = temaSensibleEnTextos(
    c.messages.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : "")),
  );

  // SALIDA QUE DEBE VARIAR O QUE DEPENDE DEL RELOJ (N6, 2026-11-19): «dame una
  // contraseña aleatoria», «generate a new UUID», «roll a dice», «what time is
  // it». Una lista corta en inglés y español (salida-variable.ts) que apaga la
  // caché exacta y la semántica. NO cambia cómo se trata la ausencia de
  // `temperature`: `stochastic`, arriba, sigue igual.
  const salidaVariable = salidaVariableEnTextos(turnosDeUsuarioNormalizados, c.seed != null);

  // ─── Tráfico agéntico: fuera de la caché semántica salvo que se pida ───
  //
  // POR QUÉ. LiteLLM, «Semantic caching»
  // (https://docs.litellm.ai/docs/proxy/caching_semantic, consultado el
  // 2026-09-27): «Semantic caching is designed for single-shot prompts. On
  // multi-turn or agentic traffic it will replay stale responses.» y «The
  // recommendation is to keep semantic caching for single-shot traffic and
  // exclude agentic traffic.» Añade que subir el umbral de similitud no lo
  // arregla de forma fiable.
  //
  // EL MATIZ, medido sobre este código: el fallo que describen —cada turno casa
  // con la entrada del turno anterior— aquí está bloqueado por construcción,
  // porque `keyTokensMatch` exige el mismo número de turnos y los mismos roles.
  // Lo que queda es otra cosa: ENTRE ejecuciones o sesiones, dos historias de la
  // misma longitud que solo difieren en el resultado de una herramienta (dicho
  // con palabras, sin cifras distintas, con Jaccard ≥ 0,75 por turno) pasan la
  // verja. Y la verja no puede saber que «no hay stock» y «queda poco stock» son
  // dos estados del mundo distintos.
  //
  // LA DEFINICIÓN ES DETERMINISTA Y NO TIENE UMBRAL. Declara herramientas
  // (aunque sean de lectura), o lleva llamadas o resultados de herramientas, o
  // tiene MÁS DE UN turno de usuario. «Multi-turno largo» no tiene fuente
  // numérica, así que se adopta el criterio de la fuente —«single-shot»— en vez
  // de inventar un número. DIAL: si alguien quiere un umbral de turnos, que salga
  // de medir en tráfico real, no de un comentario.
  //
  // `"include-agentic"` levanta SOLO este veto. Los de seguridad —escritura,
  // frescura, personalización, muestreo estocástico y `day`— siguen mandando
  // pase lo que pase. La caché exacta y la elisión no miran esta señal: la
  // exacta repite la MISMA petición (mismo catálogo, mismos resultados) y la
  // elisión existe precisamente para el tráfico agéntico.
  const turnosDeUsuario = c.messages.filter((m) => m.role === "user").length;
  const conHerramientas = (c.original?.tools?.length ?? 0) > 0;
  const conHistorialDeHerramientas = c.messages.some(
    (m) => m.role === "tool" || (m.role === "assistant" && (m.toolCalls?.length ?? 0) > 0),
  );
  const isAgentic = conHerramientas || conHistorialDeHerramientas || turnosDeUsuario > 1;
  const incluyeAgentico = c.original?.savings?.semanticCache === "include-agentic";

  if (hasWriteTools) reasons.push("write/destructive tools present");
  if (requiresFreshData) reasons.push("freshness-sensitive request");
  if (isPersonalized) reasons.push("personalized/account-scoped request");
  if (stochastic) reasons.push("stochastic sampling (temp>0.3, no seed)");
  if (salidaVariable !== null) {
    reasons.push(
      salidaVariable === "clock"
        ? "the request asks for the current time or date → exact and semantic cache off"
        : "the request asks for a random or freshly generated output → exact and semantic cache off " +
          "(set a seed to make it repeatable)",
    );
  }
  if (sensitiveTopic !== null) {
    reasons.push(
      `sensitive topic (${sensitiveTopic}) → exact and semantic cache off, no reference record ` +
        "(measured and served, never replayed or credited)",
    );
  }

  // Exact cache is safe when the key isolates tenant/scope AND the answer can't
  // go stale under us. Also disabled for deliberately stochastic outputs, where an
  // identical replay isn't what the caller wants.
  //
  // AQUÍ HABÍA UNA INVERSIÓN. La regla era `requiresFreshData && (bucket == null ||
  // bucket === "any")`, justificada con que un bucket explícito "particiona la
  // clave por tiempo, así que rota sola". Eso es FALSO: `freshnessBucket` es un
  // enum de cuatro literales fijos que `buildExactKey` mete crudo en el material
  // del hash — el literal "live" es constante, así que la clave es idéntica dentro
  // de un segundo o dentro de un día. Consecuencia: declarar `freshnessBucket:
  // "live"`, que es lo MÁS estricto que puede decir un integrador, era justo lo
  // que ENCENDÍA la caché exacta con un TTL de 24 h. Quien no declaraba nada
  // quedaba protegido y quien hacía bien su trabajo recibía respuestas de hace
  // medio día. Reproducido: "what is the current price of BTC?" servida a las 12 h
  // con `ageMs = 43.200.000` y 100 % de ahorro acreditado.
  //
  // Ahora el bucket manda de verdad y en la dirección correcta:
  //   live  -> nunca se cachea (la respuesta debe ser de AHORA)
  //   hour  -> se cachea, con un techo de 1 h
  //   day   -> se cachea, con un techo de 24 h
  //   any/ausente + el texto huele a frescura -> no se cachea
  // El techo lo aplica el pipeline al escribir y al leer (`maxCacheAgeMs`), que es
  // lo único que de verdad hace caducar una entrada.
  const freshWithoutBucket =
    requiresFreshData && (c.freshnessBucket == null || c.freshnessBucket === "any");
  const liveNoCache = c.freshnessBucket === "live";

  // Una respuesta personalizada solo se puede cachear si la clave AÍSLA a quien
  // pregunta. La clave exacta lleva tenant y scope, pero los dos son compartidos
  // por defecto ("anonymous" / "default"), así que dos usuarios de la misma
  // organización preguntando "cuál es el saldo de mi cuenta" caían en la misma
  // entrada: el segundo recibía la respuesta del primero. `allowExactCache`
  // calculaba isPersonalized y no lo miraba.
  //
  // Con principal (sessionId) la clave sí separa y el cacheo es seguro y útil;
  // sin él, se apaga. El tráfico no personalizado no pierde ni un acierto.
  const personalizedWithoutPrincipal = isPersonalized && c.principal == null;
  // `hasWriteTools` TAMBIÉN apaga la caché exacta. El contrato lo promete
  // literalmente ("Write/destructive tools are never cached", ToolRisk en
  // contracts/types.ts) y la semántica y el singleflight ya lo cumplían — solo
  // esta condición lo omitía. Reproducido: dos generate() idénticos con un tool
  // risk:"write" y texto imperativo neutro («send the weekly report»): el
  // segundo salía de caché con netSavings=1, la acción no se ejecutaba y el
  // informe vendía como ahorro un trabajo que nunca se hizo.
  const allowExactCache =
    !stochastic &&
    !freshWithoutBucket &&
    !liveNoCache &&
    !personalizedWithoutPrincipal &&
    !hasWriteTools &&
    sensitiveTopic === null &&
    salidaVariable === null;
  if (hasWriteTools) reasons.push("write/destructive tools → exact cache off (side effects must execute)");
  if (liveNoCache) reasons.push("freshnessBucket=live → exact cache off (answer must be current)");
  if (freshWithoutBucket) reasons.push("freshness-sensitive without a freshness bucket → exact cache off");
  if (personalizedWithoutPrincipal) {
    reasons.push("personalized request with no principal (context.sessionId) → exact cache off");
  }

  // Semantic cache is far more restricted: read-only, non-personalized,
  // non-fresh, deterministic-enough. Even then, a downstream verifier must
  // still confirm the hit.
  const allowSemanticCache =
    !hasWriteTools &&
    !requiresFreshData &&
    !isPersonalized &&
    !stochastic &&
    c.freshnessBucket !== "day" &&
    sensitiveTopic === null &&
    salidaVariable === null &&
    (!isAgentic || incluyeAgentico);
  if (isAgentic && !incluyeAgentico) {
    reasons.push(
      "agentic request (tools, tool calls/results or more than one user turn) → semantic cache off " +
        'by default (opt in with savings.semanticCache: "include-agentic")',
    );
  } else if (isAgentic && incluyeAgentico) {
    reasons.push(
      'agentic request admitted to the semantic cache by savings.semanticCache: "include-agentic" ' +
        "(write, freshness, personalization and sampling vetoes still apply)",
    );
  }

  // Elisión de tool_results: se calcula IGUAL que la caché semántica, y por la
  // misma razón. Borrar la salida de una herramienta vieja de una conversación
  // con escritura/estado puede esconderle al modelo el resultado de una acción;
  // en una petición fresca o personalizada, el contexto viejo puede ser justo lo
  // que hace falta. NO se copia el `allowCompression: true` cableado de abajo: la
  // elisión quita información entera, no la reescribe más corta, así que debe
  // honrar los vetos por turno, no ignorarlos.
  const allowElision =
    !hasWriteTools &&
    !requiresFreshData &&
    !isPersonalized &&
    !stochastic &&
    c.freshnessBucket !== "day";

  return {
    allowExactCache,
    allowSemanticCache,
    allowElision,
    // Singleflight fusiona dos peticiones idénticas concurrentes y le da a las
    // DOS la misma respuesta. Con una petición personalizada sin principal, eso
    // es la misma fuga que la caché exacta: el segundo usuario recibe la
    // respuesta calculada para el primero. Se calculaba `personalizedWithoutPrincipal`
    // arriba, se aplicaba a la caché exacta, y aquí se ignoraba — dejando abierta
    // la misma puerta por otra vía.
    allowSingleflight: !hasWriteTools && !personalizedWithoutPrincipal,
    allowCompression: true,
    requiresFreshData,
    hasSideEffects: hasWriteTools,
    isPersonalized,
    isAgentic,
    maxCacheAgeMs:
      c.freshnessBucket === "hour" ? 3_600_000 : c.freshnessBucket === "day" ? 86_400_000 : null,
    sensitiveTopic,
    reasons,
  };
}
