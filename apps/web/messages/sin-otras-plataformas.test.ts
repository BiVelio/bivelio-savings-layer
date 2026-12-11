import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * APP.UNTWICE.COM NO INVITA A ENTRAR EN LAS DEMÁS PLATAFORMAS (CEO, 11-12-2026).
 *
 * La entrada decía «Una sola cuenta para UnTwice, BiVelio Shield y Privacy.»,
 * el alta «¿Ya tienes cuenta de UnTwice, BiVelio Shield o Privacy?», Cuenta
 * «Una sola cuenta para toda la suite de BiVelio.» y la nota «Personal»
 * añadía «Una sola cuenta de BiVelio, compartida en toda la suite.». Iban
 * detrás de un interruptor (`BVSALA_CUENTA_PROPIA`, lib/auth/cuenta-compartida.ts)
 * pensado para el día que se separasen las cuentas. El CEO: «no queremos que
 * nos entren a todas las plataformas de golpe». Desde el 11-12-2026 las cuatro
 * hablan solo de lo que hay dentro, en los 12 idiomas, y el interruptor ya no
 * existe. La autenticación no cambia: es el mismo proyecto de Supabase.
 *
 * Aquí se barren TODOS los mensajes, no solo esas cuatro claves:
 *   · ni Shield, ni GPOS, ni «BiVelio Privacy», ni «la suite», en ningún idioma;
 *   · «Privacy» con mayúscula solo como nombre de la página de privacidad
 *     (la palabra «privacidad» y sus traducciones valen siempre).
 */

const IDIOMAS = ["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"] as const;
const WEB = fileURLToPath(new URL("../", import.meta.url));
const leer = (f: string) => readFileSync(join(WEB, f), "utf8");

type Arbol = { [k: string]: string | Arbol };
function aplanar(o: Arbol, p = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) {
    const q = p ? `${p}.${k}` : k;
    if (typeof v === "string") out[q] = v;
    else Object.assign(out, aplanar(v, q));
  }
  return out;
}
const mensajes = (l: string) => aplanar(JSON.parse(leer(`messages/${l}.json`)) as Arbol);

/**
 * Los otros productos y «la suite» en los 12 idiomas. En polaco y turco
 * «paquete» y «suite» son la misma palabra (`pakiet`, `paket`), y el paquete
 * npm sale en estos textos: allí se buscan las expresiones enteras.
 */
const OTRAS_PLATAFORMAS =
  /Shield|\bGPOS\b|BiVelio Privacy|Privacy by BiVelio|\bsuite\b|\bsuity\b|süit|pakiecie BiVelio|całym pakiecie|BiVelio paket|tüm paket|paketinin tamamı|bộ sản phẩm/i;
/** En francés «à la suite de» es «después de», no la suite de productos. */
const sinModismos = (l: string, v: string) => (l === "fr" ? v.replace(/à la suite d(?:e |'|’)|tout de suite|par la suite/gi, "") : v);

/**
 * «Privacy» con mayúscula: solo el nombre de la página de privacidad (el enlace
 * del pie y el rótulo de la página en inglés, italiano y neerlandés, el enlace
 * del aviso de cookies en inglés y «la pagina Privacy» en italiano).
 */
const PRIVACY_COMO_PAGINA = new Set(["Privacy", "Privacy details", "Cloud riceve ciò che definisce la pagina Privacy"]);

describe("los mensajes de la app no nombran otras plataformas de BiVelio", () => {
  it("en los 12 idiomas: ni Shield, ni GPOS, ni BiVelio Privacy, ni «la suite»", () => {
    for (const l of IDIOMAS) {
      const sueltas = Object.entries(mensajes(l))
        .filter(([, v]) => OTRAS_PLATAFORMAS.test(sinModismos(l, v)))
        .map(([k, v]) => `${k}: ${v}`);
      expect(sueltas, l).toEqual([]);
    }
  });

  it("la búsqueda ve lo que había (si no, la de arriba no probaría nada)", () => {
    for (const v of [
      "Una sola cuenta para UnTwice, BiVelio Shield y Privacy.",
      "Una sola cuenta para toda la suite de BiVelio.",
      "Jedno konto w całym pakiecie BiVelio.",
      "BiVelio paketinin tamamı için tek bir hesap.",
      "Một tài khoản dùng chung cho cả bộ sản phẩm BiVelio.",
      "Ein Konto für die gesamte BiVelio-Suite.",
    ]) {
      expect(OTRAS_PLATAFORMAS.test(v), v).toBe(true);
    }
    expect(OTRAS_PLATAFORMAS.test(sinModismos("fr", "Un seul compte pour toute la suite BiVelio."))).toBe(true);
    expect(OTRAS_PLATAFORMAS.test(sinModismos("fr", "révisé à la suite d'une relecture"))).toBe(false);
  });

  it("en los 12 idiomas, «Privacy» con mayúscula solo nombra la página de privacidad", () => {
    for (const l of IDIOMAS) {
      const sueltas = Object.entries(mensajes(l))
        .filter(([, v]) => /\bPrivacy\b/.test(v) && !PRIVACY_COMO_PAGINA.has(v))
        .map(([k, v]) => `${k}: ${v}`);
      expect(sueltas, l).toEqual([]);
    }
  });
});

describe("las cuatro frases que prometían la cuenta compartida", () => {
  it("es y en dicen lo que hay dentro, y nada más", () => {
    const es = mensajes("es");
    const en = mensajes("en");
    expect(es["auth.loginSubtitle"]).toBe("Entra para ver tu ahorro, tus claves y tu plan.");
    expect(en["auth.loginSubtitle"]).toBe("Sign in to see your savings, your keys and your plan.");
    expect(es["auth.alreadyHaveAccount"]).toBe("¿Ya tienes cuenta?");
    expect(en["auth.alreadyHaveAccount"]).toBe("Already have an account?");
    expect(es["dashboard.accountPlanStrip.personalNote"]).toBe("Personal: aún no hay ninguna organización vinculada.");
    expect(en["dashboard.accountPlanStrip.personalNote"]).toBe("Personal — no organization linked yet.");
  });

  it("en los 12 idiomas: no nombran ningún producto, y Cuenta no tiene entradilla", () => {
    for (const l of IDIOMAS) {
      const m = mensajes(l);
      for (const k of ["auth.loginSubtitle", "auth.alreadyHaveAccount", "dashboard.accountPlanStrip.personalNote"]) {
        expect(m[k], `${l}: ${k}`).toBeTruthy();
        expect(m[k], `${l}: ${k}`).not.toMatch(/UnTwice|Shield|Privacy|BiVelio|GPOS/);
      }
      expect(m["auth.loginSubtitle"]!.endsWith("."), l).toBe(true);
      // Las variantes del interruptor y la entradilla de Cuenta ya no existen.
      for (const k of [
        "auth.loginSubtitleSinSuite",
        "auth.alreadyHaveAccountPlain",
        "dashboard.accountPlanStrip.personalNoteSinSuite",
        "dashboard.account.intro",
      ]) {
        expect(m, `${l}: ${k}`).not.toHaveProperty([k]);
      }
    }
  });

  it("las páginas piden las frases sin interruptor, y el interruptor no queda en ningún sitio", () => {
    expect(leer("app/[locale]/login/page.tsx")).toContain('<p className="sub">{t("loginSubtitle")}</p>');
    expect(leer("app/[locale]/signup/page.tsx")).toContain('{t("alreadyHaveAccount")}{" "}');
    expect(leer("app/[locale]/dashboard/components/AccountPlanStrip.tsx")).toContain(
      '<p className="acct-side-note">{t("accountPlanStrip.personalNote")}</p>',
    );
    const cuenta = leer("app/[locale]/dashboard/account/page.tsx");
    expect(cuenta).toContain('<CabeceraDePagina rotulo={t("account.eyebrow")} titulo={t("account.title")} />');
    expect(cuenta).not.toContain("entradilla=");
    expect(existsSync(join(WEB, "lib/auth/cuenta-compartida.ts"))).toBe(false);

    const hallados: string[] = [];
    const recorrer = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (["node_modules", ".next", "public", "messages"].includes(e.name) || (e.name.startsWith(".") && e.name !== ".env.local.example")) continue;
        const ruta = join(dir, e.name);
        if (e.isDirectory()) recorrer(ruta);
        else if (/\.(ts|tsx|mjs)$|^\.env\.local\.example$/.test(e.name) && !e.name.includes(".test.")) {
          if (/BVSALA_CUENTA_PROPIA|cuentaCompartidaConLaSuite|cuenta-compartida|SinSuite|alreadyHaveAccountPlain/.test(readFileSync(ruta, "utf8")))
            hallados.push(relative(WEB, ruta));
        }
      }
    };
    recorrer(WEB);
    expect(hallados).toEqual([]);
  });
});
