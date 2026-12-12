import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { puedeUsarLaConsola } from "@/lib/startups/consola";
import { repoDeSupabase, type Repo } from "@/lib/startups/datos";
import { origenDeLosEnlaces } from "@/lib/startups/servidor";
import { createAdminClient } from "@/lib/supabase/admin";

import { loadDashboard } from "../../../load";

/**
 * LA PUERTA DE LAS PÁGINAS DE LA CONSOLA. La misma regla que las rutas:
 * BVSALA_STARTUPS_CONSOLA=1, emisor (BVSALA_STARTUPS=1 y en
 * BVSALA_STARTUPS_EMISORES) y con el correo verificado. Para cualquier otro,
 * `notFound()`: la página no existe. La base (cliente de servicio) solo se
 * abre detrás de la puerta.
 */
export async function abrirConsola(): Promise<{ emisorId: string; repo: Repo }> {
  const { user } = await loadDashboard();
  if (!user || !puedeUsarLaConsola(user)) notFound();
  return { emisorId: user.id, repo: repoDeSupabase(createAdminClient()) };
}

/** El origen de los enlaces que enseña la consola (app.untwice.com en producción). */
export async function origenDeLaPagina(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const protocolo = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  return origenDeLosEnlaces(`${protocolo}://${host}`);
}

/** Una fecha para la consola, en el idioma de la página (UTC: la caducidad del vale es UTC). */
export function fechaCorta(locale: string, iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(d);
}

export function fechaYHora(locale: string, iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(d);
}
