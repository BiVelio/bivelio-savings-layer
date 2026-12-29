import { conexionDe } from "./base.mjs";

// La base de este despliegue (dirección y clave pública), elegida entera por
// `BVSALA_BASE`: ver base.mjs. Sin la variable, la de siempre, que es el proyecto
// COMPARTIDO de BiVelio: ahí viven también las cuentas de Privacy, y por eso un
// cliente entra con la misma cuenta en los dos productos. Sin dirección NO hay
// ninguna de reserva: el acceso queda desactivado. La clave pública es segura en
// el navegador (el acceso lo gobierna RLS).
//
// Cada nombre va escrito literal: Next solo incrusta en el JavaScript del
// navegador `process.env.NOMBRE` tal cual, no `process.env[nombre]`.
const conexion = conexionDe({
  BVSALA_BASE: process.env.BVSALA_BASE,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_UNTWICE_SUPABASE_URL: process.env.NEXT_PUBLIC_UNTWICE_SUPABASE_URL,
  NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_UNTWICE_SUPABASE_PUBLISHABLE_KEY,
});

/** «vieja», «nueva», o `null` si `BVSALA_BASE` no se entiende. */
export const BASE = conexion.base;
export const SUPABASE_URL = conexion.url;
export const SUPABASE_ANON_KEY = conexion.clavePublica;

/** True when auth is configured; lets the marketing site run without Supabase env. */
export const authConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

/**
 * EL NOMBRE DE LA COOKIE DE SESIÓN — un interruptor, APAGADO por defecto.
 *
 * POR QUÉ EXISTE. Sin nombre propio, `@supabase/ssr` llama a la cookie
 * `sb-<ref del proyecto>-auth-token`. Privacy usa el mismo proyecto, así que su
 * cookie se llama IGUAL, y Privacy la escribe en el dominio padre `.bivelio.com`
 * (su `NEXT_PUBLIC_COOKIE_DOMAIN`). El navegador se la manda también a
 * savings.bivelio.com, y esta app la lee como si fuera suya: ese es hoy el
 * «inicio de sesión único» entre los dos productos, y también la razón de que
 * puedan convivir dos cookies con el mismo nombre (la de Savings, solo del host,
 * y la de Privacy, del dominio padre).
 *
 * Con `NEXT_PUBLIC_BVSALA_COOKIE_SESION` puesta (p. ej. `bvsala-auth-token`),
 * los cuatro clientes de esta app (navegador, rutas, solo lectura y el
 * middleware) leen y escriben SOLO esa cookie: la de Privacy deja de contar.
 * Efecto aceptado al encenderlo: todo el mundo tiene que volver a entrar una
 * vez. Vacía (hoy) = el nombre de la librería, exactamente como antes.
 *
 * Es `NEXT_PUBLIC_` porque el cliente de navegador también escribe la cookie y
 * tiene que usar el mismo nombre; no es un secreto. Next la incrusta al
 * compilar: cambiarla pide redesplegar.
 */
export const VAR_COOKIE_DE_SESION = "NEXT_PUBLIC_BVSALA_COOKIE_SESION";

/** Letras, cifras, `-` y `_`: sin punto (los trozos son `<nombre>.0`, `.1`…) ni nada que rompa una cabecera. */
const NOMBRE_DE_COOKIE_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * El nombre configurado, o `undefined` (= el de la librería). Un valor que no
 * sea un nombre de cookie válido se IGNORA con un aviso: una errata en la
 * variable no puede dejar a nadie sin sesión de forma rara; como mucho deja el
 * comportamiento de siempre.
 */
export function nombreDeCookieDeSesion(valor: string | undefined): string | undefined {
  const v = valor?.trim();
  if (!v) return undefined;
  if (NOMBRE_DE_COOKIE_VALIDO.test(v)) return v;
  console.warn(`[supabase] ${VAR_COOKIE_DE_SESION} no es un nombre de cookie válido: se usa el de siempre`);
  return undefined;
}

// Literal, para que Next lo incruste también en el JS del navegador.
export const COOKIE_DE_SESION = nombreDeCookieDeSesion(process.env.NEXT_PUBLIC_BVSALA_COOKIE_SESION);

/**
 * Lo que se añade a las opciones de cada cliente de `@supabase/ssr`. Sin nombre
 * propio y sin `segura` es un objeto VACÍO: las opciones de la librería.
 *
 * `segura` (APP-07, auditoría del 15-12-2026): la cookie lleva `Secure`, que la
 * librería no pone, y el navegador no la manda nunca por HTTP. La piden los
 * clientes que la ESCRIBEN, y solo si la página va por HTTPS: en
 * http://localhost Safari descarta una cookie `Secure` y no se podría entrar.
 * Nada más cambia (nombre, dominio, ruta, duración y SameSite son los de
 * siempre), así que la sesión que ya hay vale y se queda con `Secure` la
 * siguiente vez que se escribe.
 */
export function opcionesDeCookie(
  nombre: string | undefined = COOKIE_DE_SESION,
  segura = false,
): { cookieOptions?: { name?: string; secure?: true } } {
  if (!nombre && !segura) return {};
  return { cookieOptions: { ...(nombre ? { name: nombre } : {}), ...(segura ? { secure: true as const } : {}) } };
}
