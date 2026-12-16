import { getLocale, getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";

import { corporateUrl, LEGAL_DOCS } from "@/lib/corporate";
import { ficheroDelSitioPublico, paginaDelSitioPublico } from "@/lib/hosts/reglas";

import { AjustesCookies } from "./AjustesCookies";
import { EnlaceAlSitioPublico } from "./EnlaceAlSitioPublico";
import { NvidiaFooterCard } from "./NvidiaInception";
import { elegirVariante } from "./franja-lanzamiento";
import { InsigniaDeCampana } from "./InsigniaDeCampana";
import { lineaDePropiedadDelPie } from "./linea-de-propiedad";

import { ArrowRightIcon, GitHubIcon, LinkedInIcon, XIcon } from "./icons";
import { URL_DE_LINKEDIN, URL_DE_X, URL_DEL_CODIGO } from "./sitio";
import { NOMBRE_DEL_LOGO, UnTwiceLogo } from "./UnTwiceLogo";
import { BivelioFirma, UnTwiceWordmark } from "./UnTwiceWordmark";

// LAS REDES DE UNTWICE (13-12-2026): X (@UnTwiceDev), su página de empresa en
// LinkedIn y el repositorio del motor en GitHub, en ese orden. El pie de
// untwice.com (repositorio BiVelio/UnTwice) es el mismo diseño y debe llevar
// este mismo bloque: si uno cambia, se cambia el otro. Hasta hoy eran las de
// BiVelio (su LinkedIn y la organización de GitHub) y no había X porque UnTwice
// no tenía cuenta; las de BiVelio como empresa siguen en los datos
// estructurados de la organización.
// El nombre accesible de cada icono sale del catálogo (`landing.footer.*`), no
// de un literal en inglés, y dice que se abre en otra pestaña (`nav.newTab`),
// como en untwice.com: es lo único que un lector de pantalla dice de ellos.
const SOCIALS = [
  { href: URL_DE_X, clave: "footer.socialX", Icon: XIcon },
  { href: URL_DE_LINKEDIN, clave: "footer.socialLinkedIn", Icon: LinkedInIcon },
  { href: URL_DEL_CODIGO, clave: "footer.socialGitHub", Icon: GitHubIcon },
] as const;

/** Dock de cristal con las redes de UnTwice — la píldora del pie. */
async function SocialDock({ sinGitHub = false }: { sinGitHub?: boolean }) {
  const t = await getTranslations("landing");
  const tn = await getTranslations("nav");
  const redes = sinGitHub ? SOCIALS.filter((s) => !s.href.startsWith("https://github.com/")) : SOCIALS;
  return (
    <div className="ftr-social">
      {redes.map(({ href, clave, Icon }) => (
        <a key={href} href={href} target="_blank" rel="noopener noreferrer me" aria-label={`${t(clave)} ${tn("newTab")}`}>
          <Icon />
        </a>
      ))}
    </div>
  );
}

/*
 * EL PIE DE LA FAMILIA UNTWICE, EL MISMO QUE ENSEÑA untwice.com (12-12-2026).
 *
 * Hasta hoy había dos pies: el de la familia en las páginas públicas y, en las
 * pantallas de cuenta (la 404 bajo /dashboard), el de antes, con el logo «S»
 * de Savings, «Powered by BiVelio Inc» y el «BiVelio» gigante. El CEO lo vio
 * en el panel: «corrígelo todo y readáptalo a lo nuevo». Ahora hay UNO, en
 * todas partes, y es el de untwice.com (fuentes/pie/pie.{en,es,ca,fr}.html del
 * repositorio de UnTwice): el logotipo de la ruta con «UnTwice.» y «by
 * BiVelio.», las mismas tres columnas con las mismas etiquetas y destinos, la
 * línea de confianza, la de propiedad con el EIN y el «UnTwice.» gigante de
 * cristal firmado «by BiVelio.».
 *
 * LOS DESTINOS. La columna UnTwice y las dos primeras de Legal son páginas de
 * untwice.com, en el idioma de la página si untwice.com lo publica (en, es, ca,
 * fr) y si no en inglés (`paginaDelSitioPublico`): ya no son rutas de esta app
 * (que en app.untwice.com y en savings.bivelio.com llevan allí de todos
 * modos). BiVelio y el resto de Legal son bivelio.com, en su idioma
 * (`corporateUrl`), y «Código», el repositorio. Ningún enlace va a una página
 * de savings.bivelio.com, que solo sirve la API de licencias.
 *
 * LO QUE ES SOLO DE LA APP Y SE QUEDA: la banda de llamada a la acción (con la
 * voz de untwice.com: «Empieza con un flujo. Crece con una vista compartida.»
 * y el alta gratis con Measure), la insignia de campaña y el botón de ajustes
 * de cookies, porque esta app pone sus propias cookies.
 */

/** Un destino de una columna: una página de untwice.com o un sitio de fuera (bivelio.com, GitHub, npm). */
type Destino = { etiqueta: string; href: string; fuera?: true };

/**
 * La flecha «sale a otro sitio» de untwice.com, pegada a la última palabra para
 * que nunca baje sola a otra línea (`.ftr-cola`, sin corte).
 */
function ConFlecha({ texto }: { texto: string }) {
  const corte = texto.lastIndexOf(" ") + 1;
  return (
    <>
      {texto.slice(0, corte)}
      <span className="ftr-cola">
        {texto.slice(corte)}
        <svg className="ftr-ext" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M7 7h10v10M7 17 17 7" />
        </svg>
      </span>
    </>
  );
}

function Column({ head, links, aviso }: { head: string; links: Destino[]; aviso: string }) {
  return (
    <div className="ftr-col">
      <h3>{head}</h3>
      <ul>
        {links.map(({ etiqueta, href, fuera }) => (
          <li key={href}>
            {fuera ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                <ConFlecha texto={etiqueta} />
                <span className="sr-only"> {aviso}</span>
              </a>
            ) : (
              <EnlaceAlSitioPublico href={href} aviso={aviso}>
                {etiqueta}
              </EnlaceAlSitioPublico>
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
function GlassWordmark() {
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
    </div>
  );
}

/**
 * `sinGitHub`: opción que quita del pie los enlaces a GitHub (el icono del
 * muelle social y «Código» en la columna UnTwice). Nació cuando el repositorio
 * era privado (2026-09-29) y /benchmarks la pasaba; con el motor ya open
 * source ninguna página la pasa (P1 de la guía del rediseño). Se conserva por
 * si una página necesita un pie sin esos enlaces.
 */
export default async function Footer({ sinGitHub = false }: { sinGitHub?: boolean } = {}) {
  const t = await getTranslations("landing");
  const tn = await getTranslations("nav");
  const ta = await getTranslations("auth");
  const locale = await getLocale();
  const aviso = tn("newTab");
  const sitio = (cola: string): string => paginaDelSitioPublico(locale, cola);

  // LAS TRES COLUMNAS DE untwice.com, en su orden y con sus etiquetas (las de
  // la cabecera donde coinciden: «Cómo funciona», «Precios», «Benchmarks»,
  // «Guías», «Código»). Sin «Migrar a la 0.5» desde el 16-12-2026: con el
  // paquete en la 1.2 distraía, y el pie de untwice.com ya la quitó (UnTwice
  // #40). La página /migrate-to-0.5 sigue: la enlazan los README de npm y PyPI.
  const untwice: Destino[] = [
    { etiqueta: t("footer.howItWorks"), href: sitio("how-it-works/") },
    { etiqueta: t("footer.pricing"), href: sitio("pricing/") },
    { etiqueta: t("footer.benchmarks"), href: sitio("benchmarks/") },
    { etiqueta: t("footer.guides"), href: sitio("guides/") },
    { etiqueta: t("footer.paper"), href: sitio("paper/") },
    { etiqueta: t("footer.whatLeaves"), href: sitio("privacy/") },
    { etiqueta: t("footer.kit"), href: sitio("kit/") },
    // El repositorio del motor open source (guía §6, fila 10). Solo deja de
    // pintarse si el pie recibe `sinGitHub`, que hoy no pasa ninguna página.
    ...(sinGitHub ? [] : [{ etiqueta: tn("code"), href: URL_DEL_CODIGO, fuera: true as const }]),
  ];
  // La documentación que existe es el README del paquete (la página de npm).
  const bivelio: Destino[] = [
    { etiqueta: t("footer.home"), href: corporateUrl("", locale), fuera: true },
    { etiqueta: t("footer.docs"), href: "https://www.npmjs.com/package/@bivelio/savings-layer", fuera: true },
    { etiqueta: t("footer.security"), href: corporateUrl("/security", locale), fuera: true },
  ];
  // El aviso legal de untwice.com, las dos páginas que cita la LICENSE (los
  // términos de precio, §6, y lo que sale de la infraestructura del cliente,
  // §5) y el corpus legal COMPLETO de bivelio.com con su centro legal.
  const legal: Destino[] = [
    { etiqueta: t("footer.legalNotice"), href: sitio("legal/") },
    { etiqueta: t("footer.pricingTerms"), href: sitio("pricing/") },
    { etiqueta: t("footer.dataPrivacy"), href: sitio("privacy/") },
    ...LEGAL_DOCS.map((d) => ({ etiqueta: t(`footer.${d.key}`), href: corporateUrl(d.path, locale), fuera: true as const })),
  ];

  return (
    <footer className="ftr" data-medir-zona="footer">
      {/* Banda CTA — la pieza que abre el footer de bivelio.com. Un solo botón,
          el del alta (decisión del dueño 2026-08-24), con las palabras de
          untwice.com: el cierre de su portada («Empieza con un flujo. Crece
          con una vista compartida.») y su botón, el alta gratis con Measure. */}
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
                {/* El logotipo lleva a la portada de untwice.com en cualquier
                    host (i18n/Enlace.tsx): aquí no hay otra portada. */}
                <Link href="/" className="ftr-logo" aria-label={NOMBRE_DEL_LOGO}>
                  <UnTwiceLogo id="pie" />
                </Link>
                <p>{t.rich("footer.tagline", { b: (c) => <b>{c}</b> })}</p>
                {/* El chip del motor, como en untwice.com: «BV‑SALA · by
                    BiVelio», igual en los 12 idiomas, solo en su fila. */}
                <div className="ftr-creds">
                  <span className="ftr-badge">
                    <span className="bar" /> {t("footer.badge")}
                  </span>
                </div>
                <SocialDock sinGitHub={sinGitHub} />
                {/* Membresía del NVIDIA Inception Program, cerrando la columna
                    de marca como en bivelio.com y untwice.com: es una
                    credencial de la COMPAÑÍA (NvidiaInception.tsx). La frase es
                    `landing.nvidia.title`, en los 12 idiomas. */}
                <NvidiaFooterCard line={t("nvidia.title")} />
                {/* La insignia de campaña: la de Product Hunt del 22 al
                    30-11-2026; desde el 30-11, la de Peerlist (tema oscuro),
                    sin fecha de fin por decisión del dueño (6-12). En las páginas sin ISR el HTML lleva la ventana del
                    despliegue; el guion previo de NavBar corrige antes del
                    primer pintado lo que ya cambió (InsigniaDeCampana.tsx). */}
                <InsigniaDeCampana lugar="pie" inicial={elegirVariante(Date.now())} nuevaPestana={tn("newTab")} altPeerlist={t("thanks.badgeAlt")} />
              </div>
              <div className="ftr-cols">
                <Column head={t("footer.colUntwice")} links={untwice} aviso={aviso} />
                <Column head={t("footer.colBivelio")} links={bivelio} aviso={aviso} />
                <Column head={t("footer.colLegal")} links={legal} aviso={aviso} />
              </div>
            </div>
            <div className="ftr-fine">
              <p className="ftr-trust">{t("footer.trust")}</p>
              {/* De quién es: la línea de propiedad de la familia UnTwice, con
                  el EIN de BiVelio Inc (decisión del 08-12-2026), con las MISMAS
                  palabras que el pie del acceso (`auth.footerOwner`) y la sede
                  detrás (linea-de-propiedad.ts). */}
              <p className="ftr-entity">
                {/* El EIN no se parte en dos líneas por su guion. */}
                {lineaDePropiedadDelPie(ta("footerOwner"), t("footer.ownership"))
                  .split(/(EIN\s[\d-]+)/)
                  .map((trozo, i) => (i % 2 ? <span key={i} className="ut-nb">{trozo}</span> : trozo))}
              </p>
            </div>
          </div>
          <div className="ftr-bottom">
            <p>{t("footer.copyright")}</p>
            <div className="ftr-bottom-links">
              <span>{t("footer.andorra")}</span>
              <span aria-hidden className="sep" />
              <a href={corporateUrl("/privacy", locale)} target="_blank" rel="noopener noreferrer">
                {t("footer.bottomPrivacy")}
                <span className="sr-only"> {aviso}</span>
              </a>
              <a href={corporateUrl("/terms", locale)} target="_blank" rel="noopener noreferrer">
                {t("footer.bottomTerms")}
                <span className="sr-only"> {aviso}</span>
              </a>
              {/* Vuelve a abrir el aviso de cookies: cambiar o retirar el consentimiento. */}
              <AjustesCookies className="ftr-ajustes-cookies" texto={t("footer.cookieSettings")} />
              {/* Los ficheros para máquinas del sitio público, como en su pie. */}
              <EnlaceAlSitioPublico href={ficheroDelSitioPublico("sitemap.xml")} aviso={aviso}>
                {t("footer.sitemap")}
              </EnlaceAlSitioPublico>
              <EnlaceAlSitioPublico href={ficheroDelSitioPublico("llms.txt")} aviso={aviso}>
                llms.txt
              </EnlaceAlSitioPublico>
            </div>
          </div>
        </div>
      </div>
      <GlassWordmark />
    </footer>
  );
}
