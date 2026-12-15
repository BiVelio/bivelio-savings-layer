import { NextResponse } from "next/server";

/**
 * LAS RESPUESTAS DE LA API A LO QUE NO ES UNA PETICIÓN VÁLIDA (auditoría del
 * 15-12-2026, app-H8 y app-H9). Quien llama a la API es un programa: tiene que
 * recibir JSON, nunca la página HTML de 404 de la app (unos 12 KB) ni un 405
 * vacío, sin `Content-Type` ni `Allow`, que no dice qué método usar.
 */
const SIN_CACHE = { "Cache-Control": "no-store" } as const;

/**
 * EL 404 DE LA API: una ruta de `/api/…` o de `/licenses/…` que no existe
 * (`app/api/[...rest]/route.ts`, `app/licenses/[...rest]/route.ts`).
 *
 * Es EXACTAMENTE la respuesta que ya dan las rutas de UnTwice for Startups a
 * quien no es el emisor (`noExiste` de lib/startups/rutas.ts, y
 * app/api/startups/vale/route.ts): mismo código, mismo cuerpo y mismas
 * cabeceras. Esas rutas responden 404 a propósito, para no delatar que existen;
 * con un 404 distinto aquí (el HTML de antes, u otro JSON), comparar las dos
 * respuestas bastaría para saber que la ruta está. Lo fija
 * app/api/rutas-que-no-existen.test.ts.
 */
export function noExiste(): NextResponse {
  return NextResponse.json({ error: "Not found." }, { status: 404, headers: SIN_CACHE });
}

/** Un método HTTP que una ruta puede aceptar. */
type Metodo = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * UNA RUTA QUE SOLO ACEPTA `metodos` (hoy, las de la API fija que solo aceptan
 * POST). Devuelve dos respuestas, para exportarlas con el nombre de cada
 * método que la ruta NO acepta:
 *
 *  - `noPermitido`: 405 —el mismo código que daba Next.js— con `Allow` y un
 *    cuerpo JSON que dice qué usar. Exportado como GET, Next.js responde igual
 *    a HEAD (sin cuerpo).
 *  - `opciones`: el 204 con `Allow` que Next.js da a OPTIONS cuando la ruta no
 *    lo exporta. Hay que exportarlo: si no, Next.js calcularía `Allow` con
 *    los métodos exportados y anunciaría también GET, PUT, PATCH y DELETE.
 *
 * `Allow` es el mismo en las dos: `OPTIONS` más `metodos`, en orden alfabético
 * (lo que respondía OPTIONS antes de este cambio: `OPTIONS, POST`).
 */
export function soloAcepta(...metodos: [Metodo, ...Metodo[]]): {
  noPermitido: () => Promise<NextResponse>;
  opciones: () => Promise<NextResponse>;
} {
  const allow = ["OPTIONS", ...metodos].sort().join(", ");
  const error = `Method not allowed. Use ${metodos.join(" or ")}.`;
  return {
    noPermitido: async () => NextResponse.json({ error }, { status: 405, headers: { Allow: allow, ...SIN_CACHE } }),
    opciones: async () => new NextResponse(null, { status: 204, headers: { Allow: allow } }),
  };
}
