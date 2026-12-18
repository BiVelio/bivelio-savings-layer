import { HOST_APP, HOST_COPIA_VERCEL, HOST_SAVINGS } from "@/lib/hosts/reglas";

/**
 * QUÉ SIRVE mcp.untwice.com (fase 5A: el conector MCP público).
 *
 * Esta app responde en varios hosts y es la misma en todos (lib/hosts/reglas.ts).
 * mcp.untwice.com sirve SOLO el conector:
 *
 *  - `/mcp`: el endpoint MCP (Streamable HTTP). El middleware lo reescribe a
 *    `/api/mcp` (app/api/mcp/route.ts), sin redirigir: la URL que se da a los
 *    clientes es https://mcp.untwice.com/mcp.
 *  - `/`: una persona que abre el host en el navegador va a untwice.com (307).
 *  - todo lo demás, también la API de licencias, las páginas de cuenta y los
 *    ficheros: el 404 de la API. Ese host no tiene cookies ni cuentas, y así no
 *    hay una segunda dirección para nada de lo que viven en savings.bivelio.com
 *    y app.untwice.com.
 *
 * Y al revés: el endpoint NO responde en los hosts de las cuentas y las
 * licencias (`conectorAdmitidoEn`), para que el conector tenga una sola
 * dirección pública. En desarrollo (localhost) y en los previews de Vercel sí,
 * en `/api/mcp`, para poder probarlo.
 *
 * Funciones puras y sin `next/*`: el middleware corre en Edge y
 * lib/mcp/host.test.ts las prueba sin servidor.
 */

export const HOST_DEL_CONECTOR = "mcp.untwice.com";
/** La ruta pública del endpoint en mcp.untwice.com. */
export const RUTA_DEL_CONECTOR = "/mcp";
/** Donde vive de verdad (app/api/mcp/route.ts). */
export const RUTA_INTERNA_DEL_CONECTOR = "/api/mcp";
/** Adonde va quien abre https://mcp.untwice.com/ en el navegador. */
export const PORTADA_DEL_CONECTOR = "https://untwice.com/";

/** El nombre del host, sin puerto y en minúsculas (como lo compara Next en `has`). */
export function nombreDeHost(host: string | null | undefined): string {
  return (host ?? "").split(":", 1)[0]!.trim().toLowerCase();
}

export function esElHostDelConector(host: string | null | undefined): boolean {
  return nombreDeHost(host) === HOST_DEL_CONECTOR;
}

export type DecisionDelConector = { tipo: "conector" } | { tipo: "portada"; destino: string } | { tipo: "no-existe" };

/** Qué hacer con una ruta pedida a mcp.untwice.com. */
export function decidirEnElHostDelConector(pathname: string): DecisionDelConector {
  if (pathname === RUTA_DEL_CONECTOR) return { tipo: "conector" };
  if (pathname === "/") return { tipo: "portada", destino: PORTADA_DEL_CONECTOR };
  return { tipo: "no-existe" };
}

/** Los hosts donde el endpoint NO responde: los de las cuentas y las licencias. */
export const HOSTS_SIN_CONECTOR: readonly string[] = [HOST_APP, HOST_SAVINGS, HOST_COPIA_VERCEL];

/** ¿Puede responder el endpoint a una petición con esta cabecera `Host`? */
export function conectorAdmitidoEn(host: string | null | undefined): boolean {
  const nombre = nombreDeHost(host);
  return nombre !== "" && !HOSTS_SIN_CONECTOR.includes(nombre);
}
