import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

import { Notice } from "@/app/components/ui";
import {
  HISTORIAL,
  cargarHistorial,
  diasHasta,
  nombreDelCsv,
  terminaPronto,
  type EstadoDelHistorial,
  type FilaDelHistorial,
  type Historial,
  type SesionesDelHistorial,
} from "@/lib/billing/startups-historial";
import { getStripe } from "@/lib/stripe/client";
import { Badge, type BadgeTone } from "@/vendor/affectui/badge-clean";
import { DataTable } from "@/vendor/affectui/data-table-clean";
import { EmptyState } from "@/vendor/affectui/empty-state-clean";
import { intfmt } from "../format";
import { CabeceraDeSeccion } from "./CabeceraDeSeccion";
import { DescargarCsvDelHistorial } from "./DescargarCsvDelHistorial";

/**
 * UNTWICE FOR STARTUPS · EL HISTÓRICO DEL PROGRAMA, debajo del formulario de la
 * página del emisor. Qué empresa se ha suscrito (por su dominio, el dato
 * verificado), con qué código, en qué estado y con qué desenlace, hasta cuándo
 * es gratis, qué pasará al acabar (se le cobra, se le factura sin tarjeta o se
 * cancela sola) y quién emitió su enlace; los totales; las que acaban pronto;
 * y los enlaces que se abrieron en Stripe y no se completaron.
 *
 * Los datos los lee la página de Stripe en cada visita
 * (lib/billing/startups-historial.ts#cargarHistorial); aquí solo se pintan, con
 * las piezas del panel (cabecera de sección, hechos entre filetes, tarjetas, la
 * tabla de affectUI que en un móvil se apila en fichas, y las insignias). Las
 * fechas se formatean en el SERVIDOR, en UTC (el año gratis acaba a las
 * 23:59:59 UTC de su día), y la tabla lo dice.
 *
 * Nunca para alguien que no emite: la página responde 404 antes, y con
 * `sin_acceso` este componente no se pinta.
 */

const TONO: Record<EstadoDelHistorial, BadgeTone> = {
  trial: "info",
  paid: "success",
  first_payment_failed: "danger",
  past_due: "warning",
  unpaid: "danger",
  trial_ended: "neutral",
  cancelled_in_trial: "neutral",
  cancelled_after_paying: "neutral",
  cancelled: "neutral",
  pending: "warning",
  paused: "neutral",
  other: "neutral",
};

/** El orden de la columna de estado: lo que pide atención primero. */
const ORDEN: Record<EstadoDelHistorial, number> = {
  first_payment_failed: 0,
  unpaid: 1,
  past_due: 2,
  pending: 3,
  trial: 4,
  paid: 5,
  paused: 6,
  other: 7,
  cancelled_after_paying: 8,
  cancelled_in_trial: 9,
  trial_ended: 10,
  cancelled: 11,
};

const CLAVE_DEL_ESTADO: Record<EstadoDelHistorial, string> = {
  trial: "statusTrial",
  paid: "statusPaid",
  first_payment_failed: "statusFirstPaymentFailed",
  past_due: "statusPastDue",
  unpaid: "statusUnpaid",
  trial_ended: "statusTrialEnded",
  cancelled_in_trial: "statusCancelledInTrial",
  cancelled_after_paying: "statusCancelledAfterPaying",
  cancelled: "statusCancelled",
  pending: "statusPending",
  paused: "statusPaused",
  other: "statusOther",
};

const IconoAviso = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
    <path d="M8 2.6 1.9 13.4h12.2L8 2.6zM8 6.8v3M8 11.7v.01" />
  </svg>
);

const IconoFuera = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
    <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" />
  </svg>
);

/**
 * Lo que pone la página del emisor, dentro de un `<Suspense>`: lee Stripe (con
 * la guarda otra vez: `cargarHistorial` no crea el cliente para quien no
 * emite) y pinta. Así el formulario de los enlaces sale al momento y no espera
 * a Stripe; y si Stripe no contesta a tiempo, el plazo total de
 * `cargarHistorial` lleva al estado de error, nunca a un esqueleto sin fin.
 */
export async function HistorialDelPrograma({
  usuario,
  locale,
}: {
  usuario: { id: string; email: string | null; emailConfirmado: boolean } | null;
  locale: string;
}) {
  const historial = await cargarHistorial({ usuario, stripe: getStripe, ahora: Date.now() });
  if (historial.tipo === "sin_acceso") return null;
  return <HistorialDeStartups historial={historial} locale={locale} />;
}

/** Mientras se lee Stripe: el sitio de la cabecera, las cifras y la tabla, sin saltos al llegar. */
export async function HistorialCargando({ locale }: { locale: string }) {
  const u = await getTranslations({ locale, namespace: "ui" });
  return (
    <div className="sth" role="status" aria-busy="true">
      <span className="sr-only">{u("state.loading")}</span>
      <div className="sk sth-sk sth-sk--t" />
      <div className="sk sth-sk sth-sk--cifras" />
      <div className="sk sth-sk sth-sk--tabla" />
    </div>
  );
}

type Traductor = (clave: string, valores?: Record<string, string | number>) => string;
type Marcas = { emitidaPorTi: boolean; modoPrueba: boolean; clienteBorrado?: boolean };

export async function HistorialDeStartups({
  historial,
  locale,
}: {
  historial: Exclude<Historial, { tipo: "sin_acceso" }>;
  locale: string;
}) {
  const t = await getTranslations({ locale, namespace: "dashboard" });
  const tn = await getTranslations({ locale, namespace: "nav" });
  const h: Traductor = (clave, valores) => t(`startups.history.${clave}`, valores);

  const dia = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const momento = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "long", timeZone: "UTC" });
  const fecha = (s: number | null) => (s === null ? "—" : dia.format(new Date(s * 1000)));
  const regiones = (() => {
    try {
      return new Intl.DisplayNames([locale], { type: "region" });
    } catch {
      return null;
    }
  })();
  const paisDe = (codigo: string | null): string | null => {
    if (!codigo) return null;
    try {
      return regiones?.of(codigo) ?? codigo;
    } catch {
      return codigo;
    }
  };

  const ok = historial.tipo === "ok" ? historial : null;
  const conFilas = ok !== null && ok.filas.length > 0;
  // «Emitido por ti» solo dice algo si hay más de un emisor: con uno solo, saldría en casi todas las filas.
  const variosEmisores =
    ok !== null && (ok.filas.some((f) => f.emitidaPorOtro) || (ok.sesiones.tipo === "ok" && ok.sesiones.filas.some((s) => s.emitidaPorOtro)));

  const socioDe = (socio: string | null, nombre: string | null): ReactNode =>
    socio ? (
      <span className="sth-socio">
        <span className="sth-codigo">{socio}</span>
        {nombre ? <span className="sth-socio-n">{nombre}</span> : null}
      </span>
    ) : (
      h("noPartner")
    );

  const marcas = (a: Marcas) => {
    const deTi = variosEmisores && a.emitidaPorTi;
    return deTi || a.modoPrueba || a.clienteBorrado ? (
      <span className="sth-marcas">
        {deTi ? <span className="pfc-chip pfc-chip--marca">{h("issuedByYou")}</span> : null}
        {a.modoPrueba ? <span className="pfc-chip">{h("testMode")}</span> : null}
        {a.clienteBorrado ? <span className="pfc-chip pfc-chip--aviso">{h("deletedCustomer")}</span> : null}
      </span>
    ) : null;
  };

  /** La línea principal de una empresa: su dominio (el dato verificado); sin él, el nombre de facturación. */
  const nombreDe = (f: FilaDelHistorial) => f.dominio ?? f.empresa ?? h("noName");

  /** Lo que pasará al acabar el año gratis, en la columna de estado. */
  const alAcabar = (f: FilaDelHistorial): ReactNode => {
    switch (f.alAcabar) {
      case "charge":
        return (
          <Badge tone="warning" size="sm" icon={<IconoAviso />}>
            {h("willBeCharged", { date: fecha(f.gratisHasta) })}
          </Badge>
        );
      case "invoice":
        return (
          <Badge tone="warning" size="sm" icon={<IconoAviso />}>
            {h("willBeInvoiced", { date: fecha(f.gratisHasta) })}
          </Badge>
        );
      case "auto_cancel":
        return <span className="sth-nota">{h("willCancel")}</span>;
      case "cancel_requested":
        return <span className="sth-nota">{h("cancelsAtEnd")}</span>;
      case "pause":
        return <span className="sth-nota">{h("willPause")}</span>;
      default:
        return null;
    }
  };

  /** Lo mismo, corto, en «Próximas en terminar»: las dos salidas del plan (C2 con tarjeta, C1 sin ella). */
  const salida = (f: FilaDelHistorial): ReactNode => {
    switch (f.alAcabar) {
      case "charge":
        return (
          <Badge tone="warning" size="sm" icon={<IconoAviso />}>
            {h("willBeChargedShort")}
          </Badge>
        );
      case "invoice":
        return (
          <Badge tone="warning" size="sm" icon={<IconoAviso />}>
            {h("willBeInvoicedShort")}
          </Badge>
        );
      case "auto_cancel":
        return (
          <Badge tone="neutral" size="sm">
            {h("willCancel")}
          </Badge>
        );
      case "cancel_requested":
        return (
          <Badge tone="neutral" size="sm">
            {h("cancelsAtEnd")}
          </Badge>
        );
      case "pause":
        return (
          <Badge tone="neutral" size="sm">
            {h("willPause")}
          </Badge>
        );
      default:
        return null;
    }
  };

  const estado = (f: FilaDelHistorial, ahora: number): ReactNode => (
    <span className="sth-estado">
      {/* Lo que ya terminó, en gris: no pide nada. */}
      <Badge tone={f.terminadaEl !== null ? "neutral" : TONO[f.estado]} dot size="sm">
        {h(CLAVE_DEL_ESTADO[f.estado], f.estado === "other" ? { status: f.estadoEnStripe } : undefined)}
      </Badge>
      {alAcabar(f)}
      {f.terminadaEl !== null ? (
        <span className="sth-nota">{h("endedOn", { date: fecha(f.terminadaEl) })}</span>
      ) : f.estado !== "trial" && f.cancelaAlFinal ? (
        <span className="sth-nota">{h("cancelsAtEnd")}</span>
      ) : null}
      {terminaPronto(f, ahora) && f.gratisHasta !== null ? (
        <span className="sth-nota sth-pronto">{h("endsIn", { days: diasHasta(f.gratisHasta, ahora) })}</span>
      ) : null}
    </span>
  );

  /** «Gratis hasta»: la fecha prevista; si canceló antes, tachada (Stripe no cambia `trial_end` al cancelar). */
  const gratis = (f: FilaDelHistorial): ReactNode => {
    if (f.gratisHasta === null) return "—";
    if (f.estado !== "cancelled_in_trial") return fecha(f.gratisHasta);
    return (
      <>
        <s className="sth-tachada">{fecha(f.gratisHasta)}</s>
        <span className="sr-only"> ({h("plannedDate")})</span>
      </>
    );
  };

  return (
    <section className="sth" aria-labelledby="sth-titulo">
      <CabeceraDeSeccion
        id="sth-titulo"
        rotulo={t("startups.eyebrow")}
        titulo={h("title")}
        aside={conFilas ? <DescargarCsvDelHistorial csv={ok.csv} nombre={nombreDelCsv(ok.generadoEn, ok.completo)} etiqueta={h("export")} /> : undefined}
      />
      <p className="pfc-sec-sub sth-entradilla">{h("intro")}</p>

      {ok === null ? (
        <Notice tono="danger" titulo={h("errorTitle")}>
          {h("errorBody")}
        </Notice>
      ) : (
        <>
          {!ok.completo ? (
            <Notice tono="warn" role="note">
              {h("capped", { max: HISTORIAL.maxSuscripciones })}
            </Notice>
          ) : null}

          {ok.filas.length === 0 ? (
            <div className="pfc-tarjeta sth-tarjeta">
              <EmptyState bare icon={null} title={h("emptyTitle")} text={h("emptyBody")} />
            </div>
          ) : (
            <>
              <dl className="pfc-hechos sth-hechos" aria-label={h("kpiLabel")}>
                <div>
                  <dt className="pfc-hecho-k">{h("kpiCompanies")}</dt>
                  <dd className="pfc-hecho-v">{intfmt(ok.contadores.empresas)}</dd>
                  <dd className="pfc-hecho-s">{h("kpiSubscriptions", { count: ok.contadores.suscripciones })}</dd>
                </div>
                <div>
                  <dt className="pfc-hecho-k">{h("kpiTrial")}</dt>
                  <dd className="pfc-hecho-v">{intfmt(ok.contadores.enPrueba)}</dd>
                  {ok.contadores.enPrueba > 0 ? (
                    <dd className={`pfc-hecho-s${ok.contadores.seCobraran > 0 ? " sth-hecho-aviso" : ""}`}>
                      {h("kpiWillBeCharged", { count: ok.contadores.seCobraran })}
                    </dd>
                  ) : null}
                  {ok.contadores.seFacturaran > 0 ? (
                    <dd className="pfc-hecho-s sth-hecho-aviso">{h("kpiNoAutoCancel", { count: ok.contadores.seFacturaran })}</dd>
                  ) : null}
                </div>
                <div>
                  <dt className="pfc-hecho-k">{h("kpiConverted")}</dt>
                  <dd className="pfc-hecho-v">{intfmt(ok.contadores.convertidas)}</dd>
                  {ok.contadores.conProblemasDePago > 0 ? (
                    <dd className="pfc-hecho-s sth-hecho-aviso">{h("kpiPaymentIssues", { count: ok.contadores.conProblemasDePago })}</dd>
                  ) : null}
                </div>
                <div>
                  <dt className="pfc-hecho-k">{h("kpiNotConverted")}</dt>
                  <dd className="pfc-hecho-v">{intfmt(ok.contadores.sinPasarAPago)}</dd>
                  {ok.contadores.primerCobroFallido > 0 ? (
                    <dd className="pfc-hecho-s sth-hecho-aviso">{h("kpiFirstPaymentFailed", { count: ok.contadores.primerCobroFallido })}</dd>
                  ) : null}
                </div>
                <div>
                  <dt className="pfc-hecho-k">{h("kpiChurned")}</dt>
                  <dd className="pfc-hecho-v">{intfmt(ok.contadores.bajas)}</dd>
                  {ok.contadores.bajasTrasPagar > 0 ? (
                    <dd className="pfc-hecho-s">{h("kpiChurnedAfterPaying", { count: ok.contadores.bajasTrasPagar })}</dd>
                  ) : null}
                </div>
                <div>
                  <dt className="pfc-hecho-k">{h("kpiEnding")}</dt>
                  <dd className="pfc-hecho-v">{intfmt(ok.contadores.proximas)}</dd>
                  <dd className="pfc-hecho-s">{h("kpiEndingSub", { days: HISTORIAL.diasProximas })}</dd>
                </div>
              </dl>

              <div className="pfc-tarjeta sth-tarjeta">
                <div className="sth-cab">
                  <h3 className="sth-h">{h("tableTitle")}</h3>
                  {/* Una fila por suscripción: el número dice suscripciones, no empresas. */}
                  <span className="pfc-chip">{h("kpiSubscriptions", { count: ok.filas.length })}</span>
                </div>
                {/* Por debajo de 640 px de ancho propio, fichas; entre eso y 880 px, se desliza de lado en vez de
                    estrujar el estado (sus insignias partían las palabras con el raíl abierto). */}
                <DataTable
                  flat
                  narrow="stack"
                  minWidth="880px"
                  label={h("tableTitle")}
                  locale={locale}
                  sortLabel={t("panel.sortBy", { column: "{column}" })}
                  defaultSort={{ key: "activada", dir: "desc" }}
                  columns={[
                    { key: "empresa", label: h("colCompany"), lead: true, sortable: true, width: "25%" },
                    { key: "socio", label: h("colPartner"), sortable: true, width: "15%" },
                    { key: "estado", label: h("colStatus"), sortable: true, width: "22%" },
                    { key: "activada", label: h("colActivated"), nowrap: true, sortable: true },
                    { key: "gratis", label: h("colFreeUntil"), nowrap: true, sortable: true },
                    { key: "asientos", label: h("colSeats"), align: "end", mono: true, sortable: true },
                    { key: "stripe", label: h("colLink") },
                  ]}
                  rows={ok.filas.map((f) => {
                    const facturacion = [f.empresa, paisDe(f.pais)].filter(Boolean).join(" · ");
                    return {
                      id: f.id,
                      sort: {
                        empresa: (f.dominio ?? f.empresa ?? "").toLowerCase() || null,
                        socio: f.socio,
                        estado: ORDEN[f.estado],
                        activada: f.activadaEl,
                        gratis: f.estado === "cancelled_in_trial" ? f.terminadaEl : f.gratisHasta,
                        asientos: f.asientos,
                      },
                      quiet: [...(f.socio ? [] : ["socio"]), ...(f.asientos === null ? ["asientos"] : [])],
                      cells: {
                        empresa: (
                          <span className="sth-empresa">
                            <b className="sth-empresa-n">{nombreDe(f)}</b>
                            {f.dominio && f.empresa ? (
                              <span className="sth-empresa-d">{h("billingName", { name: facturacion })}</span>
                            ) : !f.dominio && f.empresa && f.pais ? (
                              <span className="sth-empresa-d">{paisDe(f.pais)}</span>
                            ) : null}
                            {f.correo ? <span className="sth-empresa-d">{f.correo}</span> : null}
                            {marcas(f)}
                          </span>
                        ),
                        socio: socioDe(f.socio, f.nombreDelSocio),
                        estado: estado(f, ok.generadoEn),
                        activada: fecha(f.activadaEl),
                        gratis: gratis(f),
                        asientos: f.asientos === null ? "—" : intfmt(f.asientos),
                        stripe: f.enlace ? (
                          <a className="pfc-enlace sth-stripe" href={f.enlace} target="_blank" rel="noopener noreferrer">
                            {h("openInStripe")}
                            <span className="sr-only"> {tn("newTab")}</span>
                            <IconoFuera />
                          </a>
                        ) : (
                          "—"
                        ),
                      },
                    };
                  })}
                  footer={
                    <p className="pfc-nota">
                      {h("readAt", { date: momento.format(new Date(ok.generadoEn)) })} {h("datesNote")}
                    </p>
                  }
                />
              </div>

              <div className="pfc-tarjeta sth-tarjeta">
                <div className="sth-cab">
                  <h3 className="sth-h">{h("byPartnerTitle")}</h3>
                </div>
                <p className="pfc-nota">{h("byPartnerIntro")}</p>
                <DataTable
                  flat
                  dense
                  narrow="stack"
                  label={h("byPartnerTitle")}
                  locale={locale}
                  columns={[
                    { key: "socio", label: h("colPartner"), lead: true, width: "28%" },
                    { key: "empresas", label: h("colCompanies"), align: "end", mono: true },
                    { key: "prueba", label: h("kpiTrial"), align: "end", mono: true },
                    { key: "convertidas", label: h("kpiConverted"), align: "end", mono: true },
                    { key: "sinPago", label: h("kpiNotConverted"), align: "end", mono: true },
                    { key: "bajas", label: h("kpiChurned"), align: "end", mono: true },
                  ]}
                  rows={ok.contadores.porSocio.map((g) => ({
                    id: g.socio ?? "—",
                    cells: {
                      socio: socioDe(g.socio, g.nombre),
                      empresas: intfmt(g.empresas),
                      prueba: intfmt(g.enPrueba),
                      convertidas: intfmt(g.convertidas),
                      sinPago: intfmt(g.sinPasarAPago),
                      bajas: intfmt(g.bajas),
                    },
                  }))}
                />
              </div>

              <div className="pfc-tarjeta sth-tarjeta">
                <div className="sth-cab">
                  <h3 className="sth-h">{h("endingTitle")}</h3>
                </div>
                {ok.proximas.length === 0 ? (
                  <p className="pfc-bandeja sth-vacio">{h("endingNone", { days: HISTORIAL.diasProximas })}</p>
                ) : (
                  <>
                    <p className="pfc-nota">{h("endingIntro", { days: HISTORIAL.diasProximas })}</p>
                    <ol className="sth-lista">
                      {ok.proximas.map((f) => (
                        <li key={f.id}>
                          <span className="sth-lista-q">
                            <b>{nombreDe(f)}</b>
                            <span className="sth-empresa-d">
                              {f.socio ? <span className="sth-codigo">{f.socio}</span> : null}
                              {f.socio ? " · " : null}
                              {fecha(f.gratisHasta)}
                            </span>
                          </span>
                          <span className="sth-lista-v">
                            <span className="sth-pronto">{h("endsIn", { days: diasHasta(f.gratisHasta ?? 0, ok.generadoEn) })}</span>
                            {salida(f)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </div>
            </>
          )}

          <Sesiones
            sesiones={ok.sesiones}
            empresasCompletas={ok.completo && ok.filas.length > 0}
            h={h}
            fecha={fecha}
            socioDe={socioDe}
            marcas={marcas}
            locale={locale}
          />
        </>
      )}
    </section>
  );
}

function Sesiones({
  sesiones,
  empresasCompletas,
  h,
  fecha,
  socioDe,
  marcas,
  locale,
}: {
  sesiones: SesionesDelHistorial;
  /** Las empresas de arriba están todas (sin tope): solo entonces se dice. */
  empresasCompletas: boolean;
  h: Traductor;
  fecha: (s: number | null) => string;
  socioDe: (socio: string | null, nombre: string | null) => ReactNode;
  marcas: (a: Marcas) => ReactNode;
  locale: string;
}) {
  return (
    <div className="pfc-tarjeta sth-tarjeta">
      <div className="sth-cab">
        <h3 className="sth-h">{h("sessionsTitle")}</h3>
        {sesiones.tipo === "ok" && sesiones.filas.length > 0 ? <span className="pfc-chip">{intfmt(sesiones.filas.length)}</span> : null}
      </div>
      <p className="pfc-nota">{h("sessionsIntro")}</p>
      {sesiones.tipo === "error" ? (
        <p className="pfc-bandeja sth-vacio sth-error" role="status">
          {h("sessionsError")}
          {empresasCompletas ? ` ${h("sessionsErrorCompanies")}` : null}
        </p>
      ) : (
        <>
          {sesiones.filas.length === 0 ? (
            <p className="pfc-bandeja sth-vacio">{h("sessionsNone")}</p>
          ) : (
            <DataTable
              flat
              narrow="stack"
              label={h("sessionsTitle")}
              locale={locale}
              columns={[
                { key: "empresa", label: h("colCompany"), lead: true, width: "40%" },
                { key: "socio", label: h("colPartner") },
                { key: "estado", label: h("colStatus") },
                { key: "creada", label: h("colStarted"), nowrap: true },
              ]}
              rows={sesiones.filas.map((s) => ({
                id: s.id,
                quiet: s.socio ? undefined : ["socio"],
                cells: {
                  empresa: (
                    <span className="sth-empresa">
                      <b className="sth-empresa-n">{s.dominio ?? s.correo ?? h("noName")}</b>
                      {s.dominio && s.correo ? <span className="sth-empresa-d">{s.correo}</span> : null}
                      {marcas(s)}
                    </span>
                  ),
                  socio: socioDe(s.socio, s.nombreDelSocio),
                  estado:
                    s.estado === "abierta" ? (
                      <Badge tone="info" dot size="sm">
                        {h("sessionOpen", { date: fecha(s.caducaEl) })}
                      </Badge>
                    ) : (
                      <Badge tone="neutral" dot size="sm">
                        {h("sessionExpired")}
                      </Badge>
                    ),
                  creada: fecha(s.creadaEl),
                },
              }))}
            />
          )}
          <p className="pfc-nota sth-cobertura">
            {sesiones.completo
              ? h("sessionsCoverage", { days: sesiones.dias })
              : h("sessionsCoverageCapped", { date: fecha(sesiones.desde) })}
          </p>
        </>
      )}
    </div>
  );
}
