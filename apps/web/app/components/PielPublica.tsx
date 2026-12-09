"use client";

import type { ReactNode } from "react";

import { usePathname } from "@/i18n/navigation";

import { ESCENA_DEL_CASTILLO, esPaginaPublica, tieneEscena } from "./piel";

/**
 * THE WRAPPER THAT SCOPES THE UNTWICE FAMILY LOOK TO PUBLIC PAGES.
 *
 * Every token, type and component override of level 1 hangs from `.ut`
 * (app/untwice.css), and the `.ut` wrapper only EXISTS when the route is a
 * public page (piel.ts).
 *
 * ON ACCOUNT SCREENS AND THE DASHBOARD THERE IS NO WRAPPER AT ALL, on purpose:
 * the children go straight into <body>, exactly as before. A wrapper there,
 * even one with no box, changes those screens: the access layout is written
 * against `body:has(> main.auth-wrap.acc)` (globals.css), which stops matching
 * the moment anything sits between <body> and <main>. It was tried with a
 * `display: contents` wrapper and the sign-in screen lost its full-height
 * column (pixel comparison, 09-12-2026).
 *
 * The price is that moving between a public page and an account screen with a
 * <Link> remounts the header instead of updating it; nothing in it keeps state
 * worth preserving (the menu closes on navigation anyway).
 *
 * The route is read with next-intl's `usePathname`, which also works in the
 * static prerender: the wrapper is in the HTML, there is no flash and no page
 * becomes dynamic. The children arrive already rendered by the server.
 *
 * On the four landing-type pages the wrapper also paints the castle plate
 * behind the top of the page: decoration (`aria-hidden`, empty `alt`, low
 * priority, never the LCP), referenced from untwice.com.
 */
export function PielPublica({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (!esPaginaPublica(pathname)) return <>{children}</>;
  return (
    <div className="ut">
      {tieneEscena(pathname) ? (
        // The landing's heading is centred; the other three start at the side.
        <div className={pathname === "/" ? "ut-escena" : "ut-escena ut-escena--lado"} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ESCENA_DEL_CASTILLO} alt="" width={1280} height={720} decoding="async" fetchPriority="low" />
        </div>
      ) : null}
      {children}
    </div>
  );
}

/**
 * ONE OF TWO BLOCKS, BY SKIN — the same idea as `SegunRuta`: both arrive
 * rendered by the server and the route picks which one is shown. Used where
 * the shared chrome (the header) differs between public pages and account
 * screens, so the server component that owns it reads no cookies or headers.
 */
export function SegunPiel({ publica, cuenta }: { publica: ReactNode; cuenta: ReactNode }) {
  const pathname = usePathname();
  return <>{esPaginaPublica(pathname) ? publica : cuenta}</>;
}
