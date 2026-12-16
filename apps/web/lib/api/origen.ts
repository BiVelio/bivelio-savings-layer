import { NextResponse } from "next/server";

/**
 * ¿DESDE QUÉ WEB LLEGA ESTA PETICIÓN? (APP-03, auditoría del 15-12-2026.)
 *
 * La cookie de sesión es SameSite=Lax, que no basta: cualquier otro subdominio
 * de untwice.com o de bivelio.com cuenta como «mismo sitio», y un formulario
 * suyo mandaría la cookie. Hasta ese día solo lo miraban las rutas de la
 * consola de startups; ahora, toda ruta que cambia algo con la sesión.
 *
 * Lo dice el navegador, y la página que llama no lo puede cambiar:
 *
 *  · `Sec-Fetch-Site`, si viene: `same-origin` es esta web; `none` es que no la
 *    pidió ninguna página; cualquier otro valor, otra web.
 *  · si no viene (navegadores viejos), `Origin`, que tiene que ser el de la
 *    propia petición: app.untwice.com, savings.bivelio.com, un preview de
 *    Vercel o localhost valen cada uno para sí mismo, sin lista que mantener.
 *  · si no viene ninguna de las dos, `desconocida`.
 */
export type Procedencia = "propia" | "ajena" | "desconocida";

export function procedenciaDe(req: Request): Procedencia {
  const sitio = req.headers.get("sec-fetch-site");
  if (sitio !== null) return sitio === "same-origin" ? "propia" : sitio === "none" ? "desconocida" : "ajena";
  const origen = req.headers.get("origin");
  if (origen === null) return "desconocida";
  return origenesPropios(req).includes(origen) ? "propia" : "ajena";
}

/**
 * El origen de la URL y el de la cabecera `Host`, con el mismo protocolo. Son
 * el mismo salvo donde Next.js no pone en la URL el host que se pidió: `next
 * start` escribe siempre `localhost` (visto con la 15.5.29).
 */
function origenesPropios(req: Request): string[] {
  const { origin, protocol } = new URL(req.url);
  const host = req.headers.get("host");
  return host ? [origin, `${protocol}//${host}`] : [origin];
}

/**
 * LA COMPROBACIÓN DE TODA RUTA CON SESIÓN QUE CAMBIA ALGO, en su primera línea:
 *
 *     const ajena = rechazoSiEsDeOtraWeb(req);
 *     if (ajena) return ajena;
 *
 * Devuelve el 403 si la petición viene de otra web, o `null`. Lo `desconocido`
 * PASA, a propósito: un navegador actual manda `Origin` en un POST, PATCH o
 * DELETE (`null` si la página no tiene dirección, y eso se rechaza), así que sin
 * ninguna de las dos cabeceras no hay una web detrás (es curl, o alguien a quien
 * un proxy se las quita), y rechazarlo solo dejaría fuera a quien no es un
 * ataque. Lo que queda fuera son los navegadores muy antiguos (Firefox anterior a
 * la 70 no mandaba `Origin` en los formularios). La consola de startups sí lo rechaza
 * (`peticionDeLaConsola`, lib/startups/rutas.ts).
 *
 * NO va en lo que no se autentica con la cookie: el webhook de Stripe, la API
 * que usa la clave `bvk_` (licencias y medición desde el SDK y la CLI), los
 * crons, los enlaces de los correos. SÍ va en `/api/license/measure` y
 * `/api/license/trial`, que usan la cookie desde el panel.
 * app/api/origen-en-las-rutas.test.ts falla si una ruta nueva no la lleva.
 */
export function rechazoSiEsDeOtraWeb(req: Request): NextResponse | null {
  if (procedenciaDe(req) !== "ajena") return null;
  // Si algún día frenara a alguien de verdad, que se vea en el registro.
  console.warn("[origen] petición de otra web rechazada", { ruta: new URL(req.url).pathname, sitio: req.headers.get("sec-fetch-site") });
  return NextResponse.json(
    { error: "This request came from another website.", code: "otra_web" },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}
