import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

// Root layout is intentionally a pass-through: the <html>/<body> element, the
// pre-paint theme script and the next-intl provider all live in
// app/[locale]/layout.tsx (the active locale drives <html lang/dir>). Every page
// route lives under [locale]; the API, auth and revocation route handlers render
// no layout, so nothing outside [locale] needs an <html> shell.
export const metadata: Metadata = {
  metadataBase: new URL("https://savings.bivelio.com"),
  title: "UnTwice by BiVelio",
  description:
    "UnTwice by BiVelio (formerly BiVelio Savings Layer) — a provider-neutral LLM cost optimizer. Verify the savings on your own data, then sign in to UnTwice Cloud.",
  // NO hay `robots: noindex` global. Lo hubo, y silenciaba el sitio entero: la
  // landing de los 12 idiomas servía `noindex, nofollow`, que no es "no me
  // encuentran" sino "prohíbo indexarme y seguir mis enlaces". El bloqueo se
  // aplica ahora SOLO donde toca — el shell del dashboard y las tres pantallas
  // de auth lo declaran en su propio metadata.
  // LA MARCA DE RUTA DE UNTWICE, la misma que enseña untwice.com en la pestaña
  // (11-12-2026; antes, la «S» degradada de Savings, cuyos ficheros siguen en
  // public/brand/ por si algo de fuera los enlaza). Nombres NUEVOS a propósito:
  // un navegador que guardó el PNG viejo no reutiliza su caché. El SVG
  // lleva el trazo de untwice.com; el PNG de 32 y el .ico, uno algo más grueso
  // para que la ruta no se deshaga a 16-32 px. El de Apple lleva fondo blanco
  // opaco porque iOS pinta la transparencia de negro. public/favicon.ico (el
  // que piden Bing y las vistas previas sin leer el <head>) es del mismo juego.
  // Lo fija app/iconos-untwice.test.ts.
  icons: {
    icon: [
      { url: "/brand/untwice-favicon.svg", type: "image/svg+xml" },
      { url: "/brand/untwice-favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/untwice-favicon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: { url: "/brand/untwice-apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
};

// Color con el que se tiñe la barra de direcciones del móvil. Un solo valor:
// esta superficie es de día, así que no procede el par light/dark que
// declara bivelio.com (cuyo tema tampoco conmuta ya, pero mantiene ambos).
// Las pantallas de acceso, que tienen modo noche (11-12-2026), anteponen el
// suyo según el tema elegido (app/components/acceso/tema.ts).
export const viewport: Viewport = {
  themeColor: "#FFFFFF",
  colorScheme: "light",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return children;
}
