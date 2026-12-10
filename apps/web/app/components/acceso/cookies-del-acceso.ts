import { getTranslations } from "next-intl/server";

import { textosDelAviso } from "@/app/components/AvisoCookiesBajoElHeroe";
import { ID_DEL_CONTENIDO } from "@/app/components/SkipLink";

import type { CookiesDelAcceso } from "./AccesoShell";

/**
 * Los textos de las cookies del marco de acceso (AccesoShell, `cookies`), del
 * servidor y en el idioma de la página: el marco no pide mensajes al cliente.
 * «Ajustes de cookies» es el mismo texto del pie de las páginas públicas;
 * el aviso, el mismo del resto del sitio (`cookieBanner`). `conAviso`, solo en
 * /login y /signup.
 */
export async function cookiesDelAcceso(locale: string, { conAviso = false }: { conAviso?: boolean } = {}): Promise<CookiesDelAcceso> {
  const tp = await getTranslations({ locale, namespace: "landing.footer" });
  const ajustes = tp("cookieSettings");
  if (!conAviso) return { ajustes };
  const tc = await getTranslations({ locale, namespace: "cookieBanner" });
  return { ajustes, aviso: { textos: textosDelAviso(tc), idContenido: ID_DEL_CONTENIDO } };
}
