import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { puede } from "@/lib/org/permisos";

import {
  ANCLAS_DE_LAS_GUIAS,
  CIFRA_DE_LA_ENTRADA,
  CLAVE_DEL_TOUR,
  GUIAS,
  PASOS_MINIMOS,
  PLANES_DEL_TOUR,
  ancla,
  claveDelTour,
  marcarTour,
  pasosDelRecorrido,
  primerVisible,
  seVe,
  tourVisto,
  type PlanDelTour,
} from "./tour-pasos";

/**
 * LAS GUÍAS DEL PANEL, POR PLAN Y POR ROL (CEO, 10-12-2026): quien paga ve
 * todo lo que su plan abre; Measure, lo suyo y una vez lo que añade un plan de
 * pago; y la cuenta «Paso n de N» es la de la guía de cada uno.
 */

/**
 * Un panel de mentira con las MISMAS reglas de visibilidad que el de verdad:
 * Equipo solo para quien gestiona miembros (`AppSidebar`, `needs`), la tarjeta
 * de puesta en marcha solo para quien gestiona claves y a más de 860 px
 * (`AppSidebar` + `panel.css`), la tarjeta de Measure solo con Measure, y la
 * píldora del plan solo si la barra la pinta.
 */
function panel(o: {
  plan: PlanDelTour;
  rol: string | null;
  ancho?: number;
  pildora?: boolean;
  cifraDeAsientos?: boolean;
  /** ¿Caben el titular y la tarjeta de Measure con su explicación al lado? (`cabeElDestino`) */
  cabeElContenido?: boolean;
  sinTitular?: boolean;
}) {
  const ancho = o.ancho ?? 1288;
  const visibles = new Set<string>([
    ancla("nav-overview"),
    ancla("nav-install"),
    ancla("nav-proof"),
    ancla("nav-extracto"),
    ancla("nav-maquinas"),
    ancla("nav-account"),
    ancla("tour-launch"),
  ]);
  if (!o.sinTitular) visibles.add(ancla("verdict"));
  if (o.pildora ?? (o.plan === "pro" || o.plan === "team")) visibles.add(ancla("plan"));
  if (puede(o.rol, "gestionar_miembros")) visibles.add(ancla("nav-team"));
  if (puede(o.rol, "gestionar_claves") && ancho > 860) visibles.add(ancla("setup"));
  if (o.plan === "measure") visibles.add(ancla("medir"));
  if (o.cifraDeAsientos && ancho > 860) visibles.add(`${ancla("nav-maquinas")} ${CIFRA_DE_LA_ENTRADA}`);
  const ve = (s: string) => visibles.has(s);
  const primero = (selectores: readonly string[]) => selectores.find(ve) ?? null;
  const delContenido = new Set([ancla("verdict"), ancla("medir")]);
  const cabe = (s: string) => !delContenido.has(s) || (o.cabeElContenido ?? true);
  return pasosDelRecorrido(o.plan, o.rol, primero, ve, cabe);
}

const ids = (pasos: { id: string }[]) => pasos.map((p) => p.id);

describe("tour-pasos — qué pasos salen por plan y por rol", () => {
  it("Pro y Team enseñan todo lo que abre un plan de pago: 10 pasos para owner y admin", () => {
    for (const plan of ["pro", "team"] as const) {
      for (const rol of ["owner", "admin"]) {
        expect(ids(panel({ plan, rol }))).toEqual([
          "welcome",
          "plan",
          "verdict",
          "setup",
          "proof",
          "extracto",
          "team",
          "machines",
          "billing",
          "finish",
        ]);
      }
    }
  });

  it("billing: sin Equipo (no gestiona miembros) pero con la gestión del plan → 9", () => {
    expect(ids(panel({ plan: "pro", rol: "billing" }))).toEqual([
      "welcome",
      "plan",
      "verdict",
      "setup",
      "proof",
      "extracto",
      "machines",
      "billing",
      "finish",
    ]);
  });

  it("member: ni Equipo ni gestionar el plan (no puede entrar en la facturación) → 8", () => {
    const pasos = panel({ plan: "team", rol: "member" });
    expect(ids(pasos)).toEqual(["welcome", "plan", "verdict", "setup", "proof", "extracto", "machines", "finish"]);
    expect(pasos.find((p) => p.id === "setup")?.variante).toBe("entryView");
  });

  it("Measure enseña su tarjeta y, una sola vez, lo que añade un plan de pago (9 / 8)", () => {
    const owner = ids(panel({ plan: "measure", rol: "owner" }));
    expect(owner).toEqual(["welcome", "verdict", "medir", "setup", "proof", "team", "machines", "upgrade", "finish"]);
    expect(owner.filter((x) => x === "upgrade")).toHaveLength(1);
    expect(ids(panel({ plan: "measure", rol: "member" }))).toHaveLength(8);
    // Ni el plan de pago, ni el Extracto de cuota, ni gestionar un plan que no tiene.
    expect(owner).not.toContain("plan");
    expect(owner).not.toContain("billing");
  });

  it("sin plan: cómo empezar, sin hablar de asientos (7 / 6)", () => {
    expect(ids(panel({ plan: "sinPlan", rol: "owner" }))).toEqual(["welcome", "verdict", "setup", "proof", "team", "upgrade", "finish"]);
    expect(ids(panel({ plan: "sinPlan", rol: "member" }))).toHaveLength(6);
  });

  it("base (el plan no se leyó): no nombra ningún plan ni ofrece contratar", () => {
    const pasos = ids(panel({ plan: "base", rol: "owner" }));
    expect(pasos).toEqual(["welcome", "verdict", "setup", "proof", "team", "account", "finish"]);
    for (const id of ["plan", "billing", "upgrade", "extracto", "medir"]) expect(pasos).not.toContain(id);
  });

  it("los planes de pago tienen más pasos que los gratuitos, con cualquier rol", () => {
    for (const rol of ["owner", "admin", "billing", "member"]) {
      const pago = panel({ plan: "pro", rol }).length;
      expect(pago).toBeGreaterThan(panel({ plan: "sinPlan", rol }).length);
      expect(pago).toBeGreaterThanOrEqual(panel({ plan: "measure", rol }).length);
    }
  });

  it("cada guía va en el orden del menú: bienvenida primero, «Ver tour» al final", () => {
    for (const plan of PLANES_DEL_TOUR) {
      expect(GUIAS[plan][0]).toBe("welcome");
      expect(GUIAS[plan].at(-1)).toBe("finish");
      expect(new Set(GUIAS[plan]).size).toBe(GUIAS[plan].length);
    }
  });
});

describe("tour-pasos — destinos ausentes y variantes", () => {
  it("a ≤860 px no hay tarjeta de puesta en marcha: el paso va a «Primeros pasos» y lo dice", () => {
    const pasos = panel({ plan: "pro", rol: "owner", ancho: 768 });
    const setup = pasos.find((p) => p.id === "setup");
    expect(setup).toEqual({ id: "setup", destino: ancla("nav-install"), variante: "entryKeys" });
    expect(pasos).toHaveLength(10);
  });

  it("con la tarjeta a la vista, el paso apunta a ella", () => {
    expect(panel({ plan: "pro", rol: "admin" }).find((p) => p.id === "setup")).toEqual({
      id: "setup",
      destino: ancla("setup"),
      variante: "card",
    });
  });

  it("sin la píldora del plan, el paso del plan apunta a «Cuenta»", () => {
    const plan = panel({ plan: "pro", rol: "owner", pildora: false }).find((p) => p.id === "plan");
    expect(plan).toEqual({ id: "plan", destino: ancla("nav-account"), variante: "account" });
  });

  it("la cifra de asientos solo se cita si se ve (en la tira del móvil no se pinta)", () => {
    expect(panel({ plan: "pro", rol: "owner", cifraDeAsientos: true }).find((p) => p.id === "machines")?.variante).toBe("seats");
    expect(panel({ plan: "pro", rol: "owner", cifraDeAsientos: true, ancho: 390 }).find((p) => p.id === "machines")?.variante).toBe(
      "noSeats",
    );
  });

  it("un destino que no está no sale (y la cuenta baja con él): nunca apunta a <body>", () => {
    const pasos = pasosDelRecorrido("pro", "owner", (s) => (s.includes(ancla("nav-extracto")) ? null : (s[0] ?? null)));
    expect(ids(pasos)).not.toContain("extracto");
    for (const p of pasos) if (p.id !== "welcome") expect(p.destino).not.toBeNull();
  });

  it("un titular que no cabe con su explicación al lado: el paso apunta a «Resumen» y lo dice, sin cambiar la cuenta", () => {
    const cabe = panel({ plan: "pro", rol: "owner" });
    const noCabe = panel({ plan: "pro", rol: "owner", cabeElContenido: false });
    expect(ids(noCabe)).toEqual(ids(cabe));
    expect(cabe.find((p) => p.id === "verdict")).toEqual({ id: "verdict", destino: ancla("verdict") });
    expect(noCabe.find((p) => p.id === "verdict")).toEqual({ id: "verdict", destino: ancla("nav-overview"), variante: "overview" });
  });

  it("la tarjeta de Measure, igual: «Resumen» con su variante si no cabe", () => {
    const pasos = panel({ plan: "measure", rol: "owner", cabeElContenido: false });
    expect(pasos.find((p) => p.id === "medir")).toEqual({ id: "medir", destino: ancla("nav-overview"), variante: "overview" });
    expect(pasos).toHaveLength(9);
  });

  it("el respaldo es para un destino que existe y no cabe: sin titular, el paso no sale (no se habla de lo que no está)", () => {
    expect(ids(panel({ plan: "pro", rol: "owner", sinTitular: true }))).not.toContain("verdict");
    expect(ids(panel({ plan: "pro", rol: "owner", sinTitular: true, cabeElContenido: false }))).not.toContain("verdict");
  });

  it("los pasos del armazón no preguntan si caben: siempre a la vista", () => {
    const preguntados: string[] = [];
    pasosDelRecorrido("pro", "owner", (s) => s[0] ?? null, () => true, (s) => {
      preguntados.push(s);
      return true;
    });
    expect(preguntados).toEqual([ancla("verdict")]);
  });

  it("sin rol leído (sin sesión, o la organización no se leyó): «Primeros pasos» sin decir quién crea las claves", () => {
    const setup = panel({ plan: "base", rol: null, ancho: 768 }).find((p) => p.id === "setup");
    expect(setup).toEqual({ id: "setup", destino: ancla("nav-install"), variante: "entry" });
    expect(panel({ plan: "base", rol: "member", ancho: 768 }).find((p) => p.id === "setup")?.variante).toBe("entryView");
  });

  it(`con menos de ${PASOS_MINIMOS} pasos no hay guía`, () => {
    expect(pasosDelRecorrido("pro", "owner", () => null)).toEqual([]);
  });
});

describe("tour-pasos — cada ancla existe en el componente que la pinta", () => {
  const dir = __dirname;
  const fuente = (...ruta: string[]) => readFileSync(join(dir, ...ruta), "utf8");
  const armazon = [
    fuente("AppSidebar.tsx"),
    fuente("AppTopbar.tsx"),
    fuente("TourGuide.tsx"),
    fuente("SetupProgress.tsx"),
    fuente("..", "..", "[locale]", "dashboard", "components", "VerdictHero.tsx"),
    fuente("..", "..", "[locale]", "dashboard", "components", "MedirSavingsCard.tsx"),
  ].join("\n");

  for (const selector of ANCLAS_DE_LAS_GUIAS) {
    const valor = /data-tour="([^"]+)"/.exec(selector)?.[1];
    it(`${selector}`, () => {
      expect(valor).toBeTruthy();
      const declarada = armazon.includes(`data-tour="${valor}"`) || armazon.includes(`tour: "${valor}"`);
      expect(declarada, `nadie pinta ${selector}`).toBe(true);
    });
  }

  it("los destinos usan `data-tour`, nunca `data-tg-tour` (la librería vieja lo recogía sola)", () => {
    expect(armazon).not.toMatch(/data-tg-tour/);
  });
});

describe("tour-pasos — ¿se ve?", () => {
  const el = (w: number, h: number, oculto = false) => ({
    getBoundingClientRect: () => ({ width: w, height: h }) as DOMRect,
    closest: (s: string) => (s === "[hidden]" && oculto ? ({} as Element) : null),
  });
  it("hace falta sitio de verdad y no estar dentro de un [hidden]", () => {
    expect(seVe(null)).toBe(false);
    expect(seVe(el(0, 20))).toBe(false);
    expect(seVe(el(3, 20))).toBe(false);
    expect(seVe(el(120, 32))).toBe(true);
    expect(seVe(el(120, 32, true))).toBe(false);
  });
  it("primerVisible elige el primero que se ve, en orden", () => {
    const raiz = { querySelector: (s: string) => (s === "#b" || s === "#c" ? el(10, 10) : null) } as unknown as Document;
    expect(primerVisible(["#a", "#b", "#c"], raiz)).toBe("#b");
    expect(primerVisible(["#a"], raiz)).toBeNull();
  });
});

describe("tour-pasos — la marca de «ya vista», por plan y por persona", () => {
  const almacen = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };

  it("una marca por plan: quien pasa de Measure a Pro ve la guía nueva una vez", () => {
    const a = almacen();
    marcarTour(a, claveDelTour("measure", "abc"), "finished");
    expect(tourVisto(a, claveDelTour("measure", "abc"))).toBe(true);
    expect(tourVisto(a, claveDelTour("pro", "abc"))).toBe(false);
  });

  it("una marca por persona: otra cuenta en el mismo navegador no queda marcada", () => {
    const a = almacen();
    marcarTour(a, claveDelTour("pro", "persona-1"), "seen");
    expect(tourVisto(a, claveDelTour("pro", "persona-2"))).toBe(false);
  });

  it("la clave es la v2 (la v1 era la guía única) y no lleva nada de la persona más que su resumen", () => {
    expect(CLAVE_DEL_TOUR).toBe("bvsala.tour.v2");
    expect(claveDelTour("team", "0123456789abcdef")).toBe("bvsala.tour.v2:team:0123456789abcdef");
    expect(claveDelTour("base", null)).toBe("bvsala.tour.v2:base");
  });

  it("sin almacén, o si leerlo lanza, se da por vista (no se ofrece en cada carga)", () => {
    expect(tourVisto(undefined, "x")).toBe(true);
    expect(
      tourVisto(
        {
          getItem: () => {
            throw new Error("bloqueado");
          },
        },
        "x",
      ),
    ).toBe(true);
    expect(() =>
      marcarTour(
        {
          setItem: () => {
            throw new Error("lleno");
          },
        },
        "x",
        "seen",
      ),
    ).not.toThrow();
  });
});
