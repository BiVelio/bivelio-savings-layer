import { locales } from "@/i18n/config";

/**
 * AL CAMBIAR DE IDIOMA, EL DESTINO CAMBIA CON ÉL (auditoría final, 12-12-2026).
 *
 * El selector de idiomas del acceso (IdiomasDeAcceso) lleva a la misma
 * pantalla en el otro idioma y conserva la consulta: el plan elegido, la
 * invitación, el clic del anuncio, el tema. Pero el `next` que la trae lleva
 * su propio idioma delante: en `/nl/signup?next=/nl/dashboard?plan=pro`,
 * pasar a English daba `/en/signup?next=%2Fnl%2Fdashboard…`, y tras crear la
 * cuenta se acababa en el panel en neerlandés.
 *
 * Aquí se cambia SOLO ese prefijo, y solo si el `next` es una ruta propia que
 * empieza por un idioma de la web (`/<l>` o `/<l>/…`): lo que va detrás (la
 * ruta, su consulta —`plan`, `period`…— y su ancla) queda igual, como el
 * resto de la consulta. Un `next` sin idioma, con otro primer segmento, o que
 * no sea una ruta propia (`//otro.sitio`, `https://…`) no se toca: lo
 * comprueba después, como siempre, `safeNextPath` (app/auth/safe-next.ts).
 *
 * Sin nada que cambiar, la consulta vuelve tal cual, carácter a carácter.
 */
export function consultaEnOtroIdioma(consulta: string, idioma: string, idiomas: readonly string[] = locales): string {
  if (!consulta || consulta === "?") return consulta;
  const params = new URLSearchParams(consulta);
  const next = params.get("next");
  if (!next) return consulta;
  const prefijo = /^\/([^/?#]+)(?=$|[/?#])/.exec(next);
  if (!prefijo || !idiomas.includes(prefijo[1]!) || prefijo[1] === idioma) return consulta;
  params.set("next", `/${idioma}${next.slice(prefijo[0].length)}`);
  return `?${params.toString()}`;
}
