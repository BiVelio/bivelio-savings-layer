"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

import { LinkIcon, LinkedInIcon, XIcon } from "@/app/components/icons";
import { usePathname } from "@/i18n/navigation";
import { DESCARGAS, INSIGNIA, enlacesParaCompartir } from "@/lib/startups/insignia";
import { Dialog } from "@/vendor/affectui/dialog";

import { CAPAS_ENCIMA, claveSiSeAbreSola, programarAperturaSola } from "./insignia-sola";
import { InsigniaDeStartups, SelloDeStartups } from "./SelloDeStartups";

/**
 * EL DISTINTIVO DE UNTWICE FOR STARTUPS EN LA BARRA, Y SU VENTANA PARA
 * COMPARTIR LA INSIGNIA (13-12-2026). CEO: «poner un Team y Logo de Startup
 * más serio justamente en el navbar para diferenciar, y un popup con una
 * insignia de UnTwice for Startup que los equipos puedan con un link enviar
 * por correo, por linkedin o por twitter y poderlo compartir donde quieran».
 *
 * Solo lo pinta la barra (`AppTopbar`) para las organizaciones del programa
 * (dashboard/distintivo-de-startups.ts); a las demás no les cambia nada.
 *
 * EL DISTINTIVO es un botón: el sello del programa, «Team» y, en ancho,
 * «for Startups». Su nombre accesible dice el plan como la píldora de siempre
 * («Plan: Team»), el programa y lo que hace. En estrecho cede lo que sobra
 * (hasta 760 px, «for Startups»; hasta 360 px, «Team»): el sello se queda, con
 * su nombre accesible entero.
 *
 * LA VENTANA es el diálogo de affectUI (`<dialog>` modal nativo): el resto de
 * la página queda inerte y el foco dentro, Esc la cierra, lleva título y
 * descripción, y el foco vuelve al distintivo al cerrar. Se abre:
 *   · siempre, desde el distintivo;
 *   · sola, UNA vez por organización (localStorage, con un resumen opaco de la
 *     organización, nunca su id), si la empresa no ha cancelado la renovación
 *     y no hay otra cosa encima: la guía del panel manda (en el Resumen, si la
 *     guía aún no se ha visto o está pedida, esta vez no se abre) y, sin
 *     almacenamiento, no se abre nunca sola (como la guía: mejor no insistir
 *     en cada carga a quien navega en privado).
 *
 * LO QUE SE COMPARTE sale de lib/startups/insignia.ts: la landing del
 * programa en el idioma de la persona, con tres utm y NADA de la organización
 * ni de la persona. Los enlaces a otros sitios se abren en otra pestaña y lo
 * dicen (`nav.newTab`, como el resto de la app); el correo abre el programa de
 * correo de quien comparte.
 */

/** Con el almacenamiento bloqueado, LEER `window.localStorage` ya lanza. */
function almacen(tipo: "localStorage" | "sessionStorage"): Storage | undefined {
  try {
    return window[tipo];
  } catch {
    return undefined;
  }
}

type Copiado = "enlace" | "codigo" | "fallo" | null;

export function DistintivoDeStartups({
  plan,
  planAria,
  meses,
  ambito,
  abrirSola,
  claveDeLaGuia,
}: {
  /** El nombre del plan que la píldora diría («Team»). */
  plan: string;
  /** Su nombre accesible («Plan: Team»), de `app.topbar.planAria`. */
  planAria: string;
  /** Los meses gratis del programa (`STARTUPS.meses`), para el texto que se comparte. */
  meses: number;
  /** Resumen opaco de la organización para la marca de «ya se abrió sola»; `null`, nunca sola. */
  ambito: string | null;
  /** Si puede abrirse sola (no, con la renovación cancelada). */
  abrirSola: boolean;
  /** La clave de «vista» de la guía de quien mira (`claveDelTour`). */
  claveDeLaGuia: string;
}) {
  const t = useTranslations("dashboard.insigniaStartups");
  const tn = useTranslations("nav");
  const locale = useLocale();
  const pathname = usePathname();
  const [abierta, setAbierta] = useState(false);
  const [copiado, setCopiado] = useState<Copiado>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const temporizador = useRef<number | undefined>(undefined);
  const uid = useId();

  // SOLA, UNA VEZ POR ORGANIZACIÓN. Las reglas, en insignia-sola.ts (y sus
  // pruebas): cuándo toca (`claveSiSeAbreSola`: una vez por organización, y en
  // el Resumen la guía del panel manda) y cómo se abre (`programarAperturaSola`:
  // tras la espera, sin otra capa encima, marcada ANTES de abrir y con el foco
  // en el distintivo para que vuelva a él al cerrar).
  useEffect(() => {
    const local = almacen("localStorage");
    const clave = claveSiSeAbreSola({ abrirSola, ambito, local, sesion: almacen("sessionStorage"), pathname, claveDeLaGuia });
    if (!clave || !local) return;
    return programarAperturaSola(clave, {
      hayOtraCapa: () => document.querySelector(CAPAS_ENCIMA) !== null,
      local,
      enfocar: () => boton.current?.focus({ preventScroll: true }),
      abrir: () => setAbierta(true),
    });
  }, [abrirSola, ambito, claveDeLaGuia, pathname]);

  useEffect(() => () => window.clearTimeout(temporizador.current), []);

  const texto = t("texto", { months: meses });
  const enlaces = enlacesParaCompartir(locale, { texto, asunto: t("asunto") });
  const nombre = `${planAria} · ${INSIGNIA.nombre}. ${t("abrir")}`;

  const copiar = async (que: "enlace" | "codigo") => {
    window.clearTimeout(temporizador.current);
    try {
      await navigator.clipboard.writeText(que === "enlace" ? enlaces.copiar : enlaces.codigo);
      setCopiado(que);
    } catch {
      setCopiado("fallo");
    }
    temporizador.current = window.setTimeout(() => setCopiado(null), 4000);
  };

  const aviso =
    copiado === "enlace" ? t("enlaceCopiado") : copiado === "codigo" ? t("codigoCopiado") : copiado === "fallo" ? t("copiaFallida") : "";
  const otraPestana = <span className="sr-only"> {tn("newTab")}</span>;

  return (
    <Dialog
      className="uts-ventana"
      open={abierta}
      onOpenChange={(siguiente) => {
        setAbierta(siguiente);
        if (!siguiente) setCopiado(null);
      }}
      title={t("titulo")}
      description={t("descripcion")}
      width={560}
      closeLabel={t("cerrar")}
      trigger={
        <button ref={boton} type="button" className="uts-distintivo">
          <SelloDeStartups id="barra" className="uts-sello" />
          <span className="uts-distintivo-plan" aria-hidden="true">
            {plan}
          </span>
          <span className="uts-distintivo-programa" aria-hidden="true">
            for Startups
          </span>
          <span className="sr-only">{nombre}</span>
        </button>
      }
      footer={
        <button type="button" className="btn btn-ghost" onClick={() => setAbierta(false)}>
          {t("cerrar")}
        </button>
      }
    >
      <InsigniaDeStartups id="ventana" className="uts-insignia" etiqueta={t("insigniaAlt")} />

      <figure className="uts-cita">
        <figcaption className="uts-cita-k">{t("textoTitulo")}</figcaption>
        <p className="uts-cita-texto">{texto}</p>
        <p className="uts-cita-enlace">{enlaces.copiar}</p>
      </figure>

      <h3 className="uts-seccion-titulo">{t("compartirTitulo")}</h3>
      <div className="uts-acciones">
        <button type="button" className="btn btn-primary" onClick={() => copiar("enlace")}>
          <LinkIcon />
          {t("copiarEnlace")}
        </button>
        <a className="btn btn-ghost" href={enlaces.correo}>
          <IconoCorreo />
          {t("correo")}
        </a>
        <a className="btn btn-ghost" href={enlaces.linkedin} target="_blank" rel="noopener noreferrer">
          <LinkedInIcon />
          {t("linkedin")}
          {otraPestana}
        </a>
        <a className="btn btn-ghost" href={enlaces.x} target="_blank" rel="noopener noreferrer">
          <XIcon />
          {t("x")}
          {otraPestana}
        </a>
      </div>
      <p className="uts-aviso" role="status" aria-live="polite" data-tono={copiado === "fallo" ? "fallo" : undefined}>
        {aviso}
      </p>
      <p className="uts-nota">{t("sinDatos")}</p>

      <section className="uts-seccion" aria-labelledby={`${uid}descargar`}>
        <h3 className="uts-seccion-titulo" id={`${uid}descargar`}>
          {t("descargarTitulo")}
        </h3>
        {/* Los ficheros están en untwice.com, otro origen: `download` no vale
            entre orígenes, así que cada uno se abre en otra pestaña y se
            guarda desde allí. Se dice a la vista, no solo al lector de
            pantalla. */}
        <p className="uts-nota">{t("descargarAyuda")}</p>
        <ul className="uts-descargas">
          {DESCARGAS.map((d) => (
            <li key={d.url}>
              <a href={d.url} target="_blank" rel="noopener noreferrer">
                <IconoDescarga />
                {d.forma === "horizontal" ? t("horizontal", { format: d.formato }) : t("cuadrada", { format: d.formato })}
                {otraPestana}
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="uts-seccion" aria-labelledby={`${uid}codigo`}>
        <h3 className="uts-seccion-titulo" id={`${uid}codigo`}>
          {t("codigoTitulo")}
        </h3>
        <p className="uts-nota">{t("codigoAyuda")}</p>
        <pre className="uts-codigo">
          <code>{enlaces.codigo}</code>
        </pre>
        <button type="button" className="btn btn-ghost" onClick={() => copiar("codigo")}>
          {t("copiarCodigo")}
        </button>
      </section>
    </Dialog>
  );
}

/** Correo (lucide Mail). */
function IconoCorreo() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  );
}

/** Descargar (lucide Download). */
function IconoDescarga() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 15V3" />
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
    </svg>
  );
}
