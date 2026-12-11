import type { MetadataRoute } from "next";

import { locales } from "@/i18n/config";
import { absolute, languageAlternates } from "@/i18n/site";
import { gemelaEnElSitioPublico } from "@/lib/hosts/reglas";
import { EDICION_PAPER } from "@/lib/paper/edicion";

import { GUIAS, entradasDelSitemap as guias } from "./[locale]/guides/registry";

/**
 * `/sitemap.xml`. Solo entra lo que de verdad queremos indexar: la landing en
 * cada uno de los 12 idiomas. El dashboard y las pantallas de auth quedan fuera
 * a propósito — están tras sesión y llevan `noindex`.
 *
 * Cada entrada declara sus `alternates.languages`, que es como Next emite el
 * `hreflang`: sin eso, doce traducciones de la misma página compiten entre sí
 * como si fueran duplicados y Google decide por su cuenta cuál enseña a quién.
 *
 * `<lastmod>`: SOLO donde hay una fecha de contenido exacta. El paper lleva la
 * de su edición (lib/paper/edicion.ts), cada guía la suya (su registro) y el
 * índice de guías la de la guía más reciente. La portada, how-it-works,
 * pricing, privacy y benchmarks NO llevan `<lastmod>` (auditoría SEO,
 * 2026-11-30): antes llevaban la fecha del BUILD, que cambia con cada
 * despliegue aunque la página no cambie, y Google solo se fía de
 * `<lastmod>` si es «consistente y verificablemente exacto»; si aprende que el
 * sitio infla las fechas, puede dejar de creer también las exactas. Sin
 * `<lastmod>`, el buscador decide cuándo volver por su cuenta.
 *
 * FUERA DEL SITEMAP (la página sigue publicada): la guía de migración 0.4 → 0.5
 * (/en/migrate-to-0.5). Es de una versión antigua; quien la necesita llega por
 * el enlace del README o de las notas de versión, no por un buscador.
 *
 * FASE 4 (plan v2 de la migración, §3.4): una página que se ha mudado a
 * untwice.com responde aquí un 308, y listar una URL que redirige le dice al
 * buscador dos cosas contrarias. Por eso el sitemap se filtra con la MISMA
 * tabla que usa el middleware (`gemelaEnElSitioPublico`, lib/hosts/reglas.ts):
 * se muda una página y sale de aquí sola, y vuelve si se deshace (si se añade
 * a `ESPERAN_A_SU_GEMELA`).
 *
 * DESDE EL 11-12-2026 ESTÁ VACÍO, y es lo correcto. Ese día UnTwice #17
 * publicó en untwice.com las guías, el paper y la guía de migración con
 * canónicas propias, y su sitemap pasó a listar 66 URL, las guías y el paper
 * entre ellas (GET); con eso no queda nada esperando a su gemela
 * (`ESPERAN_A_SU_GEMELA`, vacía) y todo lo de arriba se ha mudado (decisión
 * del CEO: «no dejes nada, lo quiero todo migrado y totalmente controlado»).
 * Lo que savings sigue sirviendo (la API, los ficheros, las imágenes) no es
 * una página que indexar, y las de cuenta llevan `noindex` y redirigen a
 * app.untwice.com. La dirección se sigue sirviendo, vacía (plan §2 G), para
 * quien la tenga dada de alta en Search Console; el sitemap que vale es el de
 * untwice.com, el único que anuncia app/robots.ts.
 */
/**
 * La fecha de la guía más reciente (publicada o revisada): el `<lastmod>` del
 * índice /<idioma>/guides, que cambia cuando entra o se revisa una guía.
 */
const GUIA_MAS_RECIENTE = GUIAS.map((g) => g.updated ?? g.date)
  .sort()
  .at(-1);

/**
 * Una página traducida a los 12 idiomas (`ruta` sin idioma: "" o "/pricing"):
 * una entrada por idioma, con los 12 `hreflang` y sin `<lastmod>` (no hay una
 * fecha de contenido exacta; ver arriba).
 */
function enLosDoceIdiomas(ruta: string, changeFrequency: "weekly" | "monthly", priority: number): MetadataRoute.Sitemap {
  const languages = languageAlternates(ruta);
  return locales.map((locale) => ({
    url: absolute(`/${locale}${ruta}`),
    changeFrequency,
    priority,
    alternates: { languages },
  }));
}

/** ¿Se sirve esta URL en savings, o se ha mudado a untwice.com (fase 4)? */
function seSirveAqui(url: string): boolean {
  return gemelaEnElSitioPublico(new URL(url).pathname, "") === null;
}

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...enLosDoceIdiomas("", "weekly", 1),
    // La página explicativa pública («¿Dónde se instala el ahorro?») también
    // se indexa: es la respuesta de marca a la búsqueda de quien no es técnico.
    ...enLosDoceIdiomas("/how-it-works", "monthly", 0.8),
    // Las dos páginas que cita la LICENSE (§6 y §5): públicas e indexables,
    // porque un cliente tiene que poder encontrarlas sin sesión.
    ...enLosDoceIdiomas("/pricing", "monthly", 0.7),
    ...enLosDoceIdiomas("/privacy", "monthly", 0.5),
    // El banco público A/B: indexable, es la invitación a medirnos.
    ...enLosDoceIdiomas("/benchmarks", "weekly", 0.7),
    // El paper técnico: mismo contenido en los 12 idiomas (el documento es en
    // inglés, con apéndice en español), así que se indexa una sola vez, la de
    // /en. Sus alternativas son las MISMAS que declara la página
    // (`generateMetadata` de /paper): `en` y `x-default`, las dos a /en/paper.
    // Anunciar aquí doce `hreflang` contradecía su `canonical`, que manda
    // todas las variantes a la edición inglesa.
    {
      url: absolute("/en/paper"),
      lastModified: EDICION_PAPER.fecha,
      changeFrequency: "yearly" as const,
      priority: 0.6,
      alternates: { languages: { en: absolute("/en/paper"), "x-default": absolute("/en/paper") } },
    },
    // Las guías (/<idioma>/guides): el índice y cada guía en cada idioma en que
    // están traducidas (registry.ts, su única fuente), una URL por edición y
    // con los mismos `hreflang` que declara la página. Una copia inglesa bajo
    // un prefijo sin traducción no entra: su `canonical` es /en. Cada guía
    // trae su fecha; el índice, que no la trae, lleva la de la guía más reciente.
    ...guias().map((e) => {
      const lastModified = e.lastModified ?? GUIA_MAS_RECIENTE;
      return lastModified ? { ...e, lastModified } : e;
    }),
  ].filter((e) => seSirveAqui(e.url));
}
