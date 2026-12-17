import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider, createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it, vi } from "vitest";

/**
 * EL PANEL DE INSTALACIÓN RENDERIZA EN LOS 12 IDIOMAS.
 *
 * La paridad de claves y de etiquetas ya la vigila `messages/parity.test.ts`,
 * pero no ve el cruce entre el MENSAJE y el COMPONENTE: una etiqueta `<code>`
 * que el mensaje trae y el `t.rich` no recibe, o una clave que el componente
 * pide y se borró, revientan al renderizar, y solo en la página de quien acaba
 * de pagar. Aquí se renderiza el componente de verdad (servidor + islas de
 * cliente) con los mensajes reales de cada idioma y un `onError` que lanza.
 *
 * Lo único simulado es lo que necesita red o el runtime de Next: el precio
 * (Stripe) y `next-intl/server`, sustituido por el mismo traductor de next-intl.
 */

const LOCALES = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;

const mensajesDe = (loc: string): AbstractIntlMessages =>
  JSON.parse(readFileSync(new URL(`../../../messages/${loc}.json`, import.meta.url), "utf8")) as AbstractIntlMessages;

const estado = vi.hoisted(() => ({ locale: "en", messages: {} as Record<string, unknown> }));

const lanzar = (e: Error) => {
  throw e;
};

vi.mock("next-intl/server", () => ({
  getLocale: async () => estado.locale,
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: estado.locale,
      messages: estado.messages as AbstractIntlMessages,
      namespace: namespace as never,
      onError: lanzar,
    }),
}));

vi.mock("@/lib/stripe/pricing", async () => {
  const { PRECIOS_DE_LOS_PLANES } = await import("@/lib/billing/planes");
  return {
    preciosDelPlan: async () => ({
      monthly: { amount: 400, currency: "eur" },
      yearly: { amount: 3900, currency: "eur" },
    }),
    tarifasDeLosPlanes: async () => PRECIOS_DE_LOS_PLANES,
  };
});

// Los botones de Measure y de la clave de servicio refrescan la página al terminar
// (router.refresh): fuera de Next no hay router montado.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const { InstallLicensePanel } = await import("./components/InstallLicensePanel");

/** renderToString escapa el apóstrofo y las comillas; los mensajes no. */
const desescapar = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const panelDe = (loc: string) =>
  (mensajesDe(loc) as unknown as { dashboard: { installLicensePanel: Record<string, string> } }).dashboard.installLicensePanel;

async function renderizar(loc: string, ctx: Record<string, unknown> = { serviceAccount: null }): Promise<string> {
  estado.locale = loc;
  estado.messages = mensajesDe(loc) as Record<string, unknown>;
  const arbol = await InstallLicensePanel({ ctx: ctx as never });
  return renderToString(
    createElement(NextIntlClientProvider, {
      locale: loc,
      messages: estado.messages as AbstractIntlMessages,
      timeZone: "UTC",
      onError: lanzar,
      children: arbol,
    }),
  );
}

describe("el panel de instalación renderiza en los 12 idiomas", () => {
  for (const loc of LOCALES) {
    it(loc, async () => {
      const html = await renderizar(loc);
      // La vía recomendada, y la alternativa a mano sin perderla.
      expect(html).toContain("npx @bivelio/savings-layer@latest init");
      expect(html).toContain("<code>--write</code>");
      expect(html).toContain("pnpm add @bivelio/savings-layer");
      expect(html).toContain("createSavingsLayer");
      // Los ocho envoltorios y el doctor, con su nombre de producto.
      for (const cmd of ["claude", "codex", "goose", "qwen", "opencode", "kilo", "copilot", "aider", "doctor"]) {
        expect(html, cmd).toMatch(new RegExp(`bvsala</span> ${cmd}\\b`));
      }
      expect(html).toContain("GitHub Copilot CLI");
      // La nota de Python con el comando exacto del README de packages/python.
      expect(html).toContain("<code>pip install bivelio-savings-layer</code>");
      expect(html).toContain("<code>import bvsala</code>");
      // La nota final dice lo que ata una clave, con las horas del paquete (1.2.4).
      expect(html).toContain("<code>LicenseError</code>");
      expect(html).toMatch(/savings\.bivelio\.com/);
      expect(html).not.toContain("{horas}");
      expect(html).toMatch(/\b72\b/);
      // Ninguna etiqueta rich sin sustituir.
      expect(html).not.toMatch(/&lt;\/?(b|code)&gt;/);
    });
  }
});

/**
 * 17-12-2026 · LA RECETA DEL PLAN GRATIS NO LLEVA CLAVE DE LICENCIA. Con la de
 * Measure en `licenseKey` y `licenseServerUrl`, 72 h sin respuesta de
 * savings.bivelio.com paraban la capa; a quien no paga (Measure o sin plan) el
 * panel le da el mismo cableado sin esa línea, y la nota final que le toca. Quien
 * paga, o la organización cuyo plan no se pudo leer, ve el de siempre.
 */
describe("la receta según el plan: sin clave de licencia para quien no paga", () => {
  for (const loc of LOCALES) {
    it(`${loc}: Measure y sin plan → código sin licenseKey, y las notas que toca`, async () => {
      const textos = panelDe(loc);
      for (const medir of ["solo-medir", "sin-licencia"]) {
        const html = await renderizar(loc, { serviceAccount: null, medir });
        expect(html, medir).toContain("serviceAccountKey: process.env.BIVELIO_SERVICE_KEY");
        expect(html, medir).toContain("https://savings.bivelio.com");
        // El código no lee la clave de licencia. BIVELIO_LICENSE_KEY solo sale en las
        // dos notas que dicen que NO se ponga: la de `init` (que la sigue mencionando
        // hasta la próxima versión) y la final (quien ya la tiene, que la quite).
        expect(html, medir).not.toMatch(/licenseKey:/);
        expect(html.split("BIVELIO_LICENSE_KEY").length - 1, medir).toBe(2);
        const plano = desescapar(html);
        expect(plano, medir).toContain(textos["step1Free"]);
        expect(plano, medir).not.toContain(textos["step1"]);
        // Sin plan, la nota de `init` dice que la clave de servicio manda el uso una
        // vez reclamada Measure (la ingesta responde 402 hasta entonces).
        const notaInit = medir === "sin-licencia" ? "initNoteFreeNoPlan" : "initNoteFree";
        const otraNotaInit = medir === "sin-licencia" ? "initNoteFree" : "initNoteFreeNoPlan";
        expect(plano, medir).toContain(textos[notaInit]);
        expect(plano, medir).not.toContain(textos[otraNotaInit]);
        expect(plano, medir).toContain(textos["finalNoteFree"]);
        // El paso 2 sin «recoge tu licencia renovada», y sin la nota de renovación:
        // la receta no lleva licencia que caduque ni que recoger.
        expect(plano, medir).toContain(textos["step2Free"]);
        expect(plano, medir).not.toContain(textos["step2"]);
        expect(plano, medir).not.toContain(textos["renewalNote"]);
        expect(textos["finalNoteFree"], loc).toContain("@bivelio/savings-layer 1.0.0");
        // La nota final del plan gratis: sin LicenseError ni las 72 h.
        expect(html, medir).not.toContain("<code>LicenseError</code>");
        expect(html, medir).not.toMatch(/\b72\b/);
        expect(html, medir).toMatch(/Community|COMMUNITY/);
        expect(html, medir).not.toMatch(/&lt;\/?(b|code)&gt;/);
      }
    });
  }

  it("de pago, sin dato del plan o con la lectura del plan fallida → la receta de siempre", async () => {
    for (const ctx of [
      { serviceAccount: null, medir: "de-pago" },
      { serviceAccount: null },
      { serviceAccount: null, medir: "sin-licencia", lecturaFallida: true },
    ]) {
      const html = await renderizar("en", ctx);
      expect(html, JSON.stringify(ctx)).toContain("licenseKey: process.env.BIVELIO_LICENSE_KEY");
      expect(html, JSON.stringify(ctx)).toContain("<code>LicenseError</code>");
      const plano = desescapar(html);
      expect(plano, JSON.stringify(ctx)).toContain(panelDe("en")["step1"]);
      expect(plano, JSON.stringify(ctx)).not.toContain(panelDe("en")["initNoteFree"]);
      expect(plano, JSON.stringify(ctx)).not.toContain(panelDe("en")["initNoteFreeNoPlan"]);
      expect(plano, JSON.stringify(ctx)).not.toContain(panelDe("en")["finalNoteFree"]);
      // Quien quizá paga sigue viendo el paso 2 y la nota de renovación de siempre.
      expect(plano, JSON.stringify(ctx)).toContain(panelDe("en")["step2"]);
      expect(plano, JSON.stringify(ctx)).not.toContain(panelDe("en")["step2Free"]);
      expect(plano, JSON.stringify(ctx)).toContain(panelDe("en")["renewalNote"]);
    }
  });

  it("en: la nota del plan gratis dice que savings.bivelio.com no puede pararla y que el uso es best-effort", async () => {
    const html = desescapar(await renderizar("en", { serviceAccount: null, medir: "solo-medir" }));
    expect(html).toContain("This code has no license key, so savings.bivelio.com cannot stop it");
    expect(html).toContain("only the usage report is delayed, and it is best-effort");
    // Desde qué versión vale la receta sin clave de licencia: antes de la 1.0.0 (open
    // core, CHANGELOG.md «1.0.0 — the open-core release») la capa sin licenseKey falla
    // cerrada desde la primera llamada.
    expect(html).toContain("It needs @bivelio/savings-layer 1.0.0 or later.");
    // Quien ya siguió el consejo antiguo y tiene la Measure en BIVELIO_LICENSE_KEY.
    expect(html).toContain(
      "If your app's environment already has your Measure key as <code>BIVELIO_LICENSE_KEY</code>, remove it from there: usage keeps reaching this dashboard through the service key.",
    );
    // El `init` publicado (1.2.11) aún dice que se pongan las dos claves.
    expect(html).toContain(
      "On the free Measure plan, leave <code>BIVELIO_LICENSE_KEY</code> unset even if <code>init</code> mentions it: set only <code>BIVELIO_SERVICE_KEY</code>.",
    );
    // El paso 1 ya no dice «Passed as licenseKey» a quien no paga.
    expect(html).toContain("On the free Measure plan your code takes no license key: the service key from step 2 is the only one.");
    expect(html).not.toContain("Passed as <code>licenseKey</code>.");
  });
});

/**
 * EL PASO «SDK installed» DEL INICIO DEL PANEL DICE LO MISMO QUE EL PANEL DE
 * INSTALACIÓN. Seguía mostrando `pnpm add @bivelio/savings-layer` cuando el panel
 * ya recomendaba `init` (#355): la primera pantalla tras entrar mandaba por la
 * vía que la segunda presentaba como la alternativa.
 */
const { InstrumentationSpine } = await import("./components/InstrumentationSpine");
const { activationSteps } = await import("./data");

const PASOS = ["Account created", "License active", "SDK or gateway installed", "First real request", "Report ready"] as const;

async function renderizarEspina(loc: string, actual: (typeof PASOS)[number]): Promise<string> {
  estado.locale = loc;
  estado.messages = mensajesDe(loc) as Record<string, unknown>;
  const t = createTranslator({ locale: loc, messages: estado.messages as AbstractIntlMessages, namespace: "dashboard" as never, onError: lanzar });
  const claves: Record<(typeof PASOS)[number], string> = {
    "Account created": "overview.steps.accountCreated",
    "SDK or gateway installed": "overview.steps.sdkInstalled",
    "License active": "overview.steps.licenseActive",
    "First real request": "overview.steps.firstRequest",
    "Report ready": "overview.steps.reportReady",
  };
  const i = PASOS.indexOf(actual);
  const steps = PASOS.map((id, j) => ({
    id,
    label: t(claves[id] as never),
    status: j < i ? ("done" as const) : j === i ? ("current" as const) : ("pending" as const),
  }));
  const arbol = await InstrumentationSpine({ steps });
  return renderToString(
    createElement(NextIntlClientProvider, {
      locale: loc,
      messages: estado.messages as AbstractIntlMessages,
      timeZone: "UTC",
      onError: lanzar,
      children: arbol,
    }),
  );
}

describe("la espina de instalación recomienda `init` y enlaza SDK/gateway en los 12 idiomas", () => {
  for (const loc of LOCALES) {
    it(loc, async () => {
      const html = await renderizarEspina(loc, "SDK or gateway installed");
      expect(html).toContain("npx @bivelio/savings-layer@latest init");
      expect(html).not.toContain("pnpm add");
      expect(html).toContain('href="/dashboard/install#sdk"');
      expect(html).toContain('href="/dashboard/install#gateway"');
    });
  }

  it("las pistas y los CTA salen por el `id`, no por la etiqueta traducida", async () => {
    const es = mensajesDe("es") as { dashboard: { instrumentationSpine: Record<string, string> } };
    const pistas = es.dashboard.instrumentationSpine;
    const licencia = await renderizarEspina("es", "License active");
    expect(licencia).toContain(pistas["hintLicense"]!.slice(0, 30));
    expect(licencia).toContain('href="/dashboard/account"');
    expect(await renderizarEspina("es", "First real request")).toContain(pistas["hintFirstRequest"]!.slice(0, 30));
  });
});

describe("activationSteps — orden y pruebas de activación", () => {
  const ctx = {
    license: { status: "active", expiresAt: "2027-01-01", graceDays: 0 },
    serviceAccount: { keyPrefix: "bvk_prueba", lastUsedAt: null },
  } as never;
  const lectura = { usageFailed: false, usageHidden: false };

  it("cuenta → licencia → instalación → petición real → informe; una clave no instala", async () => {
    estado.locale = "en";
    estado.messages = mensajesDe("en") as Record<string, unknown>;
    const steps = await activationSteps(true, ctx, [], lectura);
    expect(steps.map((s) => s.id)).toEqual(PASOS);
    expect(steps.map((s) => s.status)).toEqual(["done", "done", "current", "pending", "pending"]);
  });

  it("licencia sin credencial de servicio mantiene el paso de credenciales como siguiente", async () => {
    const sinClave = { license: { status: "active", expiresAt: "2027-01-01", graceDays: 0 }, serviceAccount: null } as never;
    const steps = await activationSteps(true, sinClave, [], lectura);
    expect(steps[1]!.status).toBe("current");
    expect(steps[2]!.status).toBe("pending");
  });

  it("un lote vacío o solo sombra tampoco prueba instalación", async () => {
    const steps = await activationSteps(true, ctx, [{ requests: 0, shadowRequests: 4 }] as never, lectura);
    expect(steps[2]!.status).toBe("current");
    expect(steps[3]!.status).toBe("pending");
  });

  it("la primera petición real completa instalación, petición e informe", async () => {
    const steps = await activationSteps(true, ctx, [{ requests: 1 }] as never, lectura);
    expect(steps.every((s) => s.status === "done")).toBe(true);
  });

  it.each([{ usageFailed: true, usageHidden: false }, { usageFailed: false, usageHidden: true }])(
    "error/RLS no se presenta como «instala»: %o",
    async (estadoLectura) => {
      const steps = await activationSteps(true, ctx, [], estadoLectura);
      expect(steps.slice(2).every((s) => s.status === "unavailable")).toBe(true);
      expect(steps.some((s) => s.id === "SDK or gateway installed" && s.status === "current")).toBe(false);
    },
  );
});
