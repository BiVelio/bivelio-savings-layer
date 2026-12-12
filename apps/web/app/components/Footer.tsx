import { getLocale, getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";

import { corporateUrl, LEGAL_DOCS } from "@/lib/corporate";

import { AjustesCookies } from "./AjustesCookies";
import { NvidiaFooterCard } from "./NvidiaInception";
import { elegirVariante } from "./franja-lanzamiento";
import { InsigniaDeCampana } from "./InsigniaDeCampana";
import { lineaDePropiedadDelPie } from "./linea-de-propiedad";

import { ArrowRightIcon, GitHubIcon, LinkedInIcon } from "./icons";
import { urlDeUntwice } from "./piel";
import { SavingsLogo } from "./SavingsLogo";
import { URL_DEL_CODIGO } from "./sitio";
import { NOMBRE_DEL_LOGO, UnTwiceLogo } from "./UnTwiceLogo";
import { BivelioFirma, UnTwiceWordmark } from "./UnTwiceWordmark";

/** «Código», la etiqueta del enlace al repositorio: la misma clave que usa la
 *  cabecera (`nav.code`), para que el destino se llame igual arriba y abajo. */
async function etiquetaDelCodigo(): Promise<string> {
  const t = await getTranslations("nav");
  return t("code");
}

// Cuentas propiedad de BiVelio, las mismas que publica el SocialDock de
// bivelio.com. No hay cuenta de X (x.com/bivelio es un 404), así que X no está
// en vez de apuntar a otro sitio.
// El nombre accesible de cada icono sale del catálogo (`landing.footer.*`), no
// de un literal en inglés: es lo único que un lector de pantalla dice de ellos.
const SOCIALS = [
  { href: "https://www.linkedin.com/company/bivelio/", clave: "footer.socialLinkedIn", Icon: LinkedInIcon },
  { href: "https://github.com/BiVelio", clave: "footer.socialGitHub", Icon: GitHubIcon },
] as const;

/** Dock de cristal con las redes de la compañía — la píldora del footer corporativo. */
async function SocialDock({ sinGitHub = false }: { sinGitHub?: boolean }) {
  const t = await getTranslations("landing");
  const redes = sinGitHub ? SOCIALS.filter((s) => !s.href.startsWith("https://github.com/")) : SOCIALS;
  return (
    <div className="ftr-social">
      {redes.map(({ href, clave, Icon }) => (
        <a key={href} href={href} target="_blank" rel="noopener noreferrer me" aria-label={t(clave)}>
          <Icon />
        </a>
      ))}
    </div>
  );
}

// THE UMBRELLA FOOTER OF THE UNTWICE FAMILY (09-12-2026), the same one
// untwice.com shows: the «UnTwice.» lockup, the ownership line with BiVelio
// Inc's EIN and the giant glass «UnTwice.» signed «by BiVelio.». What is only
// Savings' stays: the CTA band, the campaign badge and the cookie settings
// button. Every link keeps pointing to this site's own routes; untwice.com,
// where the story lives, opens the product column.
//
// ACCOUNT SCREENS KEEP THE FOOTER THEY HAD (`marca="savings"`): the Savings
// logo, «Powered by BiVelio Inc», the giant «BiVelio» and no link to
// untwice.com. Today that is one screen, the 404 under /dashboard, which is
// outside the public skin (piel.ts) and must not change until its own level.
//
// The corporate BiVelio footer (brand + link columns + trust/legal + the giant
// glass background wordmark). Its design came from the old static landing, which
// has since been deleted — this is now the only footer.
// Product sections link to in-page anchors; BiVelio/legal columns link out to
// bivelio.com — locale-aware where the corporate site is localized.
function Column({ head, links }: { head: string; links: string[][] }) {
  return (
    <div className="ftr-col">
      <h3>{head}</h3>
      <ul>
        {links.map(([label, href]) => (
          <li key={href}>
            {href.startsWith("http") ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {label}
              </a>
            ) : href.startsWith("/") ? (
              // Internal route — the locale-prefixing Link, so it works from any page.
              <Link href={href}>{label}</Link>
            ) : (
              // In-page hash anchor — plain <a>, never the locale-prefixing Link.
              <a href={href}>{label}</a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Decorative giant «UnTwice.» wordmark, with its brand dots and a handcrafted
 *  SVG glass filter, signed «by BiVelio.». Sized in em of the word, so the
 *  signature follows it at every width (app/untwice.css, `.ftr-cristal`). */
function GlassWordmark({ marca }: { marca: MarcaDelPie }) {
  return (
    <div className="ftr-wordmark-wrap" aria-hidden="true">
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden focusable="false">
        <defs>
          <filter id="ftr-glass" x="-50%" y="-50%" width="200%" height="200%">
            <feDropShadow dx="0" dy="4" stdDeviation="6" floodColor="#0F1218" floodOpacity="0.18" result="outer" />
            <feComponentTransfer in="SourceAlpha" result="alpha">
              <feFuncA type="linear" slope="1" />
            </feComponentTransfer>
            <feOffset in="alpha" dx="0" dy="4" result="ow" />
            <feGaussianBlur in="ow" stdDeviation="4" result="bw" />
            <feComposite in="alpha" in2="bw" operator="out" result="iwm" />
            <feFlood floodColor="#ffffff" floodOpacity="0.35" result="wf" />
            <feComposite in="wf" in2="iwm" operator="in" result="iwf" />
            <feGaussianBlur in="alpha" stdDeviation="6" result="bb" />
            <feComposite in="alpha" in2="bb" operator="out" result="ibm" />
            <feFlood floodColor="#1A3477" floodOpacity="0.22" result="bf" />
            <feComposite in="bf" in2="ibm" operator="in" result="ibf" />
            <feMerge>
              <feMergeNode in="outer" />
              <feMergeNode in="SourceGraphic" />
              <feMergeNode in="iwf" />
              <feMergeNode in="ibf" />
            </feMerge>
          </filter>
        </defs>
      </svg>
      {marca === "untwice" ? (
        <div className="ftr-cristal">
          <span className="ftr-wordmark" style={{ filter: "url(#ftr-glass)" }}>
            <UnTwiceWordmark />
          </span>
          <span className="ftr-cristal-por">
            <span className="ftr-cristal-firma">
              by <BivelioFirma />
            </span>
          </span>
        </div>
      ) : (
        <span className="ftr-wordmark" style={{ filter: "url(#ftr-glass)" }}>
          BiVelio
        </span>
      )}
    </div>
  );
}

/** Qué marca pinta el pie: la de la familia UnTwice (páginas públicas) o la
 *  de Savings, tal como estaba, en las pantallas de cuenta. */
type MarcaDelPie = "untwice" | "savings";

/**
 * `marca`: «untwice» por defecto, el pie de las páginas públicas. «savings»
 * devuelve el pie anterior al 09-12-2026, para las pantallas de cuenta.
 *
 * `sinGitHub`: opción que quita del pie los enlaces a GitHub (el icono del
 * muelle social y «Código» en la columna Savings). Nació cuando el repositorio
 * era privado (2026-09-29) y /benchmarks la pasaba; con el motor ya open
 * source ninguna página la pasa (P1 de la guía del rediseño): el centro de
 * evidencia y la guía de migración enseñan el repositorio como las demás. Se
 * conserva por si una página necesita un pie sin esos enlaces.
 */
export default async function Footer({ sinGitHub = false, marca = "untwice" }: { sinGitHub?: boolean; marca?: MarcaDelPie } = {}) {
  const untwice = marca === "untwice";
  const t = await getTranslations("landing");
  const tn = await getTranslations("nav");
  const ta = await getTranslations("auth");
  const locale = await getLocale();

  // Rutas con hash (Link), no anclas peladas: este footer ya no vive solo en la
  // landing, y un ancla suelta en /how-it-works no llevaría a ninguna parte.
  // El enlace de esta columna es el de los resultados medidos (#measured); el
  // verificador de formato (#verify) lo enlaza el menú.
  const savings: string[][] = [
    // La web de la marca: la historia, en inglés o en español. El dominio es
    // su propia etiqueta, igual en los 12 idiomas.
    ...(untwice ? [["untwice.com", urlDeUntwice(locale)]] : []),
    [t("footer.howItWorks"), "/how-it-works"],
    // `footer.verify` («Verifica tu ahorro») apuntaba también a /#measured
    // cuando #verify no existía: dos enlaces de la misma columna al MISMO
    // sitio. Se quedó el de lo medido, que es lo que dice su etiqueta.
    [t("footer.measured"), "/#measured"],
    // El banco público A/B (/benchmarks): cómo se mide, lo que ahorra y lo que
    // no, y cómo repetirlo. Aquí y no en el menú, para no tocar /pricing.
    [t("footer.benchmarks"), "/benchmarks"],
    // El paper técnico (/paper): la credibilidad medida, enlazada desde el pie.
    [t("footer.paper"), "/paper"],
    // La guía 0.4 → 0.5 (/migrate-to-0.5). Sin este enlace, quien actualiza
    // desde la 0.4 solo llegaba a ella desde npm o GitHub.
    [t("footer.migrate"), "/migrate-to-0.5"],
    // Las guías prácticas (/guides), traducidas a los doce idiomas
    // (app/[locale]/guides/content/<idioma>/).
    [t("footer.guides"), "/guides"],
    [t("footer.pricing"), "/#pricing"],
    // El repositorio del motor open source, visible también en el pie (guía
    // §6, fila 10). Solo deja de pintarse si el pie recibe `sinGitHub`, que hoy
    // no pasa ninguna página.
    ...(sinGitHub ? [] : [[await etiquetaDelCodigo(), URL_DEL_CODIGO]]),
  ];
  // «Documentación» apuntaba a docs.bivelio.com y «Estado» a status.bivelio.com,
  // y ninguno de los dos dominios resuelve (2026-09-13): dos enlaces muertos en
  // el pie de cada página, en 12 idiomas. La documentación que existe es el
  // README del paquete (la página de npm); la de estado no existe todavía y no
  // se enlaza hasta que exista.
  const bivelio: string[][] = [
    [t("footer.home"), corporateUrl("", locale)],
    [t("footer.docs"), "https://www.npmjs.com/package/@bivelio/savings-layer"],
    [t("footer.security"), corporateUrl("/security", locale)],
  ];
  // El corpus legal COMPLETO de bivelio.com, no un extracto: seis documentos
  // más el centro legal que los agrupa.
  //
  // Delante van las dos páginas de ESTE producto que cita la LICENSE: los
  // términos de precio (§6, «Published Pricing») y lo que sale de la
  // infraestructura del cliente (§5). Son rutas propias, no de bivelio.com.
  const legal: string[][] = [
    [t("footer.pricingTerms"), "/pricing"],
    [t("footer.dataPrivacy"), "/privacy"],
    ...LEGAL_DOCS.map((d) => [t(`footer.${d.key}`), corporateUrl(d.path, locale)]),
  ];

  return (
    <footer className="ftr" data-medir-zona="footer">
      {/* Banda CTA — la pieza que abre el footer de bivelio.com. Un solo botón,
          el del alta (decisión del dueño 2026-08-24): el verificador ya tiene su
          CTA en el héroe y aquí solo repartía el clic del cierre. */}
      <div className="ftr-cta">
        <div className="ftr-cta-inner">
          <div>
            <p className="ftr-cta-title">{t("footer.ctaTitle")}</p>
            <p className="ftr-cta-sub">{t("footer.ctaSub")}</p>
          </div>
          <div className="ftr-cta-actions">
            <Link className="btn btn-primary" href="/signup">
              {t("footer.ctaStart")}
              <ArrowRightIcon />
            </Link>
          </div>
        </div>
      </div>

      <div className="wrap">
        <div className="ftr-card">
          <div className="ftr-inner">
            <div className="ftr-grid">
              <div className="ftr-brand">
                {untwice ? (
                  <Link href="/" className="ftr-logo" aria-label={NOMBRE_DEL_LOGO}>
                    <UnTwiceLogo id="pie" />
                  </Link>
                ) : (
                  <Link href="/" className="ftr-logo" aria-label="Savings by BiVelio">
                    <SavingsLogo variant="full" height={52} loading="lazy" />
                  </Link>
                )}
                <p>{t.rich("footer.tagline", { b: (c) => <b>{c}</b> })}</p>
                {/* El chip del algoritmo que lleva todo pie BV-* (BV‑SALA,
                    nombre de marca, igual en los 12 idiomas), solo en su fila:
                    el distintivo de NVIDIA que iba a su lado (revisión del
                    2026-09-14) se fue al cierre de la columna, como en
                    bivelio.com (aprobado por el CEO el 2026-09-15). */}
                <div className="ftr-creds">
                  <span className="ftr-badge">
                    <span className="bar" /> {t("footer.badge")}
                  </span>
                </div>
                <SocialDock sinGitHub={sinGitHub} />
                {/* Membresía del NVIDIA Inception Program, cerrando la columna
                    de marca como en bivelio.com: es una credencial de la
                    COMPAÑÍA, así que vive donde vive la identidad — logo,
                    promesa y redes — y no en la fila del producto. La tarjeta
                    blanca con el arte y la frase de pertenencia debajo
                    (NvidiaInception.tsx); la frase es `landing.nvidia.title`,
                    la misma clave que la banda, en los 12 idiomas. El programa
                    se dice UNA vez en el pie. */}
                <NvidiaFooterCard line={t("nvidia.title")} />
                {/* La insignia de campaña: la de Product Hunt del 22 al
                    30-11-2026; desde el 30-11, la de Peerlist (tema oscuro),
                    sin fecha de fin por decisión del dueño (6-12). En las páginas sin ISR el HTML lleva la ventana del
                    despliegue; el guion previo de NavBar corrige antes del
                    primer pintado lo que ya cambió (InsigniaDeCampana.tsx). */}
                <InsigniaDeCampana lugar="pie" inicial={elegirVariante(Date.now())} nuevaPestana={tn("newTab")} altPeerlist={t("thanks.badgeAlt")} />
              </div>
              <div className="ftr-cols">
                <Column head={t("footer.colSavings")} links={savings} />
                <Column head={t("footer.colBivelio")} links={bivelio} />
                <Column head={t("footer.colLegal")} links={legal} />
              </div>
            </div>
            <div className="ftr-fine">
              <p className="ftr-trust">{t("footer.trust")}</p>
              {/* De quién es: la línea de propiedad de la familia UnTwice, con
                  el EIN de BiVelio Inc (decisión del 08-12-2026). Sustituye a
                  «Powered by BiVelio Inc», que decía menos. Desde el
                  12-12-2026, con las MISMAS palabras que el pie del acceso
                  (`auth.footerOwner`) y la sede detrás (linea-de-propiedad.ts). */}
              {untwice ? (
                <p className="ftr-entity">
                  {/* El EIN no se parte en dos líneas por su guion. */}
                  {lineaDePropiedadDelPie(ta("footerOwner"), t("footer.ownership"))
                    .split(/(EIN\s[\d-]+)/)
                    .map((trozo, i) => (i % 2 ? <span key={i} className="ut-nb">{trozo}</span> : trozo))}
                </p>
              ) : (
                <p className="ftr-entity">{t("footer.entity")}</p>
              )}
            </div>
          </div>
          <div className="ftr-bottom">
            <p>{t("footer.copyright")}</p>
            <div className="ftr-bottom-links">
              <span>{t("footer.andorra")}</span>
              <span aria-hidden className="sep" />
              <a href={corporateUrl("/privacy", locale)} target="_blank" rel="noopener noreferrer">
                {t("footer.bottomPrivacy")}
              </a>
              <a href={corporateUrl("/terms", locale)} target="_blank" rel="noopener noreferrer">
                {t("footer.bottomTerms")}
              </a>
              {/* Vuelve a abrir el aviso de cookies: cambiar o retirar el consentimiento. */}
              <AjustesCookies className="ftr-ajustes-cookies" texto={t("footer.cookieSettings")} />
            </div>
          </div>
        </div>
      </div>
      <GlassWordmark marca={marca} />
    </footer>
  );
}
