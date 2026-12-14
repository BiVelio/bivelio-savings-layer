/**
 * EL INFORME de la batería, en español llano. Separa lo MEDIDO en esta ejecución
 * de lo INFERIDO y de lo que quedó sin comprobar, y no pone ninguna cifra que no
 * salga de un contador (recibos del gateway, usage del proveedor o total_cost_usd).
 */
import type { Apunte } from "./gasto.js";
import { usd } from "./gasto.js";
import type { Caso, Resultado } from "./casos.js";

export interface Fila {
  caso: Caso;
  resultado: Resultado | null;
  /** Por qué no se ejecutó, si no se ejecutó. */
  noEjecutado?: string;
  apunte?: Apunte;
}

export interface DatosDelInforme {
  fecha: string;
  seco: boolean;
  topeUsd: number;
  gastoUsd: number;
  /** La parte de `gastoUsd` que son techos apuntados sin contador (no medidos). */
  noMedidoUsd?: number;
  /** ¿Se lanzó el brazo en directo antes que el del gateway? */
  directoPrimero?: boolean;
  gateway: string;
  comando: string;
  claudeCode: string;
  conOpenAI: boolean;
  largo: boolean;
  dir: string;
  filas: Fila[];
  minutos: number;
}

const ETIQUETA: Record<string, string> = { ok: "Correcto", fallo: "FALLO", invalido: "NO VÁLIDO", omitido: "Omitido" };
const pct = (x: number | null | undefined): string => (x === null || x === undefined ? "—" : `${(x * 100).toFixed(1).replace(".", ",")} %`);
const celda = (s: string): string => s.replace(/\|/g, "/").replace(/\n/g, " ");

export function escribirInforme(d: DatosDelInforme): string {
  const hechas = d.filas.filter((f) => f.resultado);
  const ok = hechas.filter((f) => f.resultado!.estado === "ok").length;
  const malas = hechas.filter((f) => f.resultado!.estado !== "ok");
  const sinHacer = d.filas.filter((f) => !f.resultado);
  const L: string[] = [];
  L.push(`# Batería con API de pago real — ${d.fecha}${d.seco ? " — ENSAYO EN SECO" : ""}`, "");
  if (d.seco) {
    L.push(
      "> **ESTO ES UN ENSAYO EN SECO.** No se llamó a ningún proveedor ni se leyó ninguna clave: todo fue contra un proveedor falso local, con un Claude Code de mentira y tokens de usage inventados.",
      "> **Ninguna cifra de este documento es una medición.** Solo demuestra que el arnés, el tope de gasto, el filtro de secretos y el informe funcionan.",
      "",
    );
  }
  L.push("## En corto", "");
  L.push(`- Casos ejecutados: ${hechas.length} de ${d.filas.length}. Correctos: ${ok}. Con fallo o no válidos: ${malas.length}. Sin ejecutar: ${sinHacer.length}.`);
  const noMedido = d.noMedidoUsd ?? 0;
  L.push(
    `- Gasto apuntado: **${usd(d.gastoUsd)}** de un tope de ${usd(d.topeUsd, 2)}${d.seco ? " (falso: usage inventado)" : ""}. ` +
      (noMedido > 0 ? `De ellos, ${usd(d.gastoUsd - noMedido)} salen de un contador y **${usd(noMedido)} NO son una medición**: son techos apuntados como peor caso en casos que no dejaron contador. ` : "Todo sale de contadores (recibos, usage o total_cost_usd). ") +
      `Duración: ${d.minutos.toFixed(0)} min.`,
  );
  L.push(`- Gateway probado: ${d.gateway}. Claude Code: ${d.claudeCode}.`);
  if (malas.length) L.push(`- **Mirar primero:** ${malas.map((f) => `${f.caso.id} (${ETIQUETA[f.resultado!.estado]})`).join(", ")}.`);
  if (!d.seco) L.push("- **Comprobación que solo puede hacer el CEO:** el gasto del espacio de trabajo de pruebas en la consola de Anthropic debe parecerse al gasto medido de arriba. Esa es la factura de verdad; lo de aquí son contadores.");
  L.push("");

  L.push("## Resultado por caso", "");
  L.push("| Caso | Resultado | Coste (medido, salvo que diga otra cosa) | Ahorro que acredita el producto | Ahorro real medido | Gasto acumulado |", "|---|---|---|---|---|---|");
  for (const f of d.filas) {
    if (!f.resultado) {
      L.push(`| ${f.caso.id} · ${celda(f.caso.titulo)} | No ejecutado: ${celda(f.noEjecutado ?? "")} | — | — | — | — |`);
      continue;
    }
    const r = f.resultado;
    L.push(`| ${f.caso.id} · ${celda(f.caso.titulo)} | ${ETIQUETA[r.estado]} | ${r.costeNoMedido ? `≤ ${usd(r.costeUsd)} (techo, NO medido)` : usd(r.costeUsd)} | ${r.ahorroAcreditadoUsd === undefined ? "no aplica" : usd(r.ahorroAcreditadoUsd)} | ${r.ahorroRealMedido === undefined ? (f.caso.grupo === "a" || f.caso.grupo === "b" ? "ver comparaciones" : "no aplica") : pct(r.ahorroRealMedido)} | ${usd(f.apunte?.acumuladoUsd)} |`);
  }
  L.push("");

  // Las comparaciones entre casos: por el gateway frente a en directo, y cada opción frente a su control.
  const de = (id: string) => d.filas.find((f) => f.caso.id === id)?.resultado ?? null;
  const pares: string[] = [];
  // La misma comparación sin el efecto de la caché: los tokens de cada brazo y lo que costarían con TODA la entrada a precio normal.
  const tk = (r: Resultado): string => (r.tokens ? `entrada ${r.tokens.entrada}, caché escrita ${r.tokens.cacheEscrita}, caché leída ${r.tokens.cacheLeida}, salida ${r.tokens.salida}` : "sin tokens");
  const sinCache = (a: Resultado, b: Resultado, na: string, nb: string): string => {
    if (!a.tokens || !b.tokens) return " Tokens: sin dato.";
    const ca = a.tokens.costeSinCacheUsd;
    const cb = b.tokens.costeSinCacheUsd;
    const neutra = ca !== null && cb !== null && cb > 0 ? ` Sin el efecto de la caché (toda la entrada a precio normal; es un cálculo, no una factura): ${usd(ca)} ${na}, ${usd(cb)} ${nb}: ${ca >= cb ? "+" : "−"}${pct(Math.abs((ca - cb) / cb))}.` : "";
    return ` Tokens ${na}: ${tk(a)}. Tokens ${nb}: ${tk(b)}.${neutra}`;
  };
  for (const f of d.filas) {
    const directo = de(`${f.caso.id}d`);
    if (!f.resultado || !directo || f.caso.grupo !== "a") continue;
    if (f.resultado.estado === "invalido" || directo.estado === "invalido" || directo.costeUsd <= 0) continue;
    // Solo se comparan dos brazos COMPLETOS y con coste medido: una sesión fallida o un techo apuntado no son comparables.
    if (f.resultado.estado !== "ok" || directo.estado !== "ok" || f.resultado.costeNoMedido || directo.costeNoMedido) {
      pares.push(`- **${f.caso.id} frente a ${f.caso.id}d** (${f.caso.titulo.split(" · ")[1]}): NO SE COMPARA, porque uno de los dos brazos falló o no dejó un coste medido.`);
      continue;
    }
    const dif = (f.resultado.costeUsd - directo.costeUsd) / directo.costeUsd;
    pares.push(`- **${f.caso.id} frente a ${f.caso.id}d** (${f.caso.titulo.split(" · ")[1]}): por el gateway ${usd(f.resultado.costeUsd)}, en directo ${usd(directo.costeUsd)}: ${dif >= 0 ? "+" : "−"}${pct(Math.abs(dif))} por el gateway.${sinCache(f.resultado, directo, "por el gateway", "en directo")}`);
  }
  const control = (id: string, ctrl: string, nombre: string) => {
    const a = de(id);
    const c = de(ctrl);
    if (!a || !c || c.costeUsd <= 0 || a.estado === "invalido" || c.estado === "invalido") return;
    if (a.estado !== "ok" || c.estado !== "ok" || a.costeNoMedido || c.costeNoMedido) {
      pares.push(`- **${id} frente a ${ctrl}** (${nombre}): NO SE COMPARA, porque uno de los dos brazos falló o no dejó un coste medido.`);
      return;
    }
    const dif = (a.costeUsd - c.costeUsd) / c.costeUsd;
    pares.push(`- **${id} frente a ${ctrl}** (${nombre}): ${usd(a.costeUsd)} con la opción, ${usd(c.costeUsd)} en el control (que se lanzó ANTES): ${dif >= 0 ? "+" : "−"}${pct(Math.abs(dif))}. El gateway acreditó ${usd(a.ahorroAcreditadoUsd ?? null)}.${sinCache(a, c, "con la opción", "en el control")}`);
  };
  control("b4", "b3", "palancas apagadas frente a por defecto");
  control("b5", "b3", "solo-observar frente a por defecto");
  control("b6", "b3", "techo de esfuerzo low frente a por defecto");
  control("b8", "b7", "modelo hermano frente a sin él");
  if (pares.length) {
    L.push("## Comparaciones de coste real", "");
    L.push(...pares, "");
    L.push(
      d.seco
        ? "_En seco estas diferencias no significan nada: el proveedor falso no simula precios ni cachés reales._"
        : "**Cómo leerlas (inferido):** cada brazo es UNA sola sesión de Claude Code, y dos sesiones iguales no gastan lo mismo (el modelo no repite los mismos pasos). Una diferencia de unos pocos puntos entre dos brazos no demuestra nada; solo vale el signo cuando la diferencia es grande, o repetir la batería varias veces.",
      "",
      `**SESGO DE ORDEN (no corregido):** los dos brazos de cada par se lanzan uno detrás de otro con la misma tarea y el mismo modelo, y el SEGUNDO puede leer de la caché de Anthropic lo que el primero pagó por escribir (el 14-12-2026, la misma tarea costó 0,33 $ la primera vez y 0,22 $ la segunda). En esta tirada, en los pares del grupo a fue primero ${d.directoPrimero ? "el brazo EN DIRECTO, así que el sesgo favorece al gateway" : "el brazo POR EL GATEWAY, así que el sesgo favorece al directo"}; en el grupo b, el control (b3, b7) va siempre primero, así que el sesgo favorece a la opción. Mira en cada par los tokens de «caché escrita» y «caché leída»: si el segundo brazo leyó mucho más y escribió mucho menos, la diferencia de coste es del orden, no del producto. Para separarlo hace falta otra tirada con el orden contrario (\`--directo-primero\`) o varias repeticiones.`,
      "",
    );
  }

  L.push("## Caso a caso", "");
  for (const f of d.filas) {
    L.push(`### ${f.caso.id} · ${f.caso.titulo}`, "");
    L.push(`- **Qué comprueba:** ${f.caso.queComprueba}`);
    if (!f.resultado) {
      L.push(`- **No ejecutado:** ${f.noEjecutado ?? "sin motivo"}`, "");
      continue;
    }
    const r = f.resultado;
    L.push(`- **Resultado (medido):** ${ETIQUETA[r.estado]}. ${r.resumen}`);
    L.push(`- **${r.costeNoMedido ? "Coste APUNTADO (NO medido)" : "Coste medido"}:** ${r.costeNoMedido ? "≤ " : ""}${usd(r.costeUsd)} (${r.fuenteDelCoste}). Estimación previa: ${usd(f.caso.estimadoUsd, 2)}.`);
    if (r.ahorroAcreditadoUsd !== undefined) L.push(`- **Ahorro que acredita el producto en su recibo:** ${usd(r.ahorroAcreditadoUsd)}.`);
    if (r.ahorroRealMedido !== undefined) L.push(`- **Ahorro real medido contra su brazo de comparación:** ${pct(r.ahorroRealMedido)}.`);
    if (r.frenteALoAnunciado) L.push(`- **Frente a lo anunciado:** ${r.frenteALoAnunciado}`);
    L.push("");
  }

  L.push("## Medido, inferido y sin comprobar", "");
  L.push("**Medido en esta ejecución**" + (d.seco ? " (en seco: medido contra el proveedor falso, sin valor como cifra)" : ""), "");
  L.push("- Los resultados, costes y recibos de la tabla, con la fuente de cada coste al lado.", "- Si cada sesión de Claude Code usó la clave de API, SOLO en los casos donde Claude Code lo escribió al arrancar o el gateway dio recibos sin marca de suscripción; donde no, el propio caso dice «SIN COMPROBAR».", "");
  L.push("**Inferido**", "");
  L.push(
    "- Las comparaciones entre dos sesiones de Claude Code (una sola por brazo, y con el sesgo de orden explicado arriba).",
    "- Los costes marcados «NO medido»: son el techo del caso, apuntado porque no hubo contador.",
    "- El coste a precio de lista es la factura: lo confirma solo la consola de Anthropic.",
    "- El precio de lectura de caché de Haiku 5.5 usado por el contador del arnés (0,1× la entrada).",
    "- En c1 y c2 la capa es el fuente actual del repositorio, no el paquete 0.4.31 de la tirada publicada.",
    "",
  );
  L.push("**Sin comprobar**", "");
  const sin = [
    ...sinHacer.map((f) => `${f.caso.id} (${f.caso.titulo}): ${f.noEjecutado ?? "no ejecutado"}.`),
    ...(d.largo ? [] : ["La sesión de 60 minutos (se lanza con --largo)."]),
    ...(d.conOpenAI ? [] : ["El GSM8K publicado con gpt-4o-mini (hace falta la clave «untwice-pruebas-openai» en el llavero)."]),
    "Sesiones de varias horas, reposo del portátil, otros terminales (Codex, Cursor) y otros proveedores.",
  ];
  L.push(...sin.map((s) => `- ${s}`), "");

  L.push("## Gasto y cómo se lanzó", "");
  L.push(`- Comando: \`${d.comando}\``);
  L.push(`- Gasto apuntado total: ${usd(d.gastoUsd)}${noMedido > 0 ? ` (${usd(noMedido)} sin contador)` : ""}. Tope del arnés: ${usd(d.topeUsd, 2)}. El límite duro es el del espacio de trabajo en la consola.`);
  L.push(`- Logs (ya filtrados de secretos), artefactos y proyectos de las sesiones: \`${d.dir}\`.`);
  L.push("- La clave se leyó del llavero solo dentro del arnés y viajó solo por el entorno de cada proceso hijo. Al acabar, conviene revocarla en la consola.", "");
  return L.join("\n");
}
