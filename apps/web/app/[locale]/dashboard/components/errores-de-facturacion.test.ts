import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ERRORES_DE_FACTURACION, claveDelErrorDeFacturacion } from "./errores-de-facturacion";

/**
 * LOS ERRORES DE LAS RUTAS DE COBRO SE ENSEÑAN EN EL IDIOMA DE LA PÁGINA
 * (revisión del 15-12-2026). El 503 nuevo del portal («la base no contesta»)
 * llevaba solo un `error` en inglés, y PortalButton y BillingButtons enseñan
 * `json.error` tal cual: «Could not open the billing portal. Try again in a
 * moment.» en los doce idiomas. Ahora la ruta manda `code: "reintentar"`
 * (api/portal-base-caida.test.ts) y los dos botones lo traducen con la misma
 * tabla.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const leer = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
const mensajesDe = (loc: string) =>
  JSON.parse(leer(`../../../../messages/${loc}.json`)) as { dashboard: Record<string, Record<string, string>> };
/** `accountPlanStrip.checkoutError` → el texto en `dashboard`. */
const texto = (loc: string, clave: string) => {
  const [grupo, nombre] = clave.split(".") as [string, string];
  return mensajesDe(loc).dashboard[grupo]?.[nombre];
};

describe("los `code` de cobro que el panel traduce", () => {
  it("⛔ `reintentar` (el portal con la base o Stripe caídos) es el «Algo salió mal — inténtalo de nuevo.» de siempre, no el inglés de la ruta", () => {
    expect(claveDelErrorDeFacturacion("reintentar")).toBe("accountPlanStrip.checkoutError");
    expect(texto("es", "accountPlanStrip.checkoutError")).toBe("Algo salió mal — inténtalo de nuevo.");
  });

  it("los de antes siguen igual; un `code` desconocido, ausente o heredado de Object no da clave", () => {
    expect(claveDelErrorDeFacturacion("portal_startups_soporte")).toBe("accountPlanStrip.errPortalStartups");
    expect(claveDelErrorDeFacturacion("ya_suscrito")).toBe("accountPlanStrip.errYaSuscrito");
    expect(claveDelErrorDeFacturacion(undefined)).toBeUndefined();
    expect(claveDelErrorDeFacturacion("otro")).toBeUndefined();
    expect(claveDelErrorDeFacturacion("toString")).toBeUndefined();
  });

  it.each(LOCALES)("%s: cada clave de la tabla existe en el catálogo y no es el texto en inglés de la ruta", (loc) => {
    for (const clave of Object.values(ERRORES_DE_FACTURACION)) {
      const t = texto(loc, clave);
      expect(t, `${loc} ${clave}`).toBeTruthy();
      expect(t, `${loc} ${clave}`).not.toContain("Could not open the billing portal");
    }
  });

  it("⛔ los dos botones que llaman al portal traducen con esta tabla (antes, PortalButton solo conocía `portal_startups_soporte`)", () => {
    for (const f of ["./PortalButton.tsx", "./BillingButtons.tsx"]) {
      const src = leer(f);
      expect(src, f).toContain('from "./errores-de-facturacion"');
      expect(src, f).toContain("claveDelErrorDeFacturacion(json.code)");
    }
    // Y la ruta manda el `code` en sus tres salidas de «reintenta».
    const ruta = leer("../../../api/stripe/portal/route.ts");
    expect(ruta.match(/code: REINTENTAR \}/g)).toHaveLength(3);
    expect(ruta).toContain('const REINTENTAR = "reintentar" as const;');
  });
});
