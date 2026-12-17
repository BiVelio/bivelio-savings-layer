import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { pistaDeLaClave, recargarTrasLaClave } from "./pista-de-la-clave";

/**
 * «Get your license key →» (paso 1 de /dashboard/install) entrega lo que devuelve
 * /api/license/current: la licencia más nueva sin revocar, también la gratuita
 * Measure. Debajo, una pista: a la Measure no se le dice que se pegue en
 * `licenseKey` (con `licenseServerUrl`, 72 h sin respuesta de savings.bivelio.com
 * pararían la capa, y Measure no gana nada con ella). El botón solo pinta su
 * estado inicial en `renderToString`, así que la elección se prueba aquí.
 */

const leer = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("la pista bajo la clave del paso 1", () => {
  it("una licencia Measure en una organización que no paga → la pista de Measure", () => {
    expect(pistaDeLaClave("measure", "solo-medir")).toBe("measure");
    expect(pistaDeLaClave("measure", "sin-licencia")).toBe("measure");
    // Sin dato del plan (lectura fallida): la clave sigue siendo una Measure.
    expect(pistaDeLaClave("measure", undefined)).toBe("measure");
  });

  it("una organización que ya paga, con su Measure antigua mientras se emite la de pago → la pista de pago", () => {
    // «This organization is on Measure now» sería falso; el panel le enseña la receta de pago.
    expect(pistaDeLaClave("measure", "de-pago")).toBe("pago");
  });

  it("una licencia de pago, o la del alta interna (sin plan en la respuesta) → la pista de pago", () => {
    for (const plan of ["pro", "team", "enterprise", null, undefined]) {
      for (const medir of ["de-pago", "solo-medir", "sin-licencia", undefined] as const) {
        expect(pistaDeLaClave(plan, medir), `${plan} ${medir}`).toBe("pago");
      }
    }
  });

  it("el botón decide con esta función y el panel le pasa el plan de la organización", () => {
    const boton = leer("./components/TrialKeyButton.tsx");
    expect(boton).toContain('pistaDeLaClave(planDeLaClave, medir) === "measure"');
    expect(boton).toContain('t("measurePlan.keyHint")');
    expect(boton).toContain("setPlanDeLaClave(json.plan ?? null)");
    expect(leer("./components/InstallLicensePanel.tsx")).toContain("medir={ctx.medir}");
  });
});

/**
 * 17-12-2026 · Con la suscripción en `incomplete` o el webhook sin llegar, el panel
 * se pinta como si no pagara (receta sin `licenseKey`). Si el pagador recoge
 * después su clave de pago sin recargar, el botón vuelve a pedir la página para
 * que la receta y las notas sean las de pago, como ya hace MeasureClaimButton.
 */
describe("tras recibir la clave, el botón recarga la página salvo con una Measure", () => {
  it("una clave de pago, o la del alta interna sin plan en la respuesta → recarga", () => {
    for (const plan of ["pro", "team", "enterprise", null, undefined]) {
      expect(recargarTrasLaClave(plan), String(plan)).toBe(true);
    }
  });

  it("una Measure → no recarga (la página ya se pinta sin licencia de pago)", () => {
    expect(recargarTrasLaClave("measure")).toBe(false);
  });

  it("el botón la usa en las dos vías (licencia actual y alta interna) y llama a router.refresh()", () => {
    const boton = leer("./components/TrialKeyButton.tsx");
    expect(boton).toContain('import { useRouter } from "next/navigation";');
    expect(boton.split("if (recargarTrasLaClave(json.plan)) router.refresh();").length - 1).toBe(2);
  });
});
