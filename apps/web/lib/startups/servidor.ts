import { esEmisorDeStartups } from "@/lib/billing/startups";
import { enviarCorreoDeStartups } from "@/lib/correo/startups";
import { HOST_APP, HOST_COPIA_VERCEL, HOST_SAVINGS, hostDe } from "@/lib/hosts/reglas";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import type { Contexto } from "./acciones";
import { consolaEncendida } from "./consola";
import { repoDeSupabase } from "./datos";

/**
 * LO QUE LA CONSOLA NECESITA DEL SERVIDOR: quién pide (y si es el emisor) y el
 * contexto de verdad para las acciones (la base con el cliente de servicio, el
 * correo de la app, el reloj, el entorno y el origen de los enlaces).
 *
 * El cliente de servicio se crea SOLO después de la puerta: con la consola
 * apagada o para cualquiera que no sea el emisor, ninguna ruta llega a tocar
 * la base.
 */

/**
 * El emisor de esta petición, o `null` (consola apagada, sin sesión, sin
 * correo verificado o fuera de BVSALA_STARTUPS_EMISORES). Las rutas responden
 * 404 a `null`, sin decir por qué.
 */
export async function emisorDeLaPeticion(): Promise<{ id: string } | null> {
  if (!consolaEncendida()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(user as { email_confirmed_at?: string | null }).email_confirmed_at || !esEmisorDeStartups(user.email)) return null;
  return { id: user.id };
}

/**
 * El origen de los enlaces que salen en los correos y en la consola, a partir
 * del de la petición (`https://host` o `http://localhost:3971`). En
 * savings.bivelio.com y en su copia de Vercel, el de app.untwice.com (allí
 * viven las cuentas); en cualquier otro (desarrollo, previews), el suyo. Algo
 * que no se puede leer, app.untwice.com.
 */
export function origenDeLosEnlaces(origen: string): string {
  try {
    const u = new URL(origen);
    const host = hostDe(u.host);
    if (host === HOST_APP || host === HOST_SAVINGS || host === HOST_COPIA_VERCEL) return `https://${HOST_APP}`;
    return u.origin;
  } catch {
    return `https://${HOST_APP}`;
  }
}

/** ¿Sigue siendo emisor este usuario? En la lista y con el correo verificado. Ante la duda, no. */
async function emisorVigente(userId: string): Promise<boolean> {
  try {
    const { data } = await createAdminClient().auth.admin.getUserById(userId);
    const u = data?.user;
    return Boolean(u?.email_confirmed_at) && esEmisorDeStartups(u?.email);
  } catch {
    return false;
  }
}

/** El contexto de verdad para las acciones de la consola y del formulario público. */
export function contextoDeVerdad(origen: string): Contexto {
  return {
    repo: repoDeSupabase(createAdminClient()),
    enviar: (correo, destinatario, idempotencia) => enviarCorreoDeStartups(correo, destinatario, idempotencia),
    ahora: () => Date.now(),
    entorno: process.env,
    origen,
    esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
    emisorVigente,
  };
}
