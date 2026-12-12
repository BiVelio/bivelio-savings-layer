import { getTranslations } from "next-intl/server";

import { CabeceraDePagina } from "@/app/components/app/CabeceraDePagina";
import { SectionTabs } from "@/app/components/app/SectionTabs";
import { Link } from "@/i18n/navigation";

/** Las cuatro páginas de la consola, en el orden de las pestañas. */
export const PAGINAS_DE_LA_CONSOLA = [
  { href: "/dashboard/startups/consola/invitaciones", clave: "tabs.invitations" },
  { href: "/dashboard/startups/consola/solicitudes", clave: "tabs.applications" },
  { href: "/dashboard/startups/consola/comunidades", clave: "tabs.communities" },
  { href: "/dashboard/startups/consola/actividad", clave: "tabs.activity" },
] as const;

/**
 * La cabecera y las pestañas de la consola de startups (Invitaciones ·
 * Solicitudes · Comunidades · Actividad), con un enlace a la página de los
 * enlaces a mano (/dashboard/startups), que sigue como estaba.
 */
export async function CabeceraDeLaConsola({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "startupsConsola" });
  return (
    <>
      <CabeceraDePagina
        rotulo={t("eyebrow")}
        titulo={t("title")}
        entradilla={t("intro")}
        aside={
          <Link href="/dashboard/startups" className="btn btn-ghost btn-sm">
            {t("manual")}
          </Link>
        }
      />
      <SectionTabs tabs={PAGINAS_DE_LA_CONSOLA.map((p) => ({ href: p.href, label: t(p.clave) }))} />
    </>
  );
}
