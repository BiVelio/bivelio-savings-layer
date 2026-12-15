import { getLocale, getTranslations } from "next-intl/server";

import { AccountTabs } from "@/app/components/app/AccountTabs";
import { CabeceraDePagina } from "@/app/components/app/CabeceraDePagina";
import { periodoElegidoDe } from "@/lib/billing/planes";
import { terminosDeLaRenovacion } from "@/lib/legal/precios-publicados";
import { tarifasDeLosPlanes } from "@/lib/stripe/pricing";
import {
  STARTUPS,
  estadoDelValeEnCuenta,
  finDelAnoGratis,
  programaAprovisionado,
  startupsEncendido,
} from "@/lib/billing/startups";
import { idDelVale, valeAnuladoEnLaConsola } from "@/lib/startups/anulacion";
import { alertar } from "@/lib/observabilidad/alerta";
import { loadDashboard } from "../load";
import { AccountPlanStrip } from "../components/AccountPlanStrip";
import { BillingStateBanner } from "../components/BillingStateBanner";
import { CheckoutBanner } from "../components/CheckoutBanner";
import { StartupsActivacion, type EstadoDeLaTarjeta } from "../components/StartupsActivacion";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "dashboard" });
  return { title: t("account.metaTitle") };
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{
    checkout?: string;
    period?: string | string[];
    vale?: string | string[];
    programa?: string | string[];
  }>;
}) {
  const t = await getTranslations("dashboard");
  const { user, ctx, asientos, orgFallo } = await loadDashboard();
  // NO SE HA PODIDO LEER EL PLAN (15-12-2026): la organización no se resolvió
  // (`orgFallo`) o una de las lecturas del contexto falló de verdad
  // (`ctx.lecturaFallida`, dashboard/data.ts). Antes las dos se pintaban como
  // «sin plan», con los botones de compra a la vista de quien ya paga. Ahora la
  // tarjeta lo dice y no ofrece pagar.
  const planIlegible = orgFallo || ctx.lecturaFallida === true;
  // `checkout.session.create` manda a esta página con `?checkout=success` o
  // `?checkout=cancelled` desde el principio, y hasta ahora no lo leía nadie.
  const { checkout, period, vale, programa } = await searchParams;
  // El periodo elegido en /pricing («Anual» o «Mensual»), que llega desde el
  // alta con el plan (`?plan=…&period=yearly`): su botón de pago va primero y
  // como principal. Cualquier otro valor, o ninguno, deja la tarjeta como siempre.
  const periodo = periodoElegidoDe(period);
  const resultado = checkout === "success" || checkout === "cancelled" ? checkout : null;
  const plan = ctx.org?.plan;
  const activo = plan === "pro" || plan === "enterprise";
  // Ha pagado y el webhook aún no ha aterrizado: NO se le vuelven a ofrecer los
  // botones de compra, que es como se acababa pagando dos veces.
  const activacionPendiente = resultado === "success" && !activo;
  // UNTWICE FOR STARTUPS (lib/billing/startups.ts). Encendido, el enlace
  // personal enseña el botón de activar (o por qué no se puede) y el vale sale
  // de la barra de direcciones al montar la tarjeta. Quien vuelve de Stripe sin
  // activar (`?checkout=cancelled&programa=startups`, sin el vale) recibe la
  // pista de volver a abrir el enlace del correo. Con el programa APAGADO y un
  // `?vale=` en la URL (15-12-2026): «este enlace ya no está activo;
  // escríbenos» (`cerrado`), en vez de no decir nada — antes la página lo
  // ignoraba y quien abría su enlace no veía ni el botón ni el porqué.
  let startups: { estado: EstadoDeLaTarjeta; vale: string | null } | null = null;
  const valeCrudo = Array.isArray(vale) ? vale[0] : vale;
  if (!startupsEncendido()) {
    if (typeof valeCrudo === "string") startups = { estado: "cerrado", vale: null };
  } else {
    if (typeof valeCrudo === "string") {
      let estado = estadoDelValeEnCuenta({
        vale: valeCrudo,
        email: user?.email ?? null,
        ahora: Date.now(),
        estadoDeLaSuscripcion: ctx.subscription?.status ?? null,
        planActivo: activo,
        // Solo el propietario activa (el checkout aplica la misma regla). Sin
        // organización todavía, la crea la activación con él de propietario.
        esPropietario: ctx.role == null || ctx.role === "owner",
      });
      // Sin poder leer el plan, no se sabe si ya tiene uno: no se ofrece activar.
      if (estado === "listo" && planIlegible) estado = "no_disponible";
      // Un vale de la consola de startups que ya no es el vigente de su
      // invitación (reenviado o revocado): no se ofrece un botón que el
      // checkout rechazaría. Los vales de los enlaces a mano ni lo miran.
      if (estado === "listo") {
        const valeId = idDelVale(valeCrudo);
        try {
          if (valeId && (await valeAnuladoEnLaConsola(valeId))) estado = "anulado";
        } catch (err) {
          // NO SE TRAGA (15-12-2026): la persona ve «ahora mismo no se puede
          // activar», y el operador ahora también se entera. Sin el vale ni el
          // correo en el registro: solo qué falló.
          estado = "no_disponible";
          const motivo = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
          console.error("[cuenta/startups] no se pudo comprobar el vale en la consola:", motivo);
          await alertar({
            nivel: "critico",
            asunto: "UnTwice for Startups: la Cuenta no pudo comprobar un vale (la base no contesta); nadie puede activar su año gratis",
            detalle: { pagina: "/dashboard/account", motivo },
            limite: { clave: "cuenta:vale-consola" },
          });
        }
      }
      startups = { estado, vale: estado === "listo" ? valeCrudo : null };
    } else if (resultado === "cancelled" && programa === STARTUPS.programa && !activo) {
      startups = { estado: "cancelado", vale: null };
    }
  }
  // De vuelta de la activación del año gratis (`&programa=startups` en la
  // `success_url`): «activando tu año gratis», no «confirmando tu pago».
  const anoGratis = programa === STARTUPS.programa && programaAprovisionado();
  // La fecha, formateada en el servidor (como el precio): la misma que pedirá
  // el checkout si se activa hoy.
  const idioma = await getLocale();
  const finDelAno = startups
    ? new Intl.DateTimeFormat(idioma, { dateStyle: "long", timeZone: "UTC" }).format(
        new Date(finDelAnoGratis(Date.now()) * 1000),
      )
    : "";
  // EL AÑO GRATIS PIDE TARJETA Y SE RENUEVA SOLO (12-12-2026): la tarjeta y la
  // vuelta de Stripe dicen lo que se paga hoy y a qué precio se renueva, con
  // las cifras de los Prices de Team (o su respaldo), formateadas aquí. Solo se
  // leen cuando hay algo del programa que pintar.
  const renovacion =
    startups || (resultado === "success" && anoGratis) ? terminosDeLaRenovacion(idioma, await tarifasDeLosPlanes()) : null;
  return (
    <>
      <AccountTabs role={ctx.role} />
      {/* Sin entradilla: la que había («Una sola cuenta para toda la suite de
          BiVelio») se retiró el 11-12-2026; esta página no habla de otros productos. */}
      <CabeceraDePagina rotulo={t("account.eyebrow")} titulo={t("account.title")} />
      {resultado ? (
        <CheckoutBanner
          resultado={resultado}
          activo={activo}
          anoGratis={anoGratis}
          hoy={renovacion?.hoy ?? ""}
        />
      ) : null}
      {/* El estado real del cobro, ANTES de la tarjeta del plan: si la tarjeta
          no pasa, eso es lo primero que hay que leer, no el precio. */}
      <BillingStateBanner ctx={ctx} />
      {startups && renovacion ? (
        <StartupsActivacion
          estado={startups.estado}
          vale={startups.vale}
          fin={finDelAno}
          asientos={STARTUPS.asientos}
          renovacion={renovacion}
          avisos={STARTUPS.diasDeAviso}
        />
      ) : null}
      {/* Con el año gratis listo para activarse, los botones de pago se apartan:
          a quien trae el enlace no se le ofrece pagar Team con otra oferta. */}
      <AccountPlanStrip
        email={user?.email ?? "you@bivelio.com"}
        ctx={ctx}
        asientos={asientos}
        ocultarCompra={activacionPendiente}
        sinBotonesDeCompra={startups?.estado === "listo"}
        periodo={periodo}
        lecturaFallida={planIlegible}
      />
      {/* El equipo tiene página propia desde el 22-09 (/dashboard/team, en la
          pestaña de arriba y en el raíl): aquí se queda lo que se paga. */}
    </>
  );
}
