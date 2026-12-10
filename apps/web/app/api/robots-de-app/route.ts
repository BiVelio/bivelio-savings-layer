import { HOST_APP, ROBOTS_DE_APP, hostDe } from "@/lib/hosts/reglas";

/**
 * El `robots.txt` de app.untwice.com. `next.config.mjs` reescribe `/robots.txt`
 * a esta ruta SOLO cuando la petición llega con ese host; en
 * savings.bivelio.com `/robots.txt` sigue siendo `app/robots.ts`, sin tocar.
 * En cualquier otro host esta dirección no existe (404, como antes de crearla).
 */
export function GET(request: Request) {
  if (hostDe(request.headers.get("host")) !== HOST_APP) return new Response(null, { status: 404 });
  return new Response(ROBOTS_DE_APP, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
