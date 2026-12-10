import { locales } from "@/i18n/config";
import { clasificar } from "@/lib/hosts/reglas";

/**
 * EL `next` DEL ALTA, EN EL IDIOMA DE LA PÁGINA (auditoría del 10-12, ADS-M3).
 *
 * Quien pulsa «Pro» en /en/pricing llega a
 * `/en/signup?next=%2Fen%2Fdashboard%3Fplan%3Dpro`. Si cambia a español con el
 * selector de idioma (que conserva la query) y se registra en /es/signup, el
 * `next` seguía en inglés, y con él el correo de confirmación (que toma el
 * idioma del redirect: `idiomaDe`, lib/correo/auth-hook.ts), /signup/success
 * (el callback lo toma del `next`) y el panel.
 *
 * Por eso AuthForm, antes de pedir un correo, pone el `next` en el idioma de
 * la página:
 *  - con prefijo de idioma (`/en/…`), se cambia por el de la página;
 *  - sin prefijo, si va a una página que lo lleva (el panel, el alta, una
 *    página pública: `clasificar`), se le pone;
 *  - cualquier otra cosa (`/auth/…`, un fichero, un idioma escrito con `%`)
 *    queda tal cual.
 * Solo cambia el prefijo: la ruta, la query y el fragmento no se tocan. El
 * `next` llega ya saneado (safeNextPath).
 */
export function nextEnElIdioma(next: string, idioma: string): string {
  const idiomas = locales as readonly string[];
  if (!idiomas.includes(idioma) || !next.startsWith("/")) return next;
  const corte = next.search(/[?#]/);
  const ruta = corte === -1 ? next : next.slice(0, corte);
  const cola = corte === -1 ? "" : next.slice(corte);
  const primero = ruta.split("/")[1] ?? "";
  if (idiomas.includes(primero)) return `/${idioma}${ruta.slice(1 + primero.length)}${cola}`;
  const { idioma: escrito, clase } = clasificar(ruta);
  if (escrito !== null || clase === "otra") return next;
  return `/${idioma}${ruta === "/" ? "" : ruta}${cola}`;
}
