import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

// Las piezas de affectUI que el panel comparte con las páginas de acceso
// (campo de texto, invitación, indicador de espera…): la portada no las carga.
// Delante de las del panel, donde estaban cuando vivían en la hoja pública
// (así lo pinta `next dev`; en producción Next la emite detrás de panel.css).
// Ninguna empata con una regla de panel.css, así que el orden en que Next
// emita las tres no decide nada (ver la cabecera de affectui-acceso.css).
import "@/vendor/affectui/affectui-acceso.css";
// Las reglas propias que solo casan en el panel, fuera de globals.css para que
// la portada no las descargue (ver la cabecera de panel.css). ANTES que la de
// affectUI del panel: en producción Next emite las dos hojas en ese orden
// importe quien importe primero, y así `next dev` pinta la misma cascada.
import "./panel.css";
// Las hojas de affectUI que solo usa el panel (tablas, diálogos, gráficas…):
// el sitio público no las carga. Se importan AQUÍ, en el layout, y no en cada
// componente — ver la cabecera de vendor/affectui/affectui.css.
import "@/vendor/affectui/affectui-panel.css";
// The UnTwice look of the dashboard (level 3 of the family, 09-12-2026): paint
// only, every rule under `.utp`, the class this layout puts on the shell. Last
// on purpose, but it does not rely on the order Next emits the sheets in: its
// selectors are more specific than the ones they repaint (see its header).
import "./untwice-panel.css";

import { AjustesCookies } from "@/app/components/AjustesCookies";
import { AppSidebar } from "@/app/components/app/AppSidebar";
import { AppTopbar } from "@/app/components/app/AppTopbar";
import { EscenaDelCastillo } from "@/app/components/EscenaDelCastillo";
import { SoloEnApp } from "@/app/components/SoloEnApp";
import { Notice } from "@/app/components/ui";
import { ID_DEL_CONTENIDO, SkipLink } from "@/app/components/SkipLink";
import { MensajesCliente } from "@/i18n/MensajesCliente";
import { destinoDeLaPeticion } from "@/lib/auth/destino";
import { HostDelServidor } from "@/lib/hosts/HostDelServidor";
import { hostDe } from "@/lib/hosts/reglas";
import { enPausa } from "@/lib/mudanza/pausa";
import { preciosSinComision } from "@/lib/stripe/env";
import { startupsEnElRail } from "@/lib/startups/consola";
import { authConfigured } from "@/lib/supabase/env";
import { distintivoDeStartups } from "./distintivo-de-startups";
import { ambitoDelTour, guiaDelTour } from "./guia-del-tour";
import { loadDashboard } from "./load";
import { planDeLaBarra } from "./plan-de-pago";

export const dynamic = "force-dynamic";

// Todo /dashboard/* queda fuera del índice desde el propio shell, así que ninguna
// pantalla nueva bajo esta rama puede olvidarse de declararlo. Va aquí y no en el
// layout raíz a propósito: la landing SÍ debe indexarse.
export const metadata = { robots: { index: false, follow: false } };

/**
 * La cáscara del panel: barra superior pegajosa + raíl izquierdo + contenido,
 * envolviendo toda ruta /dashboard/*. Es la MISMA cáscara que el panel de
 * privacy (`(app)/layout.tsx` allí): misma barra, mismo raíl de 288px, mismas
 * cifras a la derecha. Único guardián de sesión — un token caducado rebota por
 * /auth/refresh (un Route Handler que sí puede reescribir cookies), nunca un
 * bucle de redirecciones.
 *
 * LO QUE SE LE PASA AL RAÍL ES EL ROL, Y NUNCA EL PLAN: mientras el plan no
 * esté a mano en `AppSidebar`, nadie puede filtrar entradas por él, y filtrar
 * por plan es esconderle el extracto a quien tiene la tarjeta rechazada. La
 * píldora de la barra superior es la única que lo nombra.
 */
export default async function DashboardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const { user, ctx, orgId, orgFallo } = await loadDashboard();
  if (authConfigured && !user) {
    // El `next` es la URL pedida, con su consulta (cabecera del middleware, ver
    // lib/auth/destino.ts). Lo arregló #277 y lo perdió #307 al reescribir la
    // cáscara: con `/dashboard` a secas, el enlace del README y del error del
    // SDK a /dashboard/install, y el de compra con ?codigo=, aterrizaban tras
    // el acceso en la portada del panel. Sin este bloque no hay test que lo
    // cace: `destino.test.ts` prueba la función, no que la cáscara la use —
    // por eso `layout.test.ts` ahora lee este fichero.
    const destino = destinoDeLaPeticion(await headers());
    redirect(`/auth/refresh?next=${encodeURIComponent(destino)}`);
  }
  const tp = await getTranslations({ locale, namespace: "landing.footer" });
  // El host de esta petición, para que el primer HTML del panel ya pinte los
  // enlaces de su host (lib/hosts/HostDelServidor.tsx): en app.untwice.com,
  // las condiciones junto al botón de pagar salen ya en otra pestaña (AUTH-M1),
  // sin esperar a que hidrate. El panel ya es dinámico: no cuesta nada.
  const host = hostDe((await headers()).get("host"));
  // La guía del panel, por plan (`guia-del-tour.ts`): de la misma lectura que
  // la píldora, y con su marca de «vista» por persona (un resumen del id). Los
  // mismos Prices para las dos: Pro y Team se distinguen por el de la
  // suscripción (`plan-de-pago.ts`).
  const precios = preciosSinComision();
  const { guia, modalidad } = guiaDelTour({ conSesion: Boolean(user), ctx, orgFallo }, precios);

  return (
    // Los componentes cliente del panel piden su parte del catálogo (`panel`):
    // el proveedor anidado SUSTITUYE al del sitio, que solo lleva la barra.
    <MensajesCliente tramo="panel" locale={locale}>
      <HostDelServidor host={host}>
        <div className="app utp">
          {/* Primer foco del panel: salta la barra y el raíl hasta el <main>. */}
          <SkipLink />
          {/* `null` cuando no hay organización LEÍDA o el cobro sigue en curso: la
              píldora se omite en vez de nombrar el plan más barato a través de una
              lectura que falló o de una compra que aún no ha terminado. De pago,
              «Pro» o «Team» por el Price de la suscripción, o «Plan de pago» si
              no se puede afirmar cuál. A las organizaciones de UnTwice for
              Startups, el distintivo del programa en su lugar (mismo plan,
              con el sello y la ventana para compartir la insignia). */}
          <AppTopbar
            email={user?.email ?? ""}
            plan={planDeLaBarra(ctx, precios)}
            orgName={ctx.org?.name ?? ""}
            role={ctx.role}
            guia={guia}
            modalidad={modalidad}
            ambito={ambitoDelTour(user?.id)}
            startups={distintivoDeStartups(ctx, orgId, precios)}
          />
          <div className="app-body">
            {/* La sección «UnTwice for Startups», solo para el emisor (en el
                servidor, con las puertas de sus páginas: para los demás no
                existe ni en el HTML ni en la carga RSC). */}
            <AppSidebar role={ctx.role} unknownOrg={orgFallo} startups={startupsEnElRail(user)} />
            <main className="app-main" id={ID_DEL_CONTENIDO} tabIndex={-1}>
              {/* El cielo cian de la Firma de campaña: un degradado de un
                  elemento vacío arriba a la derecha del contenido, detrás de
                  todo (`.pfc-cielo` en panel.css). No es candidato a LCP. */}
              <div className="cielo pfc-cielo" aria-hidden />
              {/* Level 3: the castle plate, veiled, behind the top of the
                  content. Desktop only and after `load`, first painted
                  transparent (EscenaDelCastillo.tsx): never an LCP candidate. */}
              <div className="utp-escena" aria-hidden>
                <EscenaDelCastillo lado />
              </div>
              <div className="app-inner">
                {/* Escrituras en pausa (lib/mudanza/pausa.ts): el panel se lee,
                    pero ningún botón guarda. Se dice una vez, arriba. */}
                {enPausa() ? (
                  <Notice tono="info" role="status">
                    <p>{(await getTranslations({ locale, namespace: "mantenimiento" }))("panel")}</p>
                  </Notice>
                ) : null}
                {children}
              </div>
              {/* «Ajustes de cookies» al pie, solo en app.untwice.com (auditoría
                  del 10-12, ADS-M1): allí la elección de cookies es de ese host y
                  el pie de las páginas públicas, con el suyo, vive en otro. Es lo
                  que promete /privacy («al pie de la página»). En los demás hosts
                  ni se ve ni ocupa sitio (SoloEnApp). Abre el aviso bajo la
                  cabecera, el del layout. */}
              <SoloEnApp etiqueta="footer" className="app-pie-cookies">
                <AjustesCookies className="app-ajustes-cookies" texto={tp("cookieSettings")} />
              </SoloEnApp>
            </main>
          </div>
        </div>
      </HostDelServidor>
    </MensajesCliente>
  );
}
