import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * NINGÚN NOMBRE DE SOCIO EN EL REPOSITORIO PÚBLICO. Los nombres de los
 * programas viven solo en la base (bvsala.startups_comunidades.nombre), y la
 * lista para comprobarlo tampoco vive aquí: sería publicarla. Quien la tiene
 * (el registro privado de socios) la pasa por el entorno al correr las pruebas:
 *
 *   BVSALA_PRUEBA_NOMBRES_PRIVADOS="Nombre uno,Nombre dos" npx vitest run apps/web/lib/startups
 *
 * Sin la variable, la prueba se salta. Lo que sí corre siempre: que lo que el
 * código pinta no tiene por dónde llevar el nombre de una comunidad (el correo
 * y la respuesta del formulario, con un nombre centinela, en acciones.test.ts y
 * correo/startups.test.ts).
 */
const NOMBRES = (process.env.BVSALA_PRUEBA_NOMBRES_PRIVADOS ?? "")
  .split(",")
  .map((n) => n.trim().toLowerCase())
  .filter((n) => n.length >= 2);

const raiz = new URL("../../../../", import.meta.url);
const leer = (ruta: string) => readFileSync(new URL(ruta, raiz), "utf8");
const deCarpeta = (carpeta: string) =>
  readdirSync(new URL(carpeta, raiz), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(ts|tsx|sql|json|md|css)$/.test(e.name))
    .map((e) => `${e.parentPath.slice(new URL(".", raiz).pathname.length)}/${e.name}`.replace(/^\/+/, ""));

const FICHEROS = [
  ...deCarpeta("apps/web/lib/startups"),
  ...deCarpeta("apps/web/app/[locale]/dashboard/startups"),
  ...deCarpeta("apps/web/app/[locale]/startups"),
  ...deCarpeta("apps/web/app/api/startups"),
  "apps/web/lib/correo/startups.ts",
  "apps/web/lib/correo/textos-startups.ts",
  "apps/web/lib/correo/startups.test.ts",
  "apps/web/lib/correo/aviso-renovacion.ts",
  "apps/web/lib/correo/textos-aviso-renovacion.ts",
  "apps/web/lib/correo/aviso-renovacion.test.ts",
  "apps/web/app/api/startups-avisos.test.ts",
  "apps/web/app/api/startups-consola.test.ts",
  "apps/web/app/api/checkout-startups-consola.test.ts",
  "apps/web/app/[locale]/dashboard/startups-consola.test.ts",
  "apps/web/README.md",
  "apps/web/.env.local.example",
  "db/README.md",
  "db/migrations/0038_startups_consola.sql",
  ...["ca", "de", "en", "es", "fr", "id", "it", "nl", "pl", "pt", "tr", "vi"].map((l) => `apps/web/messages/${l}.json`),
];

/** Una palabra entera (o una frase), sin distinguir mayúsculas: «ab» no casa dentro de «cabal». */
const casa = (texto: string, nombre: string) =>
  new RegExp(`(^|[^\\p{L}\\p{N}])${nombre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(texto);

describe("ningún nombre de socio en el repositorio público", () => {
  it("la lista de ficheros de la consola existe (si no, la prueba no mira nada)", () => {
    expect(FICHEROS.length).toBeGreaterThan(30);
    for (const f of FICHEROS) expect(() => leer(f), f).not.toThrow();
  });

  it.skipIf(NOMBRES.length === 0)("ninguno de los nombres del registro privado (BVSALA_PRUEBA_NOMBRES_PRIVADOS) aparece", () => {
    const hallados: string[] = [];
    for (const f of FICHEROS) {
      const texto = leer(f);
      for (const n of NOMBRES) if (casa(texto, n)) hallados.push(`${f}: ${n}`);
    }
    expect(hallados).toEqual([]);
  });
});
