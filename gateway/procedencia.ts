import type { IncomingHttpHeaders } from "node:http";
import { BlockList, isIP } from "node:net";

/**
 * ¿VIENE ESTA PETICIÓN DE UNA WEB AJENA? (GW-2, auditoría del 15-12-2026)
 *
 * El gateway escucha solo en 127.0.0.1, pero el navegador de esta máquina llega
 * ahí, y cualquier página puede pedirle que lo haga: con un POST «simple» a
 * `http://127.0.0.1:8402` (no hace falta permiso CORS para mandarlo) o haciendo
 * que su propio nombre resuelva a 127.0.0.1 (DNS rebinding), que además le deja
 * LEER la respuesta. Con OpenAI o Anthropic llega sin clave y no sirve de nada;
 * con un upstream que no pide clave (Ollama, vLLM) gasta y lee.
 *
 * Lo que se mira es lo que esa página no puede falsificar: `Origin`,
 * `Sec-Fetch-Site` y `Host` los pone el navegador. Quien usa el gateway hoy no
 * nota nada:
 *   · los SDK, los terminales y los servidores no mandan ni `Origin` ni
 *     `Sec-Fetch-Site`, y llaman a 127.0.0.1 o localhost;
 *   · un editor o una app de escritorio (VS Code, Electron, Tauri, una
 *     extensión) manda un `Origin` que no es de una web: `vscode-webview://`,
 *     `app://`, `file://`, `tauri://`, `chrome-extension://`…;
 *   · una web local en otro puerto, o de la red de casa, tiene un nombre que una
 *     web pública no puede tener;
 *   · un contenedor llama a `host.docker.internal`, a una IP o a un nombre sin
 *     puntos: tampoco los puede resolver un DNS ajeno;
 *   · un túnel o un proxy inverso con nombre público (ngrok, Caddy: es como se
 *     usa Cursor), o una web donde el usuario puso su clave, traen la CLAVE del
 *     proveedor. Una página ajena no la tiene, y para mandar una inventada el
 *     navegador pregunta antes (OPTIONS) al proveedor, que decide con su propio
 *     CORS. La excepción es el rebinding, donde el navegador cree estar en casa
 *     y no pregunta: ahí la clave no vale como prueba;
 *   · un cliente que no es un navegador, o un editor, una app o una página de
 *     esta máquina, que llega por un nombre público sin clave en las cabeceras
 *     (Ollama por Tailscale, Gemini con `?key=`): un navegador manda siempre
 *     `Origin` en lo que no es un GET, y el suyo no es el de una web ajena.
 *
 * LO QUE NO CIERRA, y los textos públicos lo dicen: una página que manda una
 * clave inventada pasa si el CORS del proveedor acepta a cualquiera, que es como
 * venía vLLM hasta la 0.32 (CVE-2026-115917); con rebinding, un GET con ella, y
 * un POST si la página es https, el usuario le abrió su red local y al gateway se
 * llega por el reenvío de otro puerto; y
 * un navegador tan viejo que no manda `Origin` en un formulario (Internet
 * Explorer 11, Firefox anterior a la 70; y Safari anterior a la 16.4, que no manda
 * `Sec-Fetch-*`, con un sendBeacon desde un fichero del disco), igual que hasta la 1.2.10.
 *
 * Para lo que quede, VARIABLE_CUALQUIER_ORIGEN.
 */
export const VARIABLE_CUALQUIER_ORIGEN = "BVSALA_GATEWAY_ALLOW_ANY_ORIGIN";

const CABECERAS_CON_CLAVE = ["authorization", "x-api-key", "x-goog-api-key", "api-key"];

const RED_PRIVADA = new BlockList();
RED_PRIVADA.addSubnet("127.0.0.0", 8);
RED_PRIVADA.addSubnet("10.0.0.0", 8);
RED_PRIVADA.addSubnet("172.16.0.0", 12);
RED_PRIVADA.addSubnet("192.168.0.0", 16);
RED_PRIVADA.addSubnet("169.254.0.0", 16);
RED_PRIVADA.addSubnet("100.64.0.0", 10); // CGNAT: Tailscale
RED_PRIVADA.addAddress("0.0.0.0");
RED_PRIVADA.addAddress("::1", "ipv6");
RED_PRIVADA.addSubnet("fc00::", 7, "ipv6");
RED_PRIVADA.addSubnet("fe80::", 10, "ipv6");

function leerUrl(texto: string): URL | null {
  try {
    return new URL(texto);
  } catch {
    return null;
  }
}

/** Un nombre que el DNS público no resuelve: sin puntos, o bajo un dominio que solo existe en redes propias. */
function nombrePrivado(nombre: string): boolean {
  const n = nombre.replace(/\.$/, "");
  return !n.includes(".") || /\.(localhost|localdomain|local|test|internal|private|intranet|corp|home|lan|home\.arpa)$/.test(n);
}

/** ¿Es `Host` un dominio público? Una IP no lo es: el rebinding necesita un nombre. */
function hostPublico(url: URL | null): boolean {
  if (url === null) return true;
  return isIP(url.hostname.replace(/^\[|\]$/g, "")) === 0 && !nombrePrivado(url.hostname);
}

/** ¿Es `Origin` el de una página web que no está en esta máquina ni en su red? */
function paginaAjena(origen: string): boolean {
  if (origen === "null") return true;
  const url = leerUrl(origen);
  if (url === null) return true;
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const nombre = url.hostname.replace(/^\[|\]$/g, "");
  const familia = isIP(nombre);
  return familia === 0 ? !nombrePrivado(nombre) : !RED_PRIVADA.check(nombre, familia === 4 ? "ipv4" : "ipv6");
}

/** ¿Trae la clave del proveedor, o (OPTIONS) pregunta si puede traerla? */
function traeClave(metodo: string | undefined, cabeceras: IncomingHttpHeaders): boolean {
  const pedidas = (cabeceras["access-control-request-headers"] ?? "").toLowerCase().split(",").map((c) => c.trim());
  return CABECERAS_CON_CLAVE.some((c) => (metodo === "OPTIONS" ? pedidas.includes(c) : Boolean(cabeceras[c])));
}

/** De dónde viene una petición que no se debe reenviar, para decirlo; null si se puede. */
export function procedenciaAjena(metodo: string | undefined, cabeceras: IncomingHttpHeaders, puerto?: number): string | null {
  // HEAD ni gasta ni devuelve contenido, y Claude Code lo usa sin clave para ver si hay alguien.
  if (metodo === "HEAD") return null;
  const origen = cabeceras.origin || undefined;
  const sitio = cabeceras["sec-fetch-site"] as string | undefined;
  const host = cabeceras.host ? leerUrl(`http://${cabeceras.host}`) : undefined;
  const hostAjeno = host !== undefined && hostPublico(host);

  let quien: string | null = null;
  // Un fichero abierto del disco en Safari manda `Origin: file://` (no `null`) en un sendBeacon: `no-cors`
  // es eso, un envío a ciegas de una página (su formulario manda `null`, que ya se rechaza). Una app de
  // escritorio pide con `cors`.
  const ficheroACiegas = origen?.toLowerCase() === "file://" && cabeceras["sec-fetch-mode"] === "no-cors";
  if (origen !== undefined && (paginaAjena(origen) || ficheroACiegas)) {
    quien =
      origen === "null"
        ? 'a web page without an address ("Origin: null")'
        : ficheroACiegas
          ? 'a web page opened from disk ("Origin: file://")'
          : `the web page ${leerUrl(origen)?.origin ?? "in an unreadable Origin"}`;
  } else if (
    origen === undefined && sitio === "cross-site" && cabeceras["sec-fetch-dest"] !== "document" && cabeceras["sec-fetch-mode"] !== "cors"
  ) {
    // (`document` sin Origin es el usuario siguiendo un enlace a su gateway: un GET que la otra página no puede leer.
    // `cors` sin Origin es una ventana de Electron con `file://`: una web que pide con `cors` siempre manda su Origin.)
    quien = 'another web site ("Sec-Fetch-Site: cross-site")';
  } else if (hostAjeno && origen === undefined && (metodo === "GET" || sitio?.startsWith("same-"))) {
    // (Con un Origin que llega hasta aquí no es una web ajena: un editor, una app o una página de esta máquina. Y `none` sin
    // Origin es el proceso principal de Electron: una página manda `same-origin`, `same-site` o `cross-site`.)
    quien = host === null ? "a client with an unreadable Host" : `a client that calls this gateway ${host.hostname}`;
  }
  if (quien === null) return null;
  // No basta con mirar si el Origin y el Host son el mismo nombre: con dos subdominios, la página está en
  // uno y el otro pasa a apuntar aquí con el permiso previo ya contestado por el atacante. Una página https
  // solo puede llamar por http a un nombre público si el usuario le dio en Chrome permiso para su red local, y
  // entonces el Host trae el puerto de este gateway; el de un túnel, no. Lo que queda fuera es llegar por un
  // reenvío de otro puerto (ssh -L, un contenedor).
  const rebinding =
    hostAjeno && origen !== undefined && paginaAjena(origen) &&
    (origen === "null" || /^http:/i.test(origen) || (puerto !== undefined && host?.port === String(puerto)));
  return !rebinding && traeClave(metodo, cabeceras) ? null : quien;
}
