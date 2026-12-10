import { puede } from "@/lib/org/permisos";

import type { ModalidadDePago, PasoResuelto, PlanDelTour } from "./tour-pasos";

/**
 * LO QUE DICE CADA PASO DE LA GUÍA — puro, sin React, para poder probarlo con
 * el catálogo de verdad (`tour-textos.test.ts`): por plan, por rol y por lo
 * que se ve, cada paso compone sus párrafos de claves de `app.tour.steps`.
 *
 * LAS REGLAS DE LOS TEXTOS (CEO, 10-12-2026, y las de siempre de la casa): de
 * tú; ciertos (cada afirmación sale del código: permisos de
 * `lib/org/permisos.ts`, topes de `LIMITES_MEDIR`, portal de
 * `scripts/provision-portal.mjs`, modalidades del Extracto); ninguna cifra que
 * parezca un resultado —las únicas cifras son los topes de Measure, que llegan
 * por parámetro—; y nunca «no pagues dos veces» ni nada parecido. Los nombres
 * de pantalla (entradas del raíl, perfiles, botones) llegan como parámetros
 * del MISMO catálogo que la pantalla: la guía no puede llamarlos de otra
 * manera.
 *
 * El `t` es el de `useTranslations("app.tour")` (así lo lee también
 * `messages/claves-usadas.test.ts`, que comprueba cada clave literal de aquí).
 */

/** Los nombres que la guía cita, del mismo catálogo que la pantalla (los pasa la barra). */
export type NombresDeLaGuia = {
  /** La entrada «Resumen» del raíl (el respaldo del titular y de la tarjeta de Measure). */
  overview: string;
  install: string;
  proof: string;
  yourBench: string;
  verify: string;
  extracto: string;
  team: string;
  maquinas: string;
  account: string;
  /** La píldora de la barra («Plan de pago», «Gratis»…). */
  pill: string;
  /** El nombre del plan («Pro», «Team», «Measure (gratis)»…). */
  plan: string;
  /** El botón de Cuenta que abre el portal de pago, sin su flecha. */
  manage: string;
  /** El estado «listo» de un hito de la puesta en marcha. */
  done: string;
  /** El título del carril hipotético de la tarjeta de Measure. */
  shadow: string;
  owner: string;
  admin: string;
  billing: string;
  member: string;
};

/** Lo que decide el texto: el plan, cómo se paga, el rol, los nombres y los topes. */
export type PropsDeLaGuia = {
  guia: PlanDelTour;
  modalidad: ModalidadDePago | null;
  rol: string | null;
  nombres: NombresDeLaGuia;
  /** Los topes de la licencia Measure (`LIMITES_MEDIR`). */
  limites: { seats: number; requests: number };
};

/** `t` de `useTranslations("app.tour")` (o `createTranslator` en los tests). */
export type Traductor = (clave: string, valores?: Record<string, string | number>) => string;
export type Texto = { titulo: string; parrafos: string[] };

/**
 * EL TEXTO DE CADA PASO, por plan, rol y variante. Un párrafo por clave, para
 * que cada idioma se traduzca frase a frase. Las claves van LITERALES:
 * `messages/claves-usadas.test.ts` las comprueba contra el catálogo.
 */
export function textoDelPaso(t: Traductor, paso: PasoResuelto, p: PropsDeLaGuia): Texto {
  const n = p.nombres;
  const pago = p.modalidad === "pro" || p.modalidad === "team";
  const gestiona = puede(p.rol, "gestionar_facturacion");
  const perfiles = { owner: n.owner, admin: n.admin, billing: n.billing };
  switch (paso.id) {
    case "welcome": {
      const controles = t("steps.welcome.controls", { next: t("next"), prev: t("prev"), open: t("open") });
      const cuerpo =
        p.guia === "pro" || p.guia === "team"
          ? t("steps.welcome.bodyPaid")
          : p.guia === "measure"
            ? t("steps.welcome.bodyMeasure")
            : p.guia === "sinPlan"
              ? t("steps.welcome.bodySinPlan")
              : t("steps.welcome.body");
      return { titulo: t("steps.welcome.title"), parrafos: [cuerpo, controles] };
    }
    case "plan":
      return {
        titulo: t("steps.plan.title", { plan: n.plan || n.pill }),
        parrafos: [
          paso.variante === "pill" ? t("steps.plan.wherePill", { pill: n.pill }) : t("steps.plan.whereAccount", { account: n.account }),
          p.modalidad === "pro"
            ? t("steps.plan.howPro")
            : p.modalidad === "team"
              ? t("steps.plan.howTeam")
              : t("steps.plan.howOther", { extracto: n.extracto }),
          t("steps.plan.paidMeasures"),
          gestiona ? t("steps.plan.manageYes", { account: n.account }) : t("steps.plan.manageNo", perfiles),
        ],
      };
    // Sobre la entrada «Resumen» (`overview`: el titular o la tarjeta no caben
    // junto a su explicación en esta ventana), el primer párrafo dice DÓNDE
    // está lo que se explica; el resto es igual de cierto en los dos casos.
    case "verdict":
      return {
        titulo: t("steps.verdict.title"),
        parrafos: [
          paso.variante === "overview" ? t("steps.verdict.bodyOverview", { overview: n.overview }) : t("steps.verdict.body"),
          t("steps.verdict.range"),
          t("steps.verdict.words"),
        ],
      };
    case "medir":
      return {
        titulo: t("steps.medir.title"),
        parrafos: [
          paso.variante === "overview" ? t("steps.medir.bodyOverview", { overview: n.overview }) : t("steps.medir.body"),
          t("steps.medir.shadow", { shadow: n.shadow }),
          t("steps.medir.free"),
        ],
      };
    case "setup":
      return {
        titulo: t("steps.setup.title"),
        parrafos: [
          paso.variante === "card"
            ? t("steps.setup.body")
            : paso.variante === "entryKeys"
              ? t("steps.setup.bodyEntryKeys", { install: n.install })
              : paso.variante === "entry"
                ? t("steps.setup.bodyEntry", { install: n.install })
                : t("steps.setup.bodyEntryView", { install: n.install, owner: n.owner, admin: n.admin }),
          t("steps.setup.signal", { done: n.done }),
        ],
      };
    case "proof":
      return {
        titulo: t("steps.proof.title"),
        parrafos: [
          t("steps.proof.intro", { proof: n.proof }),
          t("steps.proof.bench", { proof: n.proof }),
          t("steps.proof.yourBench", { yourBench: n.yourBench }),
          t("steps.proof.verify", { verify: n.verify }),
        ],
      };
    case "extracto":
      return {
        titulo: t("steps.extracto.title"),
        parrafos: [
          t("steps.extracto.body", { extracto: n.extracto }),
          pago ? t("steps.extracto.fixed", { plan: n.plan }) : t("steps.extracto.other"),
        ],
      };
    case "team":
      return {
        titulo: t("steps.team.title"),
        parrafos: [t("steps.team.body", { team: n.team, member: n.member, ...perfiles }), t("steps.team.seats")],
      };
    case "machines": {
      const parrafos = [t("steps.machines.body", { maquinas: n.maquinas })];
      if (p.guia === "measure") parrafos.push(t("steps.machines.measure", { seats: p.limites.seats }));
      else {
        if (paso.variante === "seats") parrafos.push(t("steps.machines.count", { maquinas: n.maquinas }));
        if (pago) parrafos.push(t("steps.machines.overage", { account: n.account }));
      }
      return { titulo: t("steps.machines.title"), parrafos };
    }
    case "billing":
      return {
        titulo: t("steps.billing.title"),
        parrafos: pago
          ? [t("steps.billing.body", { account: n.account, manage: n.manage }), t("steps.billing.portal"), t("steps.billing.cancel")]
          : [t("steps.billing.bodyOther", { account: n.account })],
      };
    case "upgrade": {
      const compra = puede(p.rol, "comprar")
        ? t("steps.upgrade.buyYes", { account: n.account })
        : t("steps.upgrade.buyNo", perfiles);
      if (p.guia === "measure") {
        return {
          titulo: t("steps.upgrade.titleMeasure"),
          parrafos: [t("steps.upgrade.limits", { seats: p.limites.seats, requests: p.limites.requests }), t("steps.upgrade.paid"), compra],
        };
      }
      // Sin organización aún, quien activa Measure la crea: puede.
      const activa = p.rol === null || puede(p.rol, "descargar_licencia");
      return {
        titulo: t("steps.upgrade.titleSinPlan"),
        parrafos: [
          t("steps.upgrade.none"),
          activa
            ? t("steps.upgrade.measureYes", { install: n.install, seats: p.limites.seats, requests: p.limites.requests })
            : t("steps.upgrade.measureNo", { owner: n.owner, admin: n.admin, seats: p.limites.seats, requests: p.limites.requests }),
          t("steps.upgrade.paid"),
          p.rol === null ? t("steps.upgrade.buyYes", { account: n.account }) : compra,
        ],
      };
    }
    case "account":
      return { titulo: t("steps.account.title"), parrafos: [t("steps.account.body")] };
    case "finish":
      return {
        titulo: t("steps.finish.title"),
        parrafos: p.guia === "base" ? [t("steps.finish.body")] : [t("steps.finish.body"), t("steps.finish.planChange")],
      };
  }
}

