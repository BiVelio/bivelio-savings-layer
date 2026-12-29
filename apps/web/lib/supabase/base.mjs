// @ts-check
/**
 * QUÉ BASE USA ESTE DESPLIEGUE: UN SOLO INTERRUPTOR (`BVSALA_BASE`).
 *
 * UnTwice se muda a un proyecto de Supabase propio. Durante la mudanza conviven
 * dos juegos de variables, y `BVSALA_BASE` elige uno ENTERO: la dirección, la
 * clave pública y la de servicio salen siempre del mismo juego. Nunca se
 * completa uno con piezas del otro, que uniría la dirección de una base con la
 * clave de la otra.
 *
 *   vacía o «vieja» (hoy) → las variables de siempre;
 *   «nueva»               → las que empiezan por UNTWICE_ / NEXT_PUBLIC_UNTWICE_;
 *   cualquier otra cosa   → ninguna: el acceso queda desactivado, y en
 *                           Producción la construcción falla.
 *
 * SIN DIRECCIÓN DE RESERVA. Hasta diciembre de 2026, sin la variable de la
 * dirección la app usaba en silencio la base de siempre, también en una vista
 * previa. Ahora, sin dirección no hay base (`authConfigured` es falso).
 *
 * Es `.mjs` porque lo leen dos sitios: `next.config.mjs` (la CSP y la
 * comprobación al construir), que no puede importar TypeScript, y `env.ts`.
 * No lee `process.env`: recibe los valores. Ningún mensaje de aquí lleva el
 * valor de una variable, solo su nombre.
 */

/** @typedef {Readonly<Record<string, string | undefined>>} Entorno */
/** @typedef {"vieja" | "nueva"} Base */

export const VAR_BASE = "BVSALA_BASE";

/** Las variables de cada base. `servicio`: la primera que esté puesta manda. */
export const VARIABLES_DE_LA_BASE = /** @type {const} */ ({
  vieja: {
    url: "NEXT_PUBLIC_SUPABASE_URL",
    publica: "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    servicio: ["BVSALA_SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"],
  },
  nueva: {
    url: "NEXT_PUBLIC_UNTWICE_SUPABASE_URL",
    publica: "NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY",
    servicio: ["UNTWICE_SUPABASE_SECRET_KEY"],
  },
});

/**
 * La base elegida, o `null` si el valor no se entiende.
 * @param {string | undefined} valor
 * @returns {Base | null}
 */
export function baseElegida(valor) {
  const v = (valor ?? "").trim().toLowerCase();
  if (v === "" || v === "vieja") return "vieja";
  return v === "nueva" ? "nueva" : null;
}

/**
 * La base elegida con SU dirección y SU clave pública; cadenas vacías si faltan.
 * @param {Entorno} env
 * @returns {{ base: Base | null, url: string, clavePublica: string }}
 */
export function conexionDe(env) {
  const base = baseElegida(env[VAR_BASE]);
  if (base === null) return { base, url: "", clavePublica: "" };
  const v = VARIABLES_DE_LA_BASE[base];
  return { base, url: env[v.url]?.trim() ?? "", clavePublica: env[v.publica]?.trim() ?? "" };
}

/**
 * La clave de servicio de ESA base: nunca la de la otra.
 * @param {Base | null} base
 * @param {Entorno} env
 * @returns {string | undefined}
 */
export function claveDeServicioDe(base, env) {
  if (base === null) return undefined;
  const nombre = VARIABLES_DE_LA_BASE[base].servicio.find((n) => env[n]?.trim());
  return nombre ? env[nombre]?.trim() : undefined;
}

/**
 * El origen de una dirección http(s), o `null` si no lo es.
 * @param {string} url
 */
export function origenDe(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * De qué es una clave de Supabase, por su forma: las de ahora lo dicen en el
 * prefijo y las antiguas (JWT) en su `role`. `null` si no se sabe, que no es un
 * fallo. No comprueba la firma: solo sirve para ver una clave en la casilla de otra.
 * @param {string} clave
 * @returns {"secreta" | "publica" | null}
 */
function tipoDeClave(clave) {
  if (clave.startsWith("sb_secret_")) return "secreta";
  if (clave.startsWith("sb_publishable_")) return "publica";
  const partes = clave.split(".");
  if (partes.length !== 3) return null;
  try {
    const rol = JSON.parse(atob((partes[1] ?? "").replace(/-/g, "+").replace(/_/g, "/")))?.role;
    return rol === "service_role" ? "secreta" : rol === "anon" ? "publica" : null;
  } catch {
    return null;
  }
}

/**
 * POR QUÉ ESTA CONFIGURACIÓN NO PUEDE SALIR A PRODUCCIÓN. Vacía = puede.
 * `next.config.mjs` para la construcción si no lo está y es Producción; en
 * GitHub y en las vistas previas, que no tienen estas variables, no.
 * @param {Entorno} env
 * @returns {string[]}
 */
export function fallosDeProduccion(env) {
  /** @type {string[]} */
  const fallos = [];
  // Una pausa que alguien cree encendida («true», «si») y no lo está dejaría
  // entrar escrituras después de la copia.
  if (!["", "0", "1"].includes(env.BVSALA_SOLO_LECTURA?.trim() ?? "")) fallos.push("BVSALA_SOLO_LECTURA solo admite 1, 0 o vacía");
  const { base, url, clavePublica } = conexionDe(env);
  if (base === null) return [...fallos, `${VAR_BASE} solo admite «vieja», «nueva» o vacía`];
  const v = VARIABLES_DE_LA_BASE[base];
  if (!url) fallos.push(`falta ${v.url}`);
  else if (!origenDe(url)?.startsWith("https://")) fallos.push(`${v.url} no es una dirección https`);
  if (!clavePublica) fallos.push(`falta ${v.publica}`);
  // Next la incrusta en el JavaScript del navegador: una secreta ahí es pública.
  else if (tipoDeClave(clavePublica) === "secreta") fallos.push(`${v.publica} lleva una clave SECRETA`);
  const servicio = claveDeServicioDe(base, env);
  if (!servicio) fallos.push(`falta ${v.servicio.join(" o ")}`);
  else if (tipoDeClave(servicio) === "publica") fallos.push(`${v.servicio.find((n) => env[n]?.trim())} lleva una clave PÚBLICA`);
  if (base === "nueva") {
    const { publica, servicio: deServicio } = VARIABLES_DE_LA_BASE.vieja;
    const clavesViejas = [publica, ...deServicio].map((n) => env[n]?.trim()).filter(Boolean);
    for (const n of [v.publica, ...v.servicio]) {
      if (clavesViejas.includes(env[n]?.trim())) fallos.push(`${n} lleva una clave de la base vieja`);
    }
  }
  const vieja = env[VARIABLES_DE_LA_BASE.vieja.url]?.trim();
  if (base === "nueva" && url && vieja && origenDe(url) === origenDe(vieja)) {
    fallos.push(`${v.url} es la dirección de la base vieja`);
  }
  return fallos;
}
