import { NextRequest } from "next/server";

import { localeDelNext, safeNextPath } from "@/app/auth/safe-next";
import { locales } from "@/i18n/config";

/**
 * ADÓNDE VOLVER cuando la guardia del panel encuentra la sesión caducada o
 * ausente.
 *
 * La guardia (`app/[locale]/dashboard/layout.tsx`) es un Server Component y no
 * ve la URL que pidió el navegador, así que hasta hoy mandaba SIEMPRE a
 * `/auth/refresh?next=/dashboard`, y la ruta de refresco, sin sesión, mandaba a
 * `/login` a secas. Dos puntos donde se perdía la ruta pedida y su consulta.
 * El síntoma que lo destapó: el enlace de compra con el código pre-aplicado
 * (`/es/dashboard/account?codigo=…`, #274) aterrizaba tras el acceso en el
 * panel, sin el código, en cuanto el probador no tenía la sesión abierta —
 * justo el caso del correo de bienvenida leído desde otro navegador.
 *
 * La ruta pedida viaja en una cabecera de PETICIÓN que pone el middleware:
 * next-intl clona `request.headers` y las reenvía a la página
 * (`NextResponse.next({ request: { headers } })`), así que la guardia la lee
 * con `headers()`. Todo pasa por `safeNextPath`, el mismo guardián de
 * /auth/callback y /auth/refresh: una cabecera es tan manipulable como un
 * `?next=`, y una redirección abierta no se cura cambiando de sitio.
 */
export const CABECERA_DESTINO = "x-bvsala-destino";

/** La petición que ve next-intl, con la ruta y la consulta pedidas en la cabecera. */
export function conDestino(request: NextRequest): NextRequest {
  const headers = new Headers(request.headers);
  headers.set(CABECERA_DESTINO, request.nextUrl.pathname + request.nextUrl.search);
  return new NextRequest(request.url, { headers, method: request.method });
}

/** Lo que pidió el navegador, saneado; sin cabecera (o inválida), el panel. */
export function destinoDeLaPeticion(cabeceras: { get(nombre: string): string | null }): string {
  return safeNextPath(cabeceras.get(CABECERA_DESTINO));
}

/**
 * Sin sesión: al acceso, llevando el destino para volver a él después de
 * entrar. AuthForm lo lee de `?next=` al enviar y hace `location.assign`.
 * El destino por defecto no se arrastra: `/login` a secas, como siempre.
 *
 * EN EL IDIOMA DEL DESTINO (BILL-1). `/es/dashboard/account?checkout=success`
 * lleva a `/es/login?next=…`, no a `/login`: sin idioma, next-intl elegía por
 * la cookie o por el navegador, y en app.untwice.com (donde aún no hay cookie)
 * quien pagó en español veía el acceso en inglés. Un destino sin idioma sigue
 * yendo a `/login`, y allí elige next-intl, como siempre.
 */
export function rutaDeAccesoSinSesion(destino: string): string {
  const dest = safeNextPath(destino);
  const idioma = localeDelNext(dest, locales);
  const acceso = idioma ? `/${idioma}/login` : "/login";
  return dest === "/dashboard" ? acceso : `${acceso}?next=${encodeURIComponent(dest)}`;
}

/**
 * Lo que dice el destino de quien vuelve de Stripe: el valor de `?checkout=`,
 * tal cual. `success` NO PRUEBA EL PAGO: solo dice que Stripe devolvió a la
 * persona tras terminar el formulario (un adeudo SEPA tarda días en
 * confirmarse; con un código del 100 % no se cobra nada). Lo que vale es lo
 * que confirme el webhook (ver CheckoutBanner).
 */
export type PagoDelDestino = "success" | "cancelled";

/**
 * ¿VUELVE DE STRIPE QUIEN LLEGA AL ACCESO? (BILL-1, H5). Stripe devuelve a
 * `/{idioma}/dashboard/account?checkout=success` (o `=cancelled`). Si quien
 * vuelve no tiene sesión en ese host —pagó desde una pestaña vieja de savings
 * con la 3A ya encendida—, la guardia del panel lo manda al acceso con ese
 * destino en `?next=`, y la pantalla de entrar no decía nada del pago: podía
 * creer que había fallado y volver a pagar. Con esto, el acceso le dice que
 * ha vuelto de Stripe, que entre para ver el estado de su plan y que no vuelva
 * a pagar (o, si canceló, que no se ha cobrado nada). Nunca que el pago llegó:
 * eso no se sabe aquí.
 *
 * Solo cuenta un `next` que pase el mismo guardián del acceso
 * (`safeNextPath`) y que sea la página de Cuenta, la única a la que vuelve
 * Stripe. Cualquier otra cosa, `null`: sin aviso.
 */
export function pagoDelDestino(next: string | string[] | undefined | null): PagoDelDestino | null {
  const pedido = Array.isArray(next) ? next[0] : next;
  if (typeof pedido !== "string" || !pedido) return null;
  const limpio = safeNextPath(pedido);
  if (limpio === "/dashboard" && pedido !== "/dashboard") return null;
  const url = new URL(limpio, "https://x.invalid");
  const segmentos = url.pathname.split("/").filter(Boolean);
  const resto = localeDelNext(url.pathname, locales) ? segmentos.slice(1) : segmentos;
  if (resto.join("/") !== "dashboard/account") return null;
  const checkout = url.searchParams.get("checkout");
  return checkout === "success" || checkout === "cancelled" ? checkout : null;
}
