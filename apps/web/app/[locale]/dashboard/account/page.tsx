import { getTranslations } from "next-intl/server";

import { AccountTabs } from "@/app/components/app/AccountTabs";
import { CabeceraDePagina } from "@/app/components/app/CabeceraDePagina";
import { cuentaCompartidaConLaSuite } from "@/lib/auth/cuenta-compartida";
import { periodoElegidoDe } from "@/lib/billing/planes";
import { loadDashboard } from "../load";
import { AccountPlanStrip } from "../components/AccountPlanStrip";
import { BillingStateBanner } from "../components/BillingStateBanner";
import { CheckoutBanner } from "../components/CheckoutBanner";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "dashboard" });
  return { title: t("account.metaTitle") };
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string; period?: string | string[] }>;
}) {
  const t = await getTranslations("dashboard");
  const { user, ctx, asientos } = await loadDashboard();
  // `checkout.session.create` manda a esta página con `?checkout=success` o
  // `?checkout=cancelled` desde el principio, y hasta ahora no lo leía nadie.
  const { checkout, period } = await searchParams;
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
  return (
    <>
      <AccountTabs role={ctx.role} />
      {/* «Una sola cuenta para toda la suite» solo mientras lo sea (BVSALA_CUENTA_PROPIA). */}
      <CabeceraDePagina
        rotulo={t("account.eyebrow")}
        titulo={t("account.title")}
        entradilla={cuentaCompartidaConLaSuite() ? t("account.intro") : undefined}
      />
      {resultado ? <CheckoutBanner resultado={resultado} activo={activo} /> : null}
      {/* El estado real del cobro, ANTES de la tarjeta del plan: si la tarjeta
          no pasa, eso es lo primero que hay que leer, no el precio. */}
      <BillingStateBanner ctx={ctx} />
      <AccountPlanStrip
        email={user?.email ?? "you@bivelio.com"}
        ctx={ctx}
        asientos={asientos}
        ocultarCompra={activacionPendiente}
        periodo={periodo}
      />
      {/* El equipo tiene página propia desde el 22-09 (/dashboard/team, en la
          pestaña de arriba y en el raíl): aquí se queda lo que se paga. */}
    </>
  );
}
