import { readFileSync } from "node:fs";

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

/**
 * «REVISA TU BANDEJA» YA NO ES UN CALLEJÓN SIN SALIDA (CEO, 12-12-2026: no
 * estaba registrado, pidió restablecer la contraseña y esperó un correo que no
 * llegó; «debería decir que esta dirección no existe»).
 *
 * Esta pantalla no dice si la dirección tiene cuenta (la tarjeta es la misma
 * para cualquiera; la cuenta es la de BiVelio, compartida con otros
 * productos). Otras sí lo dejan ver —el alta, con «Ya tienes una cuenta»—:
 * decirlo aquí es decisión del CEO (app/components/acceso/correo-del-alta.ts).
 * Lo que la tarjeta hace es decir qué hacer:
 *   · `auth.resetNoAccountHint`: «¿No te llega nada en unos minutos? Puede que
 *     aún no tengas cuenta con este correo.» Una pregunta y una frase, con
 *     «puede que»: es la misma para cualquier dirección;
 *   · `auth.resetCreateAccount`: «Crear una cuenta», el botón al alta con la
 *     dirección ya escrita (app/components/acceso/correo-del-alta.ts).
 *
 * En los doce idiomas, con el tratamiento de las pantallas de acceso de cada
 * uno (vous, du, tu… lo vigila también un-solo-tratamiento.test.ts), sin un
 * apóstrofo recto delante de «<» o «{» (apostrofo-icu.test.ts) y sin una
 * palabra que se parta por su guion a 320 px («E-» / «Mail», «peut-» /
 * «être»: la auditoría del 12-12, #683): los compuestos llevan el guion que
 * no corta, U+2011, como «BV‑SALA» (Geist lo tiene: comprobado con
 * CSS.getPlatformFontsForNode).
 */

const LOCALES = ["en", "es", "ca", "fr", "it", "de", "pt", "tr", "nl", "pl", "id", "vi"] as const;
type Mensajes = { auth: Record<string, unknown> };
const cargar = (loc: string): Mensajes => JSON.parse(readFileSync(new URL(`./${loc}.json`, import.meta.url), "utf8"));

/** Lo que dice cada idioma, tal cual (para que un cambio se vea en la revisión). */
const TEXTOS: Record<(typeof LOCALES)[number], { nota: string; boton: string }> = {
  en: { nota: "No email in a few minutes? You may not have an account with this address yet.", boton: "Create an account" },
  es: { nota: "¿No te llega nada en unos minutos? Puede que aún no tengas cuenta con este correo.", boton: "Crear una cuenta" },
  ca: { nota: "No t’arriba res en uns minuts? Potser encara no tens compte amb aquest correu.", boton: "Crea un compte" },
  fr: { nota: "Rien reçu d’ici quelques minutes ? Vous n’avez peut‑être pas encore de compte avec cette adresse.", boton: "Créer un compte" },
  it: { nota: "Non ti arriva niente entro qualche minuto? Forse non hai ancora un account con questo indirizzo.", boton: "Crea un account" },
  de: { nota: "Nach ein paar Minuten noch keine E‑Mail? Vielleicht hast du mit dieser Adresse noch kein Konto.", boton: "Konto erstellen" },
  pt: { nota: "Não te chegou nada ao fim de alguns minutos? Talvez ainda não tenhas conta com este endereço.", boton: "Criar uma conta" },
  tr: { nota: "Birkaç dakika içinde e‑posta gelmedi mi? Bu adresle henüz bir hesabınız olmayabilir.", boton: "Hesap oluştur" },
  nl: { nota: "Na een paar minuten nog geen e‑mail? Misschien heb je nog geen account met dit adres.", boton: "Account aanmaken" },
  pl: { nota: "Nic nie przyszło w ciągu kilku minut? Być może nie masz jeszcze konta na ten adres.", boton: "Załóż konto" },
  id: { nota: "Belum ada email setelah beberapa menit? Mungkin Anda belum punya akun dengan alamat ini.", boton: "Buat akun" },
  vi: { nota: "Sau vài phút vẫn chưa nhận được email? Có thể bạn chưa có tài khoản với địa chỉ này.", boton: "Tạo tài khoản" },
};

describe("la recuperación sin cuenta: la nota y el botón, en los doce idiomas", () => {
  for (const loc of LOCALES) {
    it(`${loc}: las dos claves existen, se formatean y dicen lo suyo`, () => {
      const mensajes = cargar(loc);
      expect(typeof mensajes.auth.resetNoAccountHint, "resetNoAccountHint").toBe("string");
      expect(typeof mensajes.auth.resetCreateAccount, "resetCreateAccount").toBe("string");
      const t = createTranslator({ locale: loc, messages: mensajes as never, namespace: "auth" as never }) as unknown as (k: string) => string;
      const nota = t("resetNoAccountHint");
      const boton = t("resetCreateAccount");
      expect(nota).toBe(TEXTOS[loc].nota);
      expect(boton).toBe(TEXTOS[loc].boton);
      // Sin variables, etiquetas ni apóstrofos rectos que ICU leería como comillas.
      for (const v of [mensajes.auth.resetNoAccountHint, mensajes.auth.resetCreateAccount] as string[]) {
        expect(v).not.toMatch(/[{}<>]/);
        expect(v).not.toMatch(/'/);
      }
      // Una pregunta y una frase; el botón, corto, sin flecha y sin punto.
      expect(nota.split(/[?？]/)).toHaveLength(2);
      expect(nota.trim().endsWith(".")).toBe(true);
      expect(boton.length).toBeLessThanOrEqual(24);
      expect(boton).not.toMatch(/[→.]/);
    });
  }

  it("ninguna palabra se parte por su guion: entre dos letras, U+2011 y nunca el guion corriente", () => {
    for (const loc of LOCALES) {
      const { auth } = cargar(loc);
      for (const clave of ["resetNoAccountHint", "resetCreateAccount"]) {
        expect(auth[clave] as string, `${loc}.${clave}`).not.toMatch(/\p{L}[-\u2010]\p{L}/u);
      }
    }
    expect(TEXTOS.de.nota).toContain("E\u2011Mail");
    expect(TEXTOS.nl.nota).toContain("e\u2011mail");
    expect(TEXTOS.tr.nota).toContain("e\u2011posta");
    expect(TEXTOS.fr.nota).toContain("peut\u2011être");
  });

  it("la nota no dice que la dirección no exista: lo deja en «puede que» (la misma para cualquier dirección)", () => {
    expect(TEXTOS.en.nota).toMatch(/\bmay not\b/);
    expect(TEXTOS.es.nota).toMatch(/\bPuede que\b/);
    for (const loc of LOCALES) {
      expect(TEXTOS[loc].nota, loc).not.toMatch(/does not exist|doesn['’]t exist|not registered|no existe|no está registrad/i);
    }
  });

  it("cada idioma, en su tratamiento de las pantallas de acceso", () => {
    expect(TEXTOS.fr.nota).toMatch(/\bVous\b/);
    expect(TEXTOS.de.nota).toMatch(/\bdu\b/);
    expect(TEXTOS.de.nota).not.toMatch(/\b(?:Sie|Ihr|Ihnen)\b/);
    expect(TEXTOS.ca.nota).toMatch(/\btens\b/);
    expect(TEXTOS.es.nota).toMatch(/\btengas\b/);
    expect(TEXTOS.it.nota).toMatch(/\bhai\b/);
    expect(TEXTOS.pt.nota).toMatch(/\btenhas\b/);
    expect(TEXTOS.nl.nota).toMatch(/\bje\b/);
    expect(TEXTOS.tr.nota).toMatch(/hesabınız/);
    expect(TEXTOS.id.nota).toMatch(/\bAnda\b/);
    expect(TEXTOS.vi.nota).toMatch(/\bbạn\b/);
  });

  it("van juntas, tras la etiqueta de la dirección de la tarjeta, en todos los idiomas", () => {
    for (const loc of LOCALES) {
      const claves = Object.keys(cargar(loc).auth);
      const i = claves.indexOf("sentEmailLabel");
      expect(claves.slice(i, i + 3), loc).toEqual(["sentEmailLabel", "resetNoAccountHint", "resetCreateAccount"]);
    }
  });
});
