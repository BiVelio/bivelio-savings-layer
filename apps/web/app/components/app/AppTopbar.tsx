import { getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";

import { AccountIcon, MachinesIcon, SignOutIcon, TeamIcon } from "@/app/components/icons";
import { LocaleSwitcher } from "@/app/components/LocaleSwitcher";
import { UnTwiceLogo } from "@/app/components/UnTwiceLogo";
import { getSidebarState } from "@/lib/dashboard/sidebar-state";
import { LIMITES_MEDIR } from "@/lib/license/medir-publico";
import { puede } from "@/lib/org/permisos";

import { CuentaMenu } from "./CuentaMenu";
import { destinoDelHito } from "./setup-destinos";
import { TourGuide } from "./TourGuide";
import type { ModalidadDePago, PlanDelTour } from "./tour-pasos";

/**
 * Barra superior del panel — misma altura, fondo translúcido y hairline que
 * la cabecera de bivelio.com y que la del panel de privacy, con la cuenta a la
 * derecha: nombre de la organización, plan, correo (que ES el enlace a
 * Cuenta), idioma y cerrar sesión. Lleva el logotipo de UnTwice, como el
 * NavBar público (solo el dibujo de la ruta en móvil) — nivel 3 de la familia
 * UnTwice, 09-12-2026; antes, el logo de Savings.
 *
 * REDISEÑO 2026-11 (gramática «App Shell Flat»): la organización y el plan
 * pasan a la IZQUIERDA, junto a la marca, como contexto («Savings / Acme ·
 * Pro»); la derecha queda para las acciones — «Ver tour», la cuenta, el idioma
 * y salir. En estrecho el correo se queda en su inicial y «Ver tour» y «Salir»
 * en su icono, sin perder el nombre accesible (el texto se recorta, no se
 * quita). La semántica no cambia: sin organización LEÍDA no hay nombre ni
 * píldora de plan.
 *
 * «ESPECTACULAR» 2026-11: la cuenta deja de ser un correo suelto y un botón de
 * salir y pasa a ser el Profile Menu de affectUI (`CuentaMenu`). La tarjeta
 * dice lo que el panel ya sabe —organización, correo, rol y plan— y enlaza a
 * lo que existe: Cuenta, Equipo (solo si el rol puede gestionarlo) y Máquinas,
 * con las mismas lecturas del raíl a la derecha. Su última fila de datos es la
 * puesta en marcha MEDIDA (la que en móvil el raíl esconde) y salir sigue
 * siendo un POST a /auth/signout. El idioma se queda fuera, con su propio
 * diálogo. Nada de esto se inventa: sin lectura, la fila sale sin cifra, y sin
 * rol legible no hay etiqueta de rol.
 */
export async function AppTopbar({
  email,
  plan,
  orgName,
  role,
  guia = "base",
  modalidad = null,
  ambito = null,
}: {
  email: string;
  /** El plan de la organización, o `null` cuando NO SE LEYÓ o el cobro sigue
   *  en curso (`planDeLaBarra`) — que no es lo mismo que «el gratuito». La píldora se omite entonces, igual que el
   *  nombre: pintar un plan a través de una lectura fallida es cómo se le dice
   *  a un cliente que paga, en todas las pantallas, que no paga. */
  plan: string | null;
  /** La organización de quien mira. Vacío cuando no se pudo leer. */
  orgName: string;
  /** El rol de quien mira, o nada cuando no se leyó. Decide si se ofrece Equipo. */
  role?: string | null;
  /** La guía del panel que le toca (`dashboard/guia-del-tour.ts`). Sin ella,
   *  la `base`, que no nombra ningún plan. */
  guia?: PlanDelTour;
  /** En los planes de pago, cómo se paga (Pro, Team u otro). */
  modalidad?: ModalidadDePago | null;
  /** El resumen del id de usuario para la marca de «vista» de la guía. */
  ambito?: string | null;
}) {
  const t = await getTranslations("nav");
  const a = await getTranslations("app.topbar");
  const sb = await getTranslations("app.sidebar");
  const su = await getTranslations("app.setup");
  const eq = await getTranslations("dashboard.equipo");
  const ps = await getTranslations("dashboard.accountPlanStrip");
  const mp = await getTranslations("dashboard.measurePlan");
  const state = email ? await getSidebarState() : null;
  // El nombre del plan sale del catálogo, no del enum crudo; `has()` cubre un
  // plan añadido al esquema antes de que el texto lo alcance.
  const planLabel = plan && a.has(`plan.${plan}` as never) ? a(`plan.${plan}` as never) : plan;
  const rolKey = role ? `rol${role.charAt(0).toUpperCase()}${role.slice(1)}` : "";
  const rolLabel = rolKey && eq.has(rolKey as never) ? eq(rolKey as never) : null;
  const progress = state?.progress && state.progress.readable ? state.progress : null;
  const siguiente = progress?.steps.find((s) => s.status === "current");
  // Los nombres que la guía cita, del MISMO catálogo que el raíl, la píldora y
  // Cuenta: la guía no puede llamar a una entrada, a un plan o a un botón de
  // otra manera que la pantalla (el oficio de la guía de Shield). La flecha de
  // los botones de Cuenta («Gestionar plan →») no se cita.
  const sinFlecha = (texto: string) => texto.replace(/\s*[→›»]\s*$/u, "");
  const nombreDelPlan =
    guia === "team"
      ? ps("planTeam")
      : guia === "pro" && modalidad === "pro"
        ? ps("planPro")
        : guia === "measure"
          ? mp("planLabel")
          : (planLabel ?? "");
  const nombres = {
    overview: sb("overview"),
    install: sb("install"),
    proof: sb("proof"),
    yourBench: sb("yourBench"),
    verify: sb("verify"),
    extracto: sb("extracto"),
    team: sb("team"),
    maquinas: sb("maquinas"),
    account: sb("account"),
    pill: planLabel ?? "",
    plan: nombreDelPlan,
    manage: sinFlecha(ps("managePlan")),
    done: su("status.done"),
    shadow: mp("card.shadowTitle"),
    owner: eq("rolOwner"),
    admin: eq("rolAdmin"),
    billing: eq("rolBilling"),
    member: eq("rolMember"),
  };
  return (
    <header className="app-topbar" data-tour="topbar">
      <Link href="/dashboard" className="brand app-brand" aria-label={a("brandAria")}>
        {/* The UnTwice lockup (level 3, 09-12-2026; it was the Savings logo).
            Text and inline SVG: the link carries the accessible name. On a
            narrow phone only the route mark stays, as the «S» did
            (`.app-brand` in dashboard/untwice-panel.css). */}
        <UnTwiceLogo id="panel" />
      </Link>
      {orgName || planLabel ? (
        // `data-tour="plan"`: el paso de la guía que cuenta tu plan (en los de
        // pago). A ≤520 px la barra esconde nombre y píldora, y la guía usa
        // «Cuenta» en su lugar (`tour-pasos.ts`).
        <div className="app-ctx" data-tour="plan">
          <span className="app-ctx-sep" aria-hidden>
            /
          </span>
          {orgName ? (
            <span className="app-org" title={a("orgLabel", { org: orgName })}>
              {orgName}
            </span>
          ) : null}
          {planLabel ? <span className="app-plan">{planLabel}</span> : null}
        </div>
      ) : null}
      <div className="app-spacer" />
      <div className="app-account">
        <TourGuide
          guia={guia}
          modalidad={modalidad}
          rol={role ?? null}
          ambito={ambito}
          nombres={nombres}
          limites={{ seats: LIMITES_MEDIR.asientos, requests: LIMITES_MEDIR.peticionesDiarias }}
        />
        <LocaleSwitcher />
        {email ? (
          <CuentaMenu
            triggerLabel={a("accountLink", { email })}
            menuLabel={a("menuLabel")}
            name={orgName}
            email={email}
            tags={[
              ...(rolLabel ? [{ id: "rol", label: rolLabel }] : []),
              ...(planLabel ? [{ id: "plan", label: planLabel, tone: "brand" as const }] : []),
            ]}
            items={[
              { id: "account", label: sb("account"), href: "/dashboard/account", icon: <AccountIcon /> },
              ...(puede(role, "gestionar_miembros")
                ? [
                    {
                      id: "team",
                      label: sb("team"),
                      href: "/dashboard/team",
                      icon: <TeamIcon />,
                      badge: typeof state?.members === "number" ? su("badge.members", { n: state.members }) : undefined,
                    },
                  ]
                : []),
              {
                id: "machines",
                label: sb("maquinas"),
                href: "/dashboard#maquinas",
                icon: <MachinesIcon />,
                badge: state?.seats ? su("badge.seats", { used: state.seats.used, seats: state.seats.seats }) : undefined,
              },
            ]}
            setup={
              progress
                ? {
                    title: su("title"),
                    countLabel: su("count", { done: progress.done, total: progress.total }),
                    done: progress.done,
                    total: progress.total,
                    nextHint: a("setupNext"),
                    next: siguiente?.label,
                    href: siguiente ? destinoDelHito(siguiente.id) : undefined,
                  }
                : undefined
            }
            signOut={{ label: t("signOut"), icon: <SignOutIcon /> }}
          />
        ) : (
          // Sin correo no hay menú que abrir, pero SALIR NO PUEDE FALTAR: una
          // sesión cuyo correo no se leyó se quedaba sin forma de cerrarse. El
          // mismo POST a /auth/signout, como botón suelto.
          <form action="/auth/signout" method="post" className="app-signout-form">
            <button className="app-signout-solo" type="submit">
              <SignOutIcon />
              <span>{t("signOut")}</span>
            </button>
          </form>
        )}
      </div>
    </header>
  );
}
