import { createHmac } from "node:crypto";
import { describe, it, expect, vi, afterEach } from "vitest";

import {
  verificarFirma,
  elegirProducto,
  elegirMarca,
  idiomaDe,
  construirEnlace,
  callbackPorDefecto,
  enviosDe,
  VAR_CALLBACK_PRIVACY,
  type CargaHook,
} from "./auth-hook";
import { componerCorreoAuth, juegoPara } from "./auth-plantillas";
import { IDIOMAS } from "./invitacion";

/**
 * EL HOOK DE CORREOS DE AUTH. Dos cosas que no pueden fallar:
 *
 *  1. La firma: sin ella verificada, cualquiera que descubra la URL podría
 *     hacernos mandar correos con enlaces de sesión a quien quiera.
 *  2. El enlace: el bug que motivó todo esto era una URL montada pegando
 *     cadenas (`{{ .RedirectTo }}&token_hash=…`). Aquí se prueba que el `?`/`&`
 *     sale bien CON y SIN query previa, que era exactamente lo que se rompía.
 */

const SECRETO_CRUDO = Buffer.from("un-secreto-de-prueba-suficientemente-largo").toString("base64");
const SECRETO = `v1,whsec_${SECRETO_CRUDO}`;

function firmar(cuerpo: string, id = "msg_1", tsSeg = Math.floor(1_756_200_000)): {
  id: string;
  timestamp: string;
  signature: string;
} {
  const clave = Buffer.from(SECRETO_CRUDO, "base64");
  const firma = createHmac("sha256", clave).update(`${id}.${tsSeg}.${cuerpo}`).digest("base64");
  return { id, timestamp: String(tsSeg), signature: `v1,${firma}` };
}

const AHORA_MS = 1_756_200_000 * 1000;

describe("verificarFirma — Standard Webhooks", () => {
  it("acepta una firma correcta", () => {
    const cab = firmar("{}");
    expect(verificarFirma("{}", cab, SECRETO, AHORA_MS)).toEqual({ ok: true });
  });

  it("⛔ rechaza cuerpo alterado, firma ajena y cabeceras ausentes", () => {
    const cab = firmar("{}");
    expect(verificarFirma('{"otro":1}', cab, SECRETO, AHORA_MS).ok).toBe(false);
    expect(verificarFirma("{}", { ...cab, signature: "v1,AAAA" }, SECRETO, AHORA_MS).ok).toBe(false);
    expect(verificarFirma("{}", { ...cab, id: null }, SECRETO, AHORA_MS).ok).toBe(false);
  });

  it("⛔ rechaza un timestamp fuera de la tolerancia (repetición)", () => {
    const cab = firmar("{}");
    expect(verificarFirma("{}", cab, SECRETO, AHORA_MS + 10 * 60 * 1000).ok).toBe(false);
  });

  it("acepta el secreto aunque llegue sin los prefijos v1,/whsec_", () => {
    const cab = firmar("{}");
    expect(verificarFirma("{}", cab, SECRETO_CRUDO, AHORA_MS)).toEqual({ ok: true });
  });

  it("acepta varias firmas en la cabecera si una es la buena", () => {
    const cab = firmar("{}");
    const conRuido = { ...cab, signature: `v1,AAAA ${cab.signature}` };
    expect(verificarFirma("{}", conRuido, SECRETO, AHORA_MS)).toEqual({ ok: true });
  });
});

describe("elegirProducto — por el dominio del redirect", () => {
  it("reconoce los tres dominios y sus previews", () => {
    expect(elegirProducto("https://savings.bivelio.com/auth/callback?next=/en/x")).toBe("savings");
    expect(elegirProducto("https://bivelio-savings-web-git-rama-x.vercel.app/auth/callback")).toBe("savings");
    expect(elegirProducto("https://privacy.bivelio.com/auth/callback?next=/")).toBe("privacy");
    expect(elegirProducto("https://app.bivelio.com/auth/callback?next=/onboarding")).toBe("gpos");
  });

  it("sin pista (el site_url pelado del fallback) → gpos", () => {
    expect(elegirProducto("https://app.bivelio.com")).toBe("gpos");
    expect(elegirProducto(null)).toBe("gpos");
  });

  it("shield.bivelio.com y sus previews son el producto privacy (BiVelio Shield), no GPOS", () => {
    expect(elegirProducto("https://shield.bivelio.com/auth/callback?next=/en/dashboard")).toBe("privacy");
    expect(elegirProducto("https://SHIELD.bivelio.com/auth/callback")).toBe("privacy");
    expect(elegirProducto("https://shield.bivelio.com")).toBe("privacy");
    expect(elegirProducto("https://bivelio-shield-git-rama-x.vercel.app/auth/callback")).toBe("privacy");
  });

  it("privacy.bivelio.com y sus previews siguen exactamente igual", () => {
    expect(elegirProducto("https://privacy.bivelio.com/auth/callback?next=/es/dashboard")).toBe("privacy");
    expect(elegirProducto("https://privacy.bivelio.com")).toBe("privacy");
    expect(elegirProducto("https://bivelio-privacy-gateway-git-rama-x.vercel.app/auth/callback")).toBe("privacy");
  });

  it("un dominio desconocido sigue cayendo en GPOS, como hasta hoy", () => {
    expect(elegirProducto("https://desconocido.example/auth/callback")).toBe("gpos");
    expect(elegirProducto("https://otra.bivelio.com/auth/callback")).toBe("gpos");
    expect(elegirProducto("")).toBe("gpos");
  });
});

describe("elegirProducto — app.untwice.com es Savings (la mudanza de las cuentas)", () => {
  it("un redirect a app.untwice.com recibe el correo de Savings, no el de GPOS", () => {
    expect(elegirProducto("https://app.untwice.com/auth/callback?next=/en/dashboard")).toBe("savings");
    expect(elegirProducto("https://app.untwice.com/auth/callback?next=%2Fes%2Fdashboard&gclid=abc")).toBe("savings");
    expect(elegirProducto("https://APP.UnTwice.com/auth/callback")).toBe("savings");
    expect(elegirProducto("https://app.untwice.com")).toBe("savings");
  });

  it("y lleva la plantilla de Savings, con el enlace al host del redirect", () => {
    const redirect = "https://app.untwice.com/auth/callback?next=/en/dashboard";
    const producto = elegirProducto(redirect);
    const marca = elegirMarca(producto, redirect, {});
    expect(marca).toBe("savings");
    expect(idiomaDe(redirect)).toBe("en");
    const enlace = construirEnlace(producto, redirect, "th_u", "signup", {});
    expect(enlace).toBe("https://app.untwice.com/auth/callback?next=%2Fen%2Fdashboard&token_hash=th_u&type=signup");

    // El mismo correo que recibe hoy un alta en savings.bivelio.com, salvo el enlace.
    const base = { accion: "signup", idioma: "en", destinatario: "a@b.example" } as const;
    const nuevo = componerCorreoAuth({ ...base, producto, marca, enlace });
    const deHoy = componerCorreoAuth({ ...base, producto: "savings", marca: "savings", enlace: "ENLACE" });
    const sinEnlace = (s: string) => s.split(enlace).join("ENLACE").split(enlace.replace(/&/g, "&amp;")).join("ENLACE");
    expect(nuevo.asunto).toBe(deHoy.asunto);
    expect(sinEnlace(nuevo.texto)).toBe(deHoy.texto);
    expect(sinEnlace(nuevo.html)).toBe(deHoy.html);
    // Y no es el de GPOS.
    const gpos = componerCorreoAuth({ ...base, producto: "gpos", marca: "gpos", enlace: "ENLACE" });
    expect(sinEnlace(nuevo.html)).not.toBe(gpos.html);
  });

  it("⛔ cuenta el HOST exacto, no que la cadena lo contenga", () => {
    // Otros hosts de untwice y parecidos: como hasta hoy, GPOS.
    expect(elegirProducto("https://untwice.com/auth/callback")).toBe("gpos");
    expect(elegirProducto("https://www.untwice.com/auth/callback")).toBe("gpos");
    expect(elegirProducto("https://app.untwice.com.otro.example/auth/callback")).toBe("gpos");
    expect(elegirProducto("https://xapp.untwice.com/auth/callback")).toBe("gpos");
    expect(elegirProducto("https://otro.example/app.untwice.com/auth/callback")).toBe("gpos");
    expect(elegirProducto("https://app.untwice.com@otro.example/auth/callback")).toBe("gpos");
    expect(elegirProducto("app.untwice.com")).toBe("gpos"); // no es una URL
    // solo https, sin puerto ni usuario, como exige callbackPorDefecto para construir enlaces
    expect(elegirProducto("http://app.untwice.com/auth/callback")).toBe("gpos");
    expect(elegirProducto("https://app.untwice.com:8443/auth/callback")).toBe("gpos");
    expect(elegirProducto("https://user@app.untwice.com/auth/callback")).toBe("gpos");
    expect(elegirProducto("javascript://app.untwice.com/%0aalert(1)")).toBe("gpos");
    expect(elegirProducto("ftp://app.untwice.com/x")).toBe("gpos");
  });

  it("⛔ un correo de Shield/Privacy o de GPOS que MENCIONA app.untwice.com no pasa a ser de Savings", () => {
    const dentro = "?next=https%3A%2F%2Fapp.untwice.com%2Fen%2Fdashboard";
    const crudo = "?next=https://app.untwice.com/en/dashboard";
    for (const q of [dentro, crudo]) {
      expect(elegirProducto(`https://shield.bivelio.com/auth/callback${q}`), q).toBe("privacy");
      expect(elegirProducto(`https://privacy.bivelio.com/auth/callback${q}`), q).toBe("privacy");
      expect(elegirProducto(`https://bivelio-shield-git-rama-x.vercel.app/auth/callback${q}`), q).toBe("privacy");
      expect(elegirProducto(`https://app.bivelio.com/auth/callback${q}`), q).toBe("gpos");
      expect(elegirProducto(`https://desconocido.example/auth/callback${q}`), q).toBe("gpos");
    }
  });
});

describe("elegirProducto — decide el HOST del redirect, no lo que venga en su query (revisión del 10-12)", () => {
  /** Las reglas tal como eran antes de esta revisión, para comparar. */
  function deAntes(redirect: string): string {
    const s = redirect.toLowerCase();
    if (s.includes("savings.bivelio.com") || s.includes("bivelio-savings")) return "savings";
    if (s.includes("privacy.bivelio.com") || s.includes("bivelio-privacy")) return "privacy";
    if (s.includes("shield.bivelio.com") || s.includes("bivelio-shield")) return "privacy";
    try {
      const u = new URL(s);
      if (u.protocol === "https:" && !u.port && !u.username && !u.password && u.hostname === "app.untwice.com") return "savings";
    } catch {
      /* no es una URL */
    }
    return "gpos";
  }

  it("⛔ un identificador de anuncio fabricado no cambia el producto de un alta en app.untwice.com", () => {
    expect(elegirProducto("https://app.untwice.com/auth/callback?next=%2Fes%2Fdashboard&gclid=bivelio-shield")).toBe("savings");
    expect(elegirProducto("https://app.untwice.com/auth/callback?next=%2Fes%2Fdashboard&gclid=bivelio-privacy")).toBe("savings");
    expect(elegirProducto("https://app.untwice.com/auth/callback?next=%2Fes%2Fdashboard&wbraid=bivelio-savings")).toBe("savings");
    expect(elegirProducto("https://app.untwice.com/auth/callback?next=/shield.bivelio.com")).toBe("savings");
    expect(elegirProducto("https://app.untwice.com/shield.bivelio.com/auth/callback")).toBe("savings");
    expect(elegirProducto("https://app.untwice.com/auth/callback#privacy.bivelio.com")).toBe("savings");
  });

  it("⛔ ni el de un redirect de otro producto: manda su host", () => {
    for (const marca of ["bivelio-savings", "bivelio-shield", "bivelio-privacy"]) {
      const q = `?next=%2Fes%2Fdashboard&gclid=${marca}`;
      expect(elegirProducto(`https://savings.bivelio.com/auth/callback${q}`), marca).toBe("savings");
      expect(elegirProducto(`https://bivelio-savings-web-git-rama-x.vercel.app/auth/callback${q}`), marca).toBe("savings");
      expect(elegirProducto(`https://shield.bivelio.com/auth/callback${q}`), marca).toBe("privacy");
      expect(elegirProducto(`https://privacy.bivelio.com/auth/callback${q}`), marca).toBe("privacy");
      expect(elegirProducto(`https://bivelio-shield-git-rama-x.vercel.app/auth/callback${q}`), marca).toBe("privacy");
      expect(elegirProducto(`https://app.bivelio.com/auth/callback${q}`), marca).toBe("gpos");
      expect(elegirProducto(`https://desconocido.example/auth/callback${q}`), marca).toBe("gpos");
    }
  });

  it("lo que hoy se clasifica por su host da lo mismo que antes, con cualquier ruta y query", () => {
    const hosts = [
      "savings.bivelio.com",
      "SAVINGS.bivelio.com",
      "bivelio-savings-web-git-rama-x.vercel.app",
      "bivelio-savings.vercel.app",
      "privacy.bivelio.com",
      "bivelio-privacy-gateway-git-rama-x.vercel.app",
      "shield.bivelio.com",
      "SHIELD.bivelio.com",
      "bivelio-shield-git-rama-x.vercel.app",
      "app.untwice.com",
      "app.bivelio.com",
      "otra.bivelio.com",
      "untwice.com",
      "desconocido.example",
      "localhost",
    ];
    const colas = [
      "",
      "/",
      "/auth/callback",
      "/auth/callback?next=/en/dashboard",
      "/auth/callback?next=%2Fes%2Fdashboard",
      "/auth/callback?next=%2Fes%2Fdashboard&gclid=abc_DEF-123",
      "/auth/callback?next=%2Fca%2Fdashboard&gbraid=g1&wbraid=w1",
      "/auth/callback?next=https%3A%2F%2Fapp.untwice.com%2Fen%2Fdashboard",
      "/auth/callback?next=https://app.untwice.com/en/dashboard",
      "/auth/callback#x",
    ];
    let comparados = 0;
    for (const esquema of ["https://", "http://"]) {
      for (const host of hosts) {
        for (const puerto of ["", ":3000"]) {
          for (const cola of colas) {
            const redirect = `${esquema}${host}${puerto}${cola}`;
            expect(elegirProducto(redirect), redirect).toBe(deAntes(redirect));
            comparados += 1;
          }
        }
      }
    }
    expect(comparados).toBe(2 * hosts.length * 2 * colas.length);
    // Y lo que no es una URL http(s): vacío, sin esquema, el site_url pelado.
    for (const redirect of ["", "savings.bivelio.com/auth/callback?next=/en/x", "privacy.bivelio.com", "shield.bivelio.com:443/auth/callback", "app.untwice.com", "/auth/callback", "no es una url"]) {
      expect(elegirProducto(redirect), redirect).toBe(deAntes(redirect));
    }
  });

  it("lo único que cambia: un nombre de producto en la ruta o en la query de OTRO host ya no decide", () => {
    // Antes, por contener la subcadena, estos tres eran savings, privacy y privacy.
    expect(elegirProducto("https://shield.bivelio.com/auth/callback?next=/savings.bivelio.com")).toBe("privacy");
    expect(elegirProducto("https://app.bivelio.com/auth/callback?gclid=bivelio-shield")).toBe("gpos");
    expect(elegirProducto("https://otro.example/privacy.bivelio.com/auth/callback")).toBe("gpos");
    expect(elegirProducto("https://savings.bivelio.com@otro.example/auth/callback")).toBe("gpos");
  });
});

describe("el callback por defecto de privacy — el interruptor del día del cambio", () => {
  const SHIELD = "https://shield.bivelio.com/auth/callback";
  afterEach(() => vi.restoreAllMocks());

  it("sin la variable (hoy) sigue siendo privacy.bivelio.com", () => {
    expect(callbackPorDefecto("privacy", {})).toBe("https://privacy.bivelio.com/auth/callback");
    expect(construirEnlace("privacy", "", "th_d", "signup", {})).toBe(
      "https://privacy.bivelio.com/auth/callback?token_hash=th_d&type=signup",
    );
  });

  it("con la variable a shield, un redirect vacío o roto cae en shield", () => {
    const env = { [VAR_CALLBACK_PRIVACY]: SHIELD };
    expect(callbackPorDefecto("privacy", env)).toBe(SHIELD);
    expect(construirEnlace("privacy", "", "th_d", "recovery", env)).toBe(`${SHIELD}?token_hash=th_d&type=recovery`);
    expect(construirEnlace("privacy", "esto-no-es-una-url", "th_d", "recovery", env)).toBe(
      `${SHIELD}?token_hash=th_d&type=recovery`,
    );
    // El origen pelado también vale: se le pone la ruta del callback.
    expect(construirEnlace("privacy", "", "th_d", "signup", { [VAR_CALLBACK_PRIVACY]: "https://shield.bivelio.com" })).toBe(
      `${SHIELD}?token_hash=th_d&type=signup`,
    );
  });

  it("la variable NUNCA pisa un redirect válido: privacy sigue llevando a privacy", () => {
    const env = { [VAR_CALLBACK_PRIVACY]: SHIELD };
    expect(construirEnlace("privacy", "https://privacy.bivelio.com/auth/callback?next=/en/d", "th_d", "signup", env)).toBe(
      "https://privacy.bivelio.com/auth/callback?next=%2Fen%2Fd&token_hash=th_d&type=signup",
    );
  });

  it("⛔ un valor que no es https a privacy/shield se ignora (y avisa): nunca enlaces a otro sitio", () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const malo of [
      "http://shield.bivelio.com/auth/callback",
      "https://shield.bivelio.com.evil.example/auth/callback",
      "https://evil.example/auth/callback",
      "https://app.bivelio.com/auth/callback",
      "https://shield.bivelio.com:8443/auth/callback",
      "https://usuario:clave@shield.bivelio.com/auth/callback",
      "javascript:alert(1)",
      "esto no es una url",
    ]) {
      expect(callbackPorDefecto("privacy", { [VAR_CALLBACK_PRIVACY]: malo }), malo).toBe(
        "https://privacy.bivelio.com/auth/callback",
      );
    }
    expect(aviso).toHaveBeenCalled();
    // El aviso nombra la variable, nunca repite su valor.
    expect(String(aviso.mock.calls[0]![0])).toContain(VAR_CALLBACK_PRIVACY);
  });

  it("la variable solo toca a privacy: savings y GPOS no se mueven", () => {
    const env = { [VAR_CALLBACK_PRIVACY]: SHIELD };
    expect(callbackPorDefecto("savings", env)).toBe("https://savings.bivelio.com/auth/callback");
    expect(callbackPorDefecto("gpos", env)).toBe("https://app.bivelio.com/auth/callback");
    expect(construirEnlace("gpos", "", "th_d", "signup", env)).toContain("https://app.bivelio.com/auth/callback?");
  });
});

describe("elegirMarca — Privacy o BiVelio Shield, según adónde lleva el enlace", () => {
  const SHIELD = { [VAR_CALLBACK_PRIVACY]: "https://shield.bivelio.com/auth/callback" };

  it("un alta en shield se presenta como BiVelio Shield", () => {
    expect(elegirMarca("privacy", "https://shield.bivelio.com/auth/callback?next=/en/dashboard", {})).toBe("shield");
    expect(elegirMarca("privacy", "https://bivelio-shield-git-rama-x.vercel.app/auth/callback", {})).toBe("shield");
  });

  it("un alta en privacy sigue siendo Privacy, aunque el interruptor ya apunte a shield", () => {
    expect(elegirMarca("privacy", "https://privacy.bivelio.com/auth/callback?next=/es/dashboard", {})).toBe("privacy");
    expect(elegirMarca("privacy", "https://privacy.bivelio.com/auth/callback", SHIELD)).toBe("privacy");
    expect(elegirMarca("privacy", "https://bivelio-privacy-gateway-git-rama-x.vercel.app/auth/callback", {})).toBe("privacy");
    // Lo que decide es el HOST, no un «shield» suelto en la query.
    expect(elegirMarca("privacy", "https://privacy.bivelio.com/auth/callback?next=/shield.bivelio.com", {})).toBe("privacy");
  });

  it("sin redirect, la marca sigue al callback por defecto (el interruptor)", () => {
    expect(elegirMarca("privacy", "", {})).toBe("privacy");
    expect(elegirMarca("privacy", null, SHIELD)).toBe("shield");
  });

  it("savings y GPOS conservan la suya pase lo que pase", () => {
    expect(elegirMarca("savings", "https://savings.bivelio.com/auth/callback", SHIELD)).toBe("savings");
    expect(elegirMarca("gpos", "https://app.bivelio.com/auth/callback", SHIELD)).toBe("gpos");
    expect(elegirMarca("gpos", "https://desconocido.example/auth/callback", SHIELD)).toBe("gpos");
  });
});

describe("idiomaDe — el locale que viaja en el redirect", () => {
  it("lo saca del next= aunque venga URL-encoded", () => {
    expect(idiomaDe("https://savings.bivelio.com/auth/callback?next=/en/dashboard")).toBe("en");
    expect(idiomaDe("https://savings.bivelio.com/auth/callback?next=%2Fvi%2Fdashboard")).toBe("vi");
    expect(idiomaDe("https://app.bivelio.com/auth/callback?next=/onboarding")).toBe("es");
  });

  it("no confunde un segmento cualquiera de dos letras que no sea idioma", () => {
    expect(idiomaDe("https://savings.bivelio.com/xx/qq?next=/zz/panel")).toBe("es");
  });
});

describe("construirEnlace — donde murió el bug del «&»", () => {
  it("con query previa usa «&»; sin query usa «?» — las dos salen válidas", () => {
    const con = construirEnlace("savings", "https://savings.bivelio.com/auth/callback?next=/en/d", "th_1", "signup");
    expect(con).toBe("https://savings.bivelio.com/auth/callback?next=%2Fen%2Fd&token_hash=th_1&type=signup");
    const sin = construirEnlace("savings", "https://savings.bivelio.com/auth/callback", "th_1", "signup");
    expect(sin).toBe("https://savings.bivelio.com/auth/callback?token_hash=th_1&type=signup");
  });

  it("el site_url pelado (el caso que producía el enlace muerto) se convierte en un callback válido", () => {
    const u = construirEnlace("gpos", "https://app.bivelio.com", "th_2", "signup");
    expect(u).toBe("https://app.bivelio.com/auth/callback?token_hash=th_2&type=signup");
  });

  it("un redirect roto o vacío cae al callback del producto", () => {
    expect(construirEnlace("savings", "", "th_3", "recovery")).toContain("https://savings.bivelio.com/auth/callback?");
    expect(construirEnlace("privacy", "esto-no-es-una-url", "th_3", "recovery")).toContain("https://privacy.bivelio.com/auth/callback?");
  });

  it("un redirect a shield lleva a shield, con su next y su idioma", () => {
    const r = "https://shield.bivelio.com/auth/callback?next=/fr/dashboard";
    expect(elegirProducto(r)).toBe("privacy");
    expect(idiomaDe(r)).toBe("fr");
    expect(construirEnlace("privacy", r, "th_4", "signup", {})).toBe(
      "https://shield.bivelio.com/auth/callback?next=%2Ffr%2Fdashboard&token_hash=th_4&type=signup",
    );
  });
});

describe("las plantillas", () => {
  it("los 12 idiomas tienen los 3 juegos completos, sin campos vacíos", () => {
    for (const accion of ["signup", "recovery", "magiclink"] as const) {
      const juego = juegoPara(accion);
      for (const idioma of IDIOMAS) {
        const t = juego[idioma];
        for (const campo of [t.asunto, t.saludo, t.cuerpo, t.boton, t.seguridad, t.ignorar]) {
          expect(campo, `${accion}/${idioma}`).toBeTruthy();
        }
      }
    }
  });

  it("un tipo de acción desconocido cae en el juego genérico, nunca sin correo", () => {
    expect(juegoPara("algo_nuevo_de_gotrue")).toBe(juegoPara("magiclink"));
  });

  it("cada producto lleva su carcasa y su pie", () => {
    const base = { accion: "signup" as const, idioma: "en" as const, enlace: "https://x.example/cb?token_hash=t&type=signup", destinatario: "a@b.com" };
    const savings = componerCorreoAuth({ ...base, producto: "savings" });
    const gpos = componerCorreoAuth({ ...base, producto: "gpos" });
    const privacy = componerCorreoAuth({ ...base, producto: "privacy" });
    // Savings es UnTwice desde el 10-12-2026: su carcasa, su logo y su sitio.
    expect(savings.html).toContain("https://app.untwice.com/correo/untwice-logo.png");
    expect(savings.html).toContain('href="https://untwice.com/en/"');
    expect(savings.html).not.toContain("#070B14");
    expect(gpos.html).toContain("#070B14"); // la carcasa oscura de GPOS
    expect(gpos.html).toContain("Governed Process");
    expect(privacy.html).toContain("privacy.bivelio.com");
  });

  it("privacy se ve EXACTAMENTE como hasta hoy: «Privacy.» + «BY BIVELIO», sin rastro de Shield", () => {
    const base = { producto: "privacy" as const, accion: "signup" as const, idioma: "es" as const, enlace: "https://privacy.bivelio.com/auth/callback?token_hash=t&type=signup", destinatario: "persona@ejemplo.com" };
    const sinMarca = componerCorreoAuth(base);
    expect(componerCorreoAuth({ ...base, marca: "privacy" })).toEqual(sinMarca);
    expect(sinMarca.html).toContain('Privacy<span style="color:#2F63D8">.</span><span');
    expect(sinMarca.html).toContain("BY BIVELIO</span></p>");
    expect(sinMarca.html).toContain('href="https://privacy.bivelio.com"');
    expect(sinMarca.html).not.toContain("Shield");
    expect(sinMarca.texto.endsWith("BiVelio · privacy.bivelio.com")).toBe(true);
  });

  it("shield: «BiVelio Shield» en la cabecera y el pie, en los 12 idiomas y los 3 juegos", () => {
    for (const accion of ["signup", "recovery", "magiclink"] as const) {
      for (const idioma of IDIOMAS) {
        const c = componerCorreoAuth({
          producto: "privacy",
          marca: "shield",
          accion,
          idioma,
          enlace: "https://shield.bivelio.com/auth/callback?token_hash=t&type=signup",
          destinatario: "persona@ejemplo.com",
        });
        const donde = `${accion}/${idioma}`;
        expect(c.html, donde).toContain('BiVelio Shield<span style="color:#2F63D8">.</span></p>');
        expect(c.html, donde).toContain('href="https://shield.bivelio.com"');
        // La marca nueva ya dice BiVelio: nada de «BiVelio Shield. BY BIVELIO».
        expect(c.html, donde).not.toContain("BY BIVELIO");
        expect(c.html, donde).not.toContain("privacy.bivelio.com");
        expect(c.html, donde).not.toContain("#070B14");
        expect(c.texto.endsWith("BiVelio Shield · shield.bivelio.com"), donde).toBe(true);
        // La copy es de la plataforma: el asunto es el mismo que en privacy.
        expect(c.asunto, donde).toBe(juegoPara(accion)[idioma].asunto);
      }
    }
  });

  it("⛔ la marca shield solo existe dentro de privacy: GPOS y savings la ignoran", () => {
    const base = { accion: "signup" as const, idioma: "en" as const, enlace: "https://x.example/cb?token_hash=t&type=signup", destinatario: "persona@ejemplo.com" };
    expect(componerCorreoAuth({ ...base, producto: "gpos", marca: "shield" })).toEqual(componerCorreoAuth({ ...base, producto: "gpos" }));
    expect(componerCorreoAuth({ ...base, producto: "savings", marca: "shield" })).toEqual(componerCorreoAuth({ ...base, producto: "savings" }));
  });

  it("⛔ el enlace va escapado en el HTML", () => {
    const c = componerCorreoAuth({
      producto: "savings",
      accion: "signup",
      idioma: "es",
      enlace: 'https://x.example/cb?a="><script>alert(1)</script>',
      destinatario: "a@b.com",
    });
    expect(c.html).not.toContain("<script>");
  });

  it("reauthentication sin enlace muestra el código", () => {
    const c = componerCorreoAuth({
      producto: "savings",
      accion: "reauthentication",
      idioma: "en",
      enlace: "",
      codigo: "123456",
      destinatario: "a@b.com",
    });
    expect(c.html).toContain("123456");
    expect(c.texto).toContain("123456");
  });
});

describe("enviosDe — a quién va cada correo (y el cambio de correo, con sus nombres al revés)", () => {
  const ACTUAL = "actual@ejemplo.com";
  const NUEVA = "nueva@ejemplo.com";
  const REDIRECT = "https://savings.bivelio.com/auth/callback?next=/es/dashboard";

  /**
   * Una carga de email_change tal como la manda GoTrue. Con «Secure email
   * change» (ON): token = código de la ACTUAL, token_hash = hash de la NUEVA,
   * token_new = código de la NUEVA, token_hash_new = hash de la ACTUAL. Sin él
   * (OFF): token y token_hash, los dos de la NUEVA.
   */
  function cambio(seguro: boolean, user: CargaHook["user"] = { email: ACTUAL, new_email: NUEVA }): CargaHook {
    return {
      user,
      email_data: seguro
        ? {
            token: "111111",
            token_hash: "th_de_la_nueva",
            token_new: "222222",
            token_hash_new: "th_de_la_actual",
            redirect_to: REDIRECT,
            email_action_type: "email_change",
            site_url: "https://app.bivelio.com",
          }
        : {
            token: "333333",
            token_hash: "th_de_la_nueva",
            redirect_to: REDIRECT,
            email_action_type: "email_change",
            site_url: "https://app.bivelio.com",
          },
    };
  }

  it("Secure email change ACTIVADO: dos correos, primero la nueva, cada uno con su pareja cruzada", () => {
    expect(enviosDe(cambio(true))).toEqual([
      { destinatario: NUEVA, tokenHash: "th_de_la_nueva", codigo: "222222", papel: "nuevo" },
      { destinatario: ACTUAL, tokenHash: "th_de_la_actual", codigo: "111111", papel: "actual" },
    ]);
  });

  it("⛔ token_hash_new NUNCA va a la nueva, ni token_hash a la actual (los nombres engañan)", () => {
    const envios = enviosDe(cambio(true));
    const aLaNueva = envios.filter((e) => e.destinatario === NUEVA);
    const aLaActual = envios.filter((e) => e.destinatario === ACTUAL);
    expect(aLaNueva).toHaveLength(1);
    expect(aLaActual).toHaveLength(1);
    expect(aLaNueva[0]!.tokenHash).not.toBe("th_de_la_actual"); // token_hash_new
    expect(aLaNueva[0]!.codigo).not.toBe("111111"); // token
    expect(aLaActual[0]!.tokenHash).not.toBe("th_de_la_nueva"); // token_hash
    expect(aLaActual[0]!.codigo).not.toBe("222222"); // token_new
    // Y los dos enlaces verifican como email_change, cada uno con SU hash.
    for (const e of envios) {
      const enlace = new URL(construirEnlace("savings", REDIRECT, e.tokenHash, "email_change", {}));
      expect(enlace.searchParams.get("type")).toBe("email_change");
      expect(enlace.searchParams.get("token_hash")).toBe(e.destinatario === NUEVA ? "th_de_la_nueva" : "th_de_la_actual");
    }
  });

  it("Secure email change DESACTIVADO: un solo correo, a la nueva, con token y token_hash", () => {
    expect(enviosDe(cambio(false))).toEqual([
      { destinatario: NUEVA, tokenHash: "th_de_la_nueva", codigo: "333333", papel: "nuevo" },
    ]);
    // La doc admite también token_new en vez de token cuando solo hay una pareja.
    const soloNew = cambio(false);
    soloNew.email_data = { ...soloNew.email_data, token: undefined, token_new: "444444" };
    expect(enviosDe(soloNew)[0]!.codigo).toBe("444444");
  });

  it("DESACTIVADO y sin dirección actual (cuenta de teléfono que añade correo): a la nueva igual", () => {
    expect(enviosDe(cambio(false, { new_email: NUEVA }))).toEqual([
      { destinatario: NUEVA, tokenHash: "th_de_la_nueva", codigo: "333333", papel: "nuevo" },
    ]);
  });

  it("⛔ sin user.new_email no sale NADA: nunca se cae a user.email", () => {
    expect(enviosDe(cambio(true, { email: ACTUAL }))).toEqual([]);
    expect(enviosDe(cambio(false, { email: ACTUAL }))).toEqual([]);
    expect(enviosDe(cambio(false, { email: ACTUAL, new_email: "" }))).toEqual([]);
    expect(enviosDe(cambio(true, {}))).toEqual([]);
    expect(enviosDe({ email_data: cambio(true).email_data })).toEqual([]);
  });

  it("⛔ ACTIVADO sin dirección actual: tampoco sale nada (el cambio no podría completarse)", () => {
    expect(enviosDe(cambio(true, { new_email: NUEVA }))).toEqual([]);
  });

  it("las demás acciones, exactamente como siempre: uno a user.email con token_hash y token", () => {
    for (const accion of ["signup", "recovery", "magiclink", "invite", "email", "algo_nuevo_de_gotrue"]) {
      const carga: CargaHook = {
        user: { email: ACTUAL },
        email_data: { token: "123456", token_hash: "th_x", redirect_to: REDIRECT, email_action_type: accion },
      };
      expect(enviosDe(carga), accion).toEqual([{ destinatario: ACTUAL, tokenHash: "th_x", codigo: "123456", papel: "unico" }]);
    }
    // reauthentication: sin token_hash, el código.
    expect(
      enviosDe({ user: { email: ACTUAL }, email_data: { token: "654321", email_action_type: "reauthentication" } }),
    ).toEqual([{ destinatario: ACTUAL, tokenHash: "", codigo: "654321", papel: "unico" }]);
  });

  it("⛔ un cambio de correo a medias (new_email en la carga) no desvía las demás acciones", () => {
    // GoTrue serializa el usuario entero: si hay un cambio pendiente, new_email
    // viene también en una recuperación, un magic link… Esos siguen yendo a la actual.
    for (const accion of ["signup", "recovery", "magiclink", "invite", "reauthentication"]) {
      const carga: CargaHook = {
        user: { email: ACTUAL, new_email: NUEVA },
        email_data: { token: "123456", token_hash: "th_x", token_new: "999999", token_hash_new: "th_y", email_action_type: accion },
      };
      expect(enviosDe(carga), accion).toEqual([{ destinatario: ACTUAL, tokenHash: "th_x", codigo: "123456", papel: "unico" }]);
    }
  });

  it("sin user.email, las demás acciones no mandan nada (la ruta responde 400, como siempre)", () => {
    expect(enviosDe({ email_data: { token_hash: "th_x", email_action_type: "signup" } })).toEqual([]);
    expect(enviosDe({ user: { email: "" }, email_data: { token_hash: "th_x", email_action_type: "recovery" } })).toEqual([]);
  });
});
