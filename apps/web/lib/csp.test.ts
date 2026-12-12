/**
 * La CSP de la web se escribe en `next.config.mjs` y nadie la probaba: el gtag
 * de Google Ads mandaba pings a hosts que no estaban en la lista y el navegador
 * los bloqueaba en silencio (tres errores de consola en cada alta, 14-09).
 *
 * Esta prueba lee la cabecera tal y como la produce el config —no una copia—
 * y fija lo decidido el 16-09: `ad.doubleclick.net` puede recibir pings (fetch
 * e imagen) pero nunca ejecutar script; lo del 17-11: la imagen de remarketing
 * a www.google.<país> de los mercados pasa, también sin script; lo del 18-11:
 * la insignia de Product Hunt pasa como imagen y solo como imagen; lo del 30-11:
 * la de Peerlist, igual; y los candados estructurales no se relajan por accidente.
 */
import { describe, expect, it } from "vitest";

import { PLATAFORMAS } from "./plataformas-de-lanzamiento";

// El config exporta el resultado de withNextIntl(nextConfig); `headers()` sigue
// siendo la función nuestra.
import config from "../next.config.mjs";

type Cabecera = { key: string; value: string };

async function csp(): Promise<Record<string, string[]>> {
  const reglas = await (config as { headers: () => Promise<{ headers: Cabecera[] }[]> }).headers();
  const cab = reglas[0].headers.find((h) => h.key === "Content-Security-Policy");
  expect(cab, "la CSP tiene que estar en las cabeceras de /:path*").toBeDefined();
  const dirs: Record<string, string[]> = {};
  for (const trozo of cab!.value.split(";")) {
    const [nombre, ...valores] = trozo.trim().split(/\s+/);
    if (nombre) dirs[nombre] = valores;
  }
  return dirs;
}

describe("CSP de la web", () => {
  it("deja pasar los pings de Google Ads, incluido ad.doubleclick.net (decisión del 16-09)", async () => {
    const d = await csp();
    for (const host of [
      "https://www.google.com",
      "https://www.googleadservices.com",
      "https://googleads.g.doubleclick.net",
      "https://ad.doubleclick.net",
    ]) {
      expect(d["connect-src"], `connect-src debe incluir ${host}`).toContain(host);
      expect(d["img-src"], `img-src debe incluir ${host}`).toContain(host);
    }
  });

  it("deja pasar la imagen de remarketing a www.google.<país> de los mercados (decisión del 17-11)", async () => {
    const d = await csp();
    // El gtag la pide al Google del país de quien visita: desde Andorra,
    // www.google.ad; desde España, www.google.es. Muestra de los 12 idiomas.
    for (const tld of ["es", "ad", "fr", "de", "it", "pt", "com.br", "nl", "pl", "com.tr", "com.vn", "co.id", "co.uk", "com.mx"]) {
      const host = `https://www.google.${tld}`;
      expect(d["img-src"], `img-src debe incluir ${host}`).toContain(host);
      expect(d["connect-src"], `connect-src debe incluir ${host}`).toContain(host);
      expect(d["script-src"], `${host} nunca sirve script`).not.toContain(host);
    }
  });

  it("deja pasar la insignia de Product Hunt solo como imagen (18-11, lanzamiento del 22-11)", async () => {
    const d = await csp();
    const host = "https://api.producthunt.com";
    expect(d["img-src"], `img-src debe incluir ${host}`).toContain(host);
    // Una imagen, nada más: ni script, ni fetch, ni marcos, ni ningún otro host de PH.
    for (const dir of ["script-src", "connect-src", "default-src", "style-src", "font-src"]) {
      expect(d[dir] ?? [], `${dir} no debe nombrar Product Hunt`).not.toEqual(expect.arrayContaining([expect.stringMatching(/producthunt/)]));
    }
    expect(d["img-src"]!.filter((v) => /producthunt/.test(v))).toEqual([host]);
  });

  it("deja pasar la insignia de Peerlist solo como imagen (30-11; desde el 7-12, «#1 Project of the Week»)", async () => {
    const d = await csp();
    // La sirve Peerlist desde su CloudFront; la del recuento (peerlist.io) ya no se pide.
    const host = "https://dqy38fnwh4fqs.cloudfront.net";
    expect(d["img-src"], `img-src debe incluir ${host}`).toContain(host);
    // Una imagen, nada más: ni script, ni fetch, ni marcos, ni ningún otro host de Peerlist.
    for (const dir of ["script-src", "connect-src", "default-src", "style-src", "font-src", "frame-src"]) {
      expect(d[dir] ?? [], `${dir} no debe nombrar Peerlist`).not.toEqual(expect.arrayContaining([expect.stringMatching(/peerlist|cloudfront/)]));
    }
    expect(d["img-src"]!.filter((v) => /peerlist|cloudfront/.test(v))).toEqual([host]);
  });

  it("cada insignia viva del registro de plataformas se pide a un host que img-src deja pasar", async () => {
    const d = await csp();
    const vivas = PLATAFORMAS.flatMap((p) => (p.insigniaEnVivo ? [p.insigniaEnVivo.claro, p.insigniaEnVivo.oscuro] : []));
    expect(vivas.length).toBeGreaterThan(0);
    for (const url of vivas) expect(d["img-src"], url).toContain(new URL(url).origin);
  });

  it("las plataformas de lanzamiento no abren nada más (20-11 y 30-11): ni DevHunt ni ningún otro host nuevo", async () => {
    const d = await csp();
    // La franja y el carrusel no cargan nada de las plataformas (iconos en
    // línea, miniatura propia); su guion en línea entra por el 'unsafe-inline'
    // que ya había, sin nonce ni hash. Lo único que se pide fuera son las
    // insignias vivas (Product Hunt y Peerlist), como imagen.
    for (const valores of Object.values(d)) expect(valores.join(" ")).not.toMatch(/devhunt/i);
    expect(d["script-src"]).toContain("'unsafe-inline'");
    expect(d["img-src"]!.filter((v) => /producthunt/.test(v))).toEqual(["https://api.producthunt.com"]);
    const deTerceros = d["img-src"]!.filter((v) => /^https:/.test(v) && !/google|doubleclick|googletagmanager|googleadservices/.test(v));
    // 09-12-2026 (nivel 2a): untwice.com, la web de la marca, sirve el arte del
    // castillo (propietario: se referencia, no se copia a este repositorio público).
    expect(deTerceros).toEqual(["https://api.producthunt.com", "https://dqy38fnwh4fqs.cloudfront.net", "https://untwice.com"]);
  });

  it("untwice.com solo sirve imágenes: ni script, ni fetch, ni marcos, ni fuentes", async () => {
    const d = await csp();
    expect(d["img-src"]).toContain("https://untwice.com");
    for (const [directiva, valores] of Object.entries(d)) {
      if (directiva !== "img-src") expect(valores.join(" "), directiva).not.toMatch(/untwice/i);
    }
  });

  it("ad.doubleclick.net solo recibe pings: nunca sirve script", async () => {
    const d = await csp();
    expect(d["script-src"]).not.toContain("https://ad.doubleclick.net");
    expect(d["script-src"]).not.toContain("https://www.google.com");
  });

  it("los candados estructurales siguen cerrados", async () => {
    const d = await csp();
    expect(d["default-src"]).toEqual(["'self'"]);
    expect(d["frame-ancestors"]).toEqual(["'none'"]);
    expect(d["object-src"]).toEqual(["'none'"]);
    expect(d["base-uri"]).toEqual(["'self'"]);
    expect(d["form-action"]).toEqual(["'self'"]);
    expect(d["upgrade-insecure-requests"]).toEqual([]);
    // Ningún comodín: cada host se nombra entero.
    for (const valores of Object.values(d)) for (const v of valores) expect(v).not.toMatch(/\*/);
  });
});

/**
 * PERMISSIONS-POLICY SIN `interest-cohort` (12-12-2026, auditoría final de
 * app.untwice.com). FLoC ya no existe: Chrome no reconoce la directiva y
 * avisaba en la consola de cada carga («Error with Permissions-Policy header:
 * Unrecognized feature: 'interest-cohort'»). Las tres que sí apagan algo
 * siguen.
 */
describe("Permissions-Policy de la web", () => {
  it("apaga cámara, micrófono y geolocalización, y ya no nombra interest-cohort", async () => {
    const reglas = await (config as { headers: () => Promise<{ headers: Cabecera[] }[]> }).headers();
    const cab = reglas[0].headers.find((h) => h.key === "Permissions-Policy");
    expect(cab?.value).toBe("camera=(), microphone=(), geolocation=()");
    expect(cab?.value).not.toMatch(/interest-cohort/);
  });
});
