/**
 * LA CLAVE NO SIGUE UNA REDIRECCIÓN A OTRO SERVIDOR (GW-3, auditoría del 15-12-2026).
 *
 * `fetch` sigue las redirecciones solo y, al cambiar de origen, quita
 * `Authorization` pero NO las cabeceras propias: `x-api-key` (Anthropic),
 * `x-goog-api-key` (Google) y las de `headers` (una pasarela, Azure) llegaban
 * enteras al segundo servidor. Aquí los saltos se dan a mano, como los da
 * `fetch` (mismo método, mismo cuerpo, mismo tope de 20), con una regla más: al
 * salir del servidor configurado solo viajan las cabeceras de
 * `VIAJAN_A_OTRO_SERVIDOR`.
 *
 * No es `redirect: "error"` a propósito, porque hay redirecciones que funcionan
 * hoy y son seguras: la barra final (307 de FastAPI), http→https en el mismo
 * host (308), y la espera de Modal (303 al mismo host mientras el modelo acaba).
 * Las tres se quedan en el mismo servidor y conservan la clave.
 */
const REDIRECCIONES = new Set([301, 302, 303, 307, 308]);
const TOPE_DE_SALTOS = 20;
const VIAJAN_A_OTRO_SERVIDOR = new Set(["accept", "content-type", "anthropic-version"]);

/** El mismo origen, o el mismo host y puerto pasando de http a https (como httpx). */
function mismoServidor(de: URL, a: URL): boolean {
  return (
    a.hostname === de.hostname &&
    a.port === de.port &&
    (a.protocol === de.protocol || (de.protocol === "http:" && a.protocol === "https:"))
  );
}

/** `fetchImpl(url, init)`, sin entregar la clave a un servidor distinto del de `url`. */
export async function pedirAlProveedor(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit & { headers: Record<string, string> },
): Promise<Response> {
  // Sin nada que proteger (un endpoint sin clave, el backend propio en el navegador), el `fetch` de siempre.
  if (Object.keys(init.headers).every((n) => VIAJAN_A_OTRO_SERVIDOR.has(n.toLowerCase()))) return fetchImpl(url, init);
  let destino = url;
  let peticion = init;
  let sinClave: string | null = null;
  for (let saltos = 0; ; saltos++) {
    const respuesta = await fetchImpl(destino, { ...peticion, redirect: "manual" });
    if (respuesta.type === "opaqueredirect") {
      // El navegador (no Node, Deno, Bun ni Workers) no dice a dónde: sin saberlo, la clave no se reenvía.
      throw new Error("provider redirect: the server answered with a redirect, so the API key was not sent on. Set `baseUrl` to the final address.");
    }
    const salto = REDIRECCIONES.has(respuesta.status) ? respuesta.headers.get("location") : null;
    if (salto === null) {
      if (sinClave !== null && (respuesta.status === 401 || respuesta.status === 403)) {
        throw new Error(
          `provider ${respuesta.status}: ${new URL(url).origin} redirected the request to ${sinClave}, and the API key was ` +
            "not sent there: it only goes to the server in `baseUrl`. If you trust that address, set `baseUrl` to it.",
        );
      }
      return respuesta;
    }
    void respuesta.body?.cancel().catch(() => {});
    if (saltos === TOPE_DE_SALTOS) throw new Error(`provider redirect: more than ${TOPE_DE_SALTOS} redirects from ${new URL(url).origin}`);
    const desde = new URL(destino);
    const hasta = new URL(salto, desde);
    if (hasta.protocol !== "http:" && hasta.protocol !== "https:") {
      throw new Error(`provider redirect: ${desde.origin} redirected to a "${hasta.protocol}" address, which is not followed`);
    }
    if (!mismoServidor(desde, hasta)) {
      const publicas = Object.entries(peticion.headers).filter(([n]) => VIAJAN_A_OTRO_SERVIDOR.has(n.toLowerCase()));
      if (publicas.length < Object.keys(peticion.headers).length) sinClave = hasta.origin;
      peticion = { ...peticion, headers: Object.fromEntries(publicas) };
    }
    // Lo que hace `fetch`: un 303, y un 301 o 302 a un POST, se siguen con GET y sin cuerpo.
    const metodo = peticion.method ?? "GET";
    if ((respuesta.status === 303 && metodo !== "GET") || (respuesta.status < 303 && metodo === "POST")) {
      const headers = Object.fromEntries(Object.entries(peticion.headers).filter(([n]) => n.toLowerCase() !== "content-type"));
      peticion = { ...peticion, method: "GET", body: undefined, headers };
    }
    destino = hasta.href;
  }
}
