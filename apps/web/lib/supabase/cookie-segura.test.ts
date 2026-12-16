import type { CookieOptions } from "@supabase/ssr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * APP-07 (auditoría del 15-12-2026) · LA COOKIE DE SESIÓN LLEVA `Secure` CUANDO
 * LA PÁGINA VA POR HTTPS, Y NADA MÁS CAMBIA: ni el nombre, ni el dominio, ni la
 * ruta, ni lo que dura. Con la librería de verdad escribiendo la cookie.
 *
 * Se mira la del `code-verifier`, que es la única que se escribe sin hablar con
 * Supabase; las opciones son las mismas para la de la sesión (se calculan en un
 * solo sitio de @supabase/ssr).
 */

type Escrita = { name: string; value: string; options: CookieOptions };
const visto = vi.hoisted(() => ({ cookies: [] as unknown[], cabeceras: {} as Record<string, string> }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [],
    set: (name: string, value: string, options: unknown) => visto.cookies.push({ name, value, options }),
  }),
  headers: async () => new Headers(visto.cabeceras),
}));
// La librería guarda el primer cliente de navegador que crea; aquí hace falta uno por caso.
vi.mock("@supabase/ssr", async (original) => {
  const ssr = await original<typeof import("@supabase/ssr")>();
  const createBrowserClient = (url: string, clave: string, opciones: object) =>
    ssr.createBrowserClient(url, clave, { ...opciones, isSingleton: false });
  return { ...ssr, createBrowserClient };
});

const PROYECTO = "https://proyecto-de-prueba.supabase.co";
const NOMBRE = "sb-proyecto-de-prueba-auth-token-code-verifier";
/** Lo que pone @supabase/ssr 0.12.3 cuando no se le dice nada: lo que tienen las cookies de hoy. */
const DE_SIEMPRE = { path: "/", sameSite: "lax", httpOnly: false, maxAge: 400 * 24 * 60 * 60 };

/** Empezar un acceso OAuth guarda el `code-verifier` y no sale a la red. */
type ClienteDeAuth = { auth: { signInWithOAuth: (o: { provider: "github"; options: { skipBrowserRedirect: true } }) => Promise<unknown> } };
const escribir = (c: ClienteDeAuth) => c.auth.signInWithOAuth({ provider: "github", options: { skipBrowserRedirect: true } });

beforeEach(() => {
  vi.resetModules();
  visto.cookies = [];
  visto.cabeceras = {};
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", PROYECTO);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-de-prueba");
  // supabase-js pide un WebSocket al crear el cliente y Node 20 no lo trae (ver independencia.test.ts).
  vi.stubGlobal("WebSocket", class {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("en las rutas (lib/supabase/server.ts)", () => {
  const escritas = async (cabeceras: Record<string, string>) => {
    visto.cookies = [];
    visto.cabeceras = cabeceras;
    const { createClient } = await import("./server");
    await escribir(await createClient());
    return visto.cookies as Escrita[];
  };

  it("por HTTPS: las opciones de siempre más `secure`", async () => {
    const [cookie, ...mas] = await escritas({ "x-forwarded-proto": "https" });
    expect(mas).toEqual([]);
    expect(cookie!.name).toBe(NOMBRE);
    expect(cookie!.options).toEqual({ ...DE_SIEMPRE, secure: true });
    // Varios proxies delante: cuenta el que habló con el navegador, el primero.
    expect((await escritas({ "x-forwarded-proto": "https,http" }))[0]!.options).toMatchObject({ secure: true });
  });

  it("por http://localhost (o sin la cabecera): las de siempre, sin `secure`", async () => {
    const casos: Record<string, string>[] = [{ "x-forwarded-proto": "http" }, {}];
    for (const cabeceras of casos) {
      const [cookie] = await escritas(cabeceras);
      expect(cookie!.name).toBe(NOMBRE);
      expect(cookie!.options).toEqual(DE_SIEMPRE);
    }
  });
});

describe("en el navegador (lib/supabase/client.ts)", () => {
  /** Un navegador mínimo: guarda lo que se asigna a `document.cookie`. */
  const escritas = async (protocolo: "https:" | "http:") => {
    const guardadas: string[] = [];
    const document = {
      get cookie() {
        return "";
      },
      set cookie(v: string) {
        guardadas.push(v);
      },
      addEventListener() {},
      visibilityState: "hidden",
    };
    const location = { protocol: protocolo, href: `${protocolo}//localhost/`, origin: `${protocolo}//localhost` };
    vi.stubGlobal("document", document);
    vi.stubGlobal("window", { document, location, addEventListener() {}, removeEventListener() {} });
    const { createClient } = await import("./client");
    await escribir(createClient());
    return guardadas;
  };

  it("por HTTPS: la cookie de siempre más `Secure`", async () => {
    const [cookie, ...mas] = await escritas("https:");
    expect(mas).toEqual([]);
    expect(cookie).toMatch(new RegExp(`^${NOMBRE}=base64-[^;]+; Max-Age=${DE_SIEMPRE.maxAge}; Path=/; Secure; SameSite=Lax$`));
  });

  it("en http://localhost: la de siempre, sin `Secure` (Safari la descartaría)", async () => {
    const [cookie] = await escritas("http:");
    expect(cookie).toMatch(new RegExp(`^${NOMBRE}=base64-[^;]+; Max-Age=${DE_SIEMPRE.maxAge}; Path=/; SameSite=Lax$`));
  });
});
