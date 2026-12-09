"use client";

import type { ReactNode } from "react";

import { usePathname } from "@/i18n/navigation";

import { EscenaDelCastillo } from "./EscenaDelCastillo";
import { esPaginaPublica, esPantallaDeAcceso, tieneEscena } from "./piel";

/**
 * THE WRAPPER THAT SCOPES THE UNTWICE FAMILY LOOK.
 *
 * Every token, type and component override of the family hangs from `.ut`
 * (app/untwice.css), and the `.ut` wrapper only EXISTS where the route wears
 * the skin (piel.ts): the public pages (level 1) and the five access screens
 * (level 2a).
 *
 * ON THE DASHBOARD THERE IS NO WRAPPER AT ALL, on purpose: the children go
 * straight into <body>, exactly as before. The same goes for a 404 under an
 * account prefix.
 *
 * THE ACCESS SCREENS GET `.ut.ut--columna`. Their layout was written against
 * `body:has(> main.auth-wrap.acc)` (globals.css): the page is one column of
 * the screen's height —notice, header, access frame— and the frame takes what
 * is left, so sign in never scrolls. A wrapper between <body> and <main> stops
 * that selector matching (level 1 tried a `display: contents` wrapper and the
 * sign-in screen lost its full-height column), so here the WRAPPER is that
 * column: `.ut--columna` in untwice.css repeats the same three rules one level
 * down. Nothing inside the frame moves.
 *
 * The route is read with next-intl's `usePathname`, which also works in the
 * static prerender: the wrapper is in the HTML, there is no flash and no page
 * becomes dynamic. The children arrive already rendered by the server.
 *
 * On the four landing-type pages the wrapper also holds the castle plate
 * behind the top of the page: an empty box in the HTML, filled after `load`
 * on desktop only (EscenaDelCastillo.tsx).
 */
export function PielPublica({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (esPantallaDeAcceso(pathname)) return <div className="ut ut--columna">{children}</div>;
  if (!esPaginaPublica(pathname)) return <>{children}</>;
  return (
    <div className="ut">
      {tieneEscena(pathname) ? <EscenaDelCastillo lado={pathname !== "/"} /> : null}
      {children}
    </div>
  );
}

/**
 * ONE OF TWO BLOCKS, BY SKIN — the same idea as `SegunRuta`: both arrive
 * rendered by the server and the route picks which one is shown. Used where
 * the shared chrome (the header) differs between public pages and account
 * screens, so the server component that owns it reads no cookies or headers.
 *
 * `enAcceso` says which of the two the five access screens show: "cuenta" (the
 * default: what they showed before level 2a) or "publica". The dashboard and
 * every other account route always show `cuenta`.
 */
export function SegunPiel({ publica, cuenta, enAcceso = "cuenta" }: { publica: ReactNode; cuenta: ReactNode; enAcceso?: "publica" | "cuenta" }) {
  const pathname = usePathname();
  const esPublica = esPaginaPublica(pathname) || (enAcceso === "publica" && esPantallaDeAcceso(pathname));
  return <>{esPublica ? publica : cuenta}</>;
}
