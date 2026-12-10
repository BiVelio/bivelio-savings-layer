import { describe, expect, it, vi } from "vitest";

/**
 * /api/skill/descargar SIN SESIÓN: AL ACCESO, EN EL IDIOMA DE LA PÁGINA DE ORIGEN.
 *
 * Con la fase 3A, el botón «Descargar el skill» de savings.bivelio.com va
 * directo a https://app.untwice.com/api/skill/descargar (EnlaceConSesion), con
 * el idioma de la página en `?idioma=`. Quien no tiene sesión allí va al
 * acceso: con `?idioma=` válido, a `/{idioma}/login`, porque en app.untwice.com
 * no hay cookie NEXT_LOCALE y next-intl elegiría por el navegador. Sin él, o
 * con un valor que no es uno de los doce, `/login` como siempre. Siempre en el
 * MISMO host y con el `next` de siempre.
 */

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    throw new Error("sin sesión no se registra nada");
  },
}));

const { GET } = await import("./route");

async function acceso(url: string) {
  const r = await GET(new Request(url) as never);
  return { status: r.status, location: r.headers.get("location") };
}

describe("/api/skill/descargar sin sesión", () => {
  it("con ?idioma= de la lista, al acceso en ese idioma, en el mismo host", async () => {
    for (const idioma of ["es", "ca", "fr", "vi"]) {
      expect(await acceso(`https://app.untwice.com/api/skill/descargar?idioma=${idioma}`)).toEqual({
        status: 302,
        location: `https://app.untwice.com/${idioma}/login?next=%2Fapi%2Fskill%2Fdescargar`,
      });
    }
  });

  it("sin ?idioma=, o con uno que no es de la lista, /login como siempre", async () => {
    for (const consulta of ["", "?idioma=", "?idioma=ja", "?idioma=ES", "?idioma=..%2Fevil", "?idioma=%2F%2Fevil.com"]) {
      expect(await acceso(`https://savings.bivelio.com/api/skill/descargar${consulta}`), consulta).toEqual({
        status: 302,
        location: "https://savings.bivelio.com/login?next=%2Fapi%2Fskill%2Fdescargar",
      });
    }
  });
});
