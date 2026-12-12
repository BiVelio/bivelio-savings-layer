import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createTranslator, type AbstractIntlMessages } from "next-intl";
import { describe, expect, it } from "vitest";

import { LIMITES_MEDIR } from "@/lib/license/medir-publico";

import { GUIAS, PLANES_DEL_TOUR, type ModalidadDePago, type PasoResuelto, type PlanDelTour, type Variante } from "./tour-pasos";
import { textoDelPaso, type NombresDeLaGuia, type Traductor } from "./tour-textos";

/**
 * LOS TEXTOS DE LA GUÍA, COMPUESTOS CON EL CATÁLOGO DE VERDAD, para cada plan,
 * rol y variante, en los doce idiomas del panel:
 *
 *   · ningún «no pagues dos veces» ni nada que se le parezca (las frases
 *     prohibidas, en español e inglés; en los demás idiomas, ninguna cifra);
 *   · ninguna cifra que parezca un resultado: las únicas cifras son los
 *     topes de Measure, y solo en los párrafos que hablan de ellos;
 *   · todo parámetro rellenado (ni un `{…}` suelto ni un `undefined`);
 *   · traducido de verdad: ningún texto de la guía en otro idioma es igual al
 *     inglés (un inglés provisional olvidado lo pondría en rojo);
 *   · de tú en español (ni «usted» ni «su plan»);
 *   · los nombres de pantalla, citados tal cual los pinta la pantalla.
 */

const IDIOMAS = ["es", "en", "ca", "de", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;

const WEB = join(__dirname, "..", "..", "..");
const catalogo = (loc: string) => JSON.parse(readFileSync(join(WEB, "messages", `${loc}.json`), "utf8")) as AbstractIntlMessages;

/**
 * Los nombres, del catálogo de la pantalla, como los lee la barra (`AppTopbar`):
 * la píldora dice «Pro» o «Team» cuando el Price lo afirma y «Plan de pago»
 * cuando no (`dashboard/plan-de-pago.ts`), con los nombres de la tarjeta de
 * Cuenta (`dashboard.accountPlanStrip`), y la guía cita ese mismo nombre,
 * salvo en Measure.
 */
function nombres(m: AbstractIntlMessages, guia: PlanDelTour, modalidad: ModalidadDePago | null): NombresDeLaGuia {
  const g = (ruta: string) => ruta.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], m) as string;
  const pill =
    guia === "team"
      ? g("dashboard.accountPlanStrip.planTeam")
      : guia === "pro"
        ? g(modalidad === "pro" ? "dashboard.accountPlanStrip.planPro" : "dashboard.accountPlanStrip.paidPlan")
        : g("app.topbar.plan.free");
  return {
    overview: g("app.sidebar.overview"),
    install: g("app.sidebar.install"),
    proof: g("app.sidebar.proof"),
    yourBench: g("app.sidebar.yourBench"),
    verify: g("app.sidebar.verify"),
    extracto: g("app.sidebar.extracto"),
    team: g("app.sidebar.team"),
    maquinas: g("app.sidebar.maquinas"),
    account: g("app.sidebar.account"),
    pill,
    plan: guia === "measure" ? g("dashboard.measurePlan.planLabel") : pill,
    manage: g("dashboard.accountPlanStrip.managePlan").replace(/\s*[→›»]\s*$/u, ""),
    done: g("app.setup.status.done"),
    shadow: g("dashboard.measurePlan.card.shadowTitle"),
    owner: g("dashboard.equipo.rolOwner"),
    admin: g("dashboard.equipo.rolAdmin"),
    billing: g("dashboard.equipo.rolBilling"),
    member: g("dashboard.equipo.rolMember"),
  };
}

const VARIANTES: Partial<Record<PasoResuelto["id"], (Variante | undefined)[]>> = {
  setup: ["card", "entryKeys", "entryView", "entry"],
  plan: ["pill", "account"],
  machines: ["seats", "noSeats"],
  verdict: [undefined, "overview"],
  medir: [undefined, "overview"],
};

const ROLES = ["owner", "admin", "billing", "member", null] as const;

/** Todos los textos que puede llegar a enseñar la guía en un idioma, con su origen. */
function todos(loc: string) {
  const m = catalogo(loc);
  const t = createTranslator({ locale: loc, messages: m, namespace: "app.tour" }) as unknown as Traductor;
  const salida: { donde: string; titulo: string; parrafos: string[] }[] = [];
  for (const guia of PLANES_DEL_TOUR) {
    const modalidades: (ModalidadDePago | null)[] = guia === "pro" ? ["pro", "otro"] : guia === "team" ? ["team"] : [null];
    for (const modalidad of modalidades) {
      for (const rol of ROLES) {
        for (const id of GUIAS[guia]) {
          for (const variante of VARIANTES[id] ?? [undefined]) {
            const paso: PasoResuelto = { id, destino: id === "welcome" ? null : "#x", variante };
            const texto = textoDelPaso(t, paso, {
              guia,
              modalidad,
              rol,
              nombres: nombres(m, guia, modalidad),
              limites: { seats: LIMITES_MEDIR.asientos, requests: LIMITES_MEDIR.peticionesDiarias },
            });
            salida.push({ donde: `${loc} ${guia}/${modalidad ?? "-"}/${rol ?? "sin rol"} ${id}${variante ? `:${variante}` : ""}`, ...texto });
          }
        }
      }
    }
  }
  return salida;
}

/**
 * El tope diario de Measure con el separador de miles de cada idioma: punto,
 * coma, espacio, espacio duro o el espacio fino del francés y del polaco.
 */
const PETICIONES_CON_MILES = new RegExp(
  `\\b${String(LIMITES_MEDIR.peticionesDiarias).replace(/\B(?=(\d{3})+(?!\d))/g, "[.,\\s]?")}\\b`,
  "g",
);

/** «Nunca pagues dos veces» y sus primos: prohibido en la guía, en cualquier forma. */
const PROHIBIDO = [
  /pay(?:ing)?\s+twice/i,
  /never\s+pay/i,
  /pag\w*\s+dos\s+veces/i,
  /nunca\s+pag/i,
  /double[- ]pay/i,
  // Y en los demás idiomas del panel: «pagar dos/dues/duas/due veces», «payer deux fois»,
  // «zweimal zahlen», «twee keer betalen», «płacić dwa razy», «iki kez öde», «membayar dua kali», «trả tiền hai lần».
  /pag\w*\s+(?:dues|duas|due)\s+(?:vegades|vezes|volte)/i,
  /pa(?:y|i)\w*\s+deux\s+fois/i,
  /zweimal\s+(?:be)?zahl/i,
  /twee\s+keer\s+(?:be)?tal/i,
  /p[łl]ac\w*\s+dwa\s+razy/i,
  /iki\s+(?:kez|defa)\s+öde/i,
  /(?:mem)?bayar\s+dua\s+kali/i,
  /trả\s+(?:tiền\s+)?hai\s+lần/i,
];

describe("los textos de la guía", () => {
  for (const loc of IDIOMAS) {
    describe(loc, () => {
      const textos = todos(loc);

      it("hay texto para cada paso de cada guía, con título y al menos un párrafo", () => {
        expect(textos.length).toBeGreaterThan(100);
        for (const x of textos) {
          expect(x.titulo.trim(), x.donde).not.toBe("");
          expect(x.parrafos.length, x.donde).toBeGreaterThan(0);
        }
      });

      it("ni «no pagues dos veces» ni nada parecido", () => {
        for (const x of textos) for (const s of [x.titulo, ...x.parrafos]) for (const r of PROHIBIDO) expect(s, x.donde).not.toMatch(r);
      });

      it("todo parámetro rellenado: ni llaves sueltas ni `undefined`", () => {
        for (const x of textos) for (const s of [x.titulo, ...x.parrafos]) expect(s, x.donde).not.toMatch(/[{}]|undefined|app\.tour\./);
      });

      it("ninguna cifra que parezca un resultado: solo los topes de Measure, donde se habla de ellos", () => {
        for (const x of textos) {
          for (const s of [x.titulo, ...x.parrafos]) {
            const sinTopes = s
              .replace(new RegExp(`\\b${LIMITES_MEDIR.asientos}\\b`, "g"), "")
              .replace(PETICIONES_CON_MILES, "");
            expect(sinTopes, x.donde).not.toMatch(/\d/);
            if (s !== sinTopes) expect(s, x.donde).toMatch(/Measure/);
          }
        }
      });

      it("los planes de pago se explican con más detalle que los gratuitos", () => {
        const largo = (prefijo: string) =>
          textos.filter((x) => x.donde.startsWith(`${loc} ${prefijo}`) && x.donde.includes("/owner ")).reduce((n, x) => n + x.parrafos.join(" ").length, 0);
        expect(largo("pro/pro")).toBeGreaterThan(largo("sinPlan/"));
        expect(largo("team/team")).toBeGreaterThan(largo("base/"));
      });
    });
  }

  it("en español, de tú", () => {
    for (const x of todos("es")) {
      for (const s of [x.titulo, ...x.parrafos]) {
        expect(s, x.donde).not.toMatch(/\busted(es)?\b/i);
        expect(s, x.donde).not.toMatch(/\bsu (plan|organización|cuenta|equipo)\b/i);
      }
    }
  });

  it("cada guía de pago habla de su plan por su nombre: Pro en Pro, Team en Team", () => {
    const es = todos("es");
    const plan = (guia: string) => es.find((x) => x.donde.startsWith(`es ${guia}`) && x.donde.endsWith(" plan:pill"))!;
    expect(plan("pro/pro").titulo).toContain("Pro");
    expect(plan("pro/pro").parrafos.join(" ")).toMatch(/por asiento/);
    expect(plan("team/team").titulo).toContain("Team");
    expect(plan("team/team").parrafos.join(" ")).toMatch(/cuota fija/);
    // Modalidad desconocida: no afirma cómo se factura, remite al Extracto.
    const otro = plan("pro/otro").parrafos.join(" ");
    expect(otro).not.toMatch(/por asiento|cuota fija/);
    expect(otro).toContain("«Extracto»");
  });

  // Entre 320 y 414 px la barra cede primero el nombre de la organización (puntos
  // suspensivos y, si no le caben ni dos letras, fuera de la vista: «La barra en
  // estrecho», panel.css), y un «junto al nombre de tu organización» señalaba algo
  // que no estaba. La píldora se ve en todos los anchos: es lo único que el paso
  // nombra.
  it("el paso del plan señala la píldora sin contar con el nombre de la organización, en todos los idiomas", () => {
    for (const loc of IDIOMAS) {
      const m = catalogo(loc);
      const pasos = todos(loc).filter((x) => x.donde.endsWith(" plan:pill"));
      expect(pasos.length, loc).toBeGreaterThan(0);
      for (const x of pasos) {
        const [guia, modalidad] = x.donde.split(" ")[1].split("/") as [PlanDelTour, ModalidadDePago];
        expect(x.parrafos[0], x.donde).toContain(nombres(m, guia, modalidad).pill);
        expect(x.parrafos[0], x.donde).not.toMatch(/organi[sz]|organitz|kuruluş|tổ\s*chức/iu);
      }
    }
  });

  it("un member no lee que puede cambiar el plan; quien factura, sí", () => {
    const es = todos("es");
    const planDe = (rol: string) => es.find((x) => x.donde === `es pro/pro/${rol} plan:pill`)!.parrafos.join(" ");
    expect(planDe("member")).toMatch(/quien tenga el perfil/);
    expect(planDe("billing")).toMatch(/se cambian desde «Cuenta»/);
  });

  it("los demás idiomas están traducidos: ningún texto de la guía es igual al inglés", () => {
    const pasos = (loc: string) =>
      ((catalogo(loc) as { app: { tour: { steps: Record<string, Record<string, string>> } } }).app.tour.steps);
    const en = pasos("en");
    for (const loc of IDIOMAS.filter((x) => x !== "en")) {
      const suyos = pasos(loc);
      for (const [paso, claves] of Object.entries(en)) {
        for (const [clave, texto] of Object.entries(claves)) {
          const suyo = suyos[paso]?.[clave];
          expect(suyo, `${loc} steps.${paso}.${clave}`).toBeTruthy();
          expect(suyo, `${loc} steps.${paso}.${clave} sigue en inglés`).not.toBe(texto);
        }
      }
    }
  });

  it("el respaldo «Resumen» dice dónde está lo que se explica, con el nombre de la entrada", () => {
    for (const loc of IDIOMAS) {
      const m = catalogo(loc) as { app: { sidebar: { overview: string } } };
      const textos = todos(loc);
      for (const id of ["verdict", "medir"]) {
        const x = textos.find((t) => t.donde.endsWith(` ${id}:overview`))!;
        expect(x.parrafos[0], `${loc} ${id}`).toContain(m.app.sidebar.overview);
      }
    }
  });

  it("sin rol leído, «Primeros pasos» no dice quién crea las claves", () => {
    const es = todos("es");
    const neutro = es.find((x) => x.donde === "es base/-/sin rol setup:entry")!.parrafos.join(" ");
    expect(neutro).not.toMatch(/perfil|claves/);
    expect(neutro).toContain("«Primeros pasos»");
  });
});
