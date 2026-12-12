/**
 * LA LÍNEA DE PROPIEDAD DEL PIE, CON LAS MISMAS PALABRAS QUE EL ACCESO
 * (auditoría final, 12-12-2026).
 *
 * El pie de la familia (Footer.tsx; en app.untwice.com, el de la 404) decía la
 * línea de `landing.footer.ownership` y las pantallas de acceso la de
 * `auth.footerOwner`. En cuatro idiomas no eran la misma frase («im Eigentum
 * der» / «von», «propriété de» / «appartenant à», «O UnTwice é…» / «UnTwice
 * é…», y en turco otro orden): quien pasaba del acceso a la 404 leía dos
 * versiones de lo mismo.
 *
 * Ahora el pie dice la frase del acceso y, detrás, la sede de BiVelio Inc
 * («Delaware (Estados Unidos).»), que el pie lleva y el acceso no. La sede se
 * toma de `landing.footer.ownership` (lo que sigue a «EIN 35-2973094.»), que
 * NO cambia: es también la línea legal de los correos (lib/correo/
 * textos-untwice.ts → PROPIEDAD, y su prueba), y los correos no se tocan sin
 * el OK del CEO. messages/un-solo-nombre.test.ts garantiza que esa línea
 * lleva «EIN 35-2973094.» y «Delaware» en los doce idiomas.
 */

/** El EIN de BiVelio Inc, como lo escriben las dos líneas. */
const EIN = "EIN 35-2973094.";

/**
 * La línea del pie: la del acceso (`dueno`) y, si la del pie de siempre
 * (`propiedad`) dice la sede tras el EIN, esa sede. Sin sede reconocible,
 * la del acceso sola.
 */
export function lineaDePropiedadDelPie(dueno: string, propiedad: string): string {
  const donde = propiedad.indexOf(EIN);
  const sede = donde < 0 ? "" : propiedad.slice(donde + EIN.length).trim();
  return sede ? `${dueno.trim()} ${sede}` : dueno.trim();
}
