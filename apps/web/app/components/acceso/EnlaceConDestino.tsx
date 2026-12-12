"use client";

import { useEffect, useState, type ReactNode } from "react";

import { safeNextPath } from "@/app/auth/safe-next";
import { Link } from "@/i18n/navigation";

import { correoParaElAlta, dejarCorreoParaElAlta } from "./correo-del-alta";

/**
 * EL ENLACE ENTRE LOGIN Y ALTA QUE NO PIERDE EL DESTINO.
 *
 * LO QUE PASABA. Quien llegaba a `/login?next=/es/invitacion/…` (o a
 * `/signup?next=/es/dashboard?plan=pro`) y pulsaba «Crear una cuenta» (o
 * «Iniciar sesión») aterrizaba en la otra pantalla SIN el `next`: los enlaces
 * eran estáticos. El plan elegido o la invitación se perdían en ese salto.
 *
 * CÓMO SE ARREGLA SIN TOCAR NADA MÁS. El primer pintado es el enlace estático
 * de siempre —el mismo HTML que sale del servidor, así que no hay desajuste de
 * hidratación ni hace falta `useSearchParams()` (que sacaría a /login y
 * /signup de la generación estática; ver AuthForm)—. Después de montar se lee
 * `window.location.search` y, SOLO si trae un `next`, el enlace pasa a llevarlo.
 *
 * Mismo guardián que el resto del acceso (`safeNextPath`), y nunca se añade un
 * destino por defecto: ese guardián devuelve «/dashboard» para lo que rechaza,
 * de modo que un `next` que no sobrevive intacto se descarta en vez de
 * convertirse en un `?next=/dashboard` que nadie pidió.
 *
 * `correo` (solo hacia el alta): la dirección que se escribió en la
 * recuperación, para que el alta la traiga escrita. NO va en el `href` (ni en
 * la consulta ni en el ancla): se deja en la memoria de la página cuando Next
 * navega al alta (`onNavigate`, que no salta con Ctrl/Cmd+clic ni con clic
 * central), y el alta la recoge al montar (correo-del-alta.ts). Pasa por
 * `correoParaElAlta`: sin forma de correo, no se deja nada.
 */
export function EnlaceConDestino({
  a,
  className,
  correo,
  children,
}: {
  a: "/login" | "/signup";
  className?: string;
  correo?: string;
  children: ReactNode;
}) {
  const [next, setNext] = useState<string | null>(null);

  useEffect(() => {
    const pedido = new URLSearchParams(window.location.search).get("next");
    if (!pedido) return;
    const limpio = safeNextPath(pedido);
    if (limpio === "/dashboard" && pedido !== "/dashboard") return;
    setNext(limpio);
  }, []);

  const paraElAlta = a === "/signup" ? correoParaElAlta(correo) : null;

  return (
    <Link
      className={className}
      href={next ? { pathname: a, query: { next } } : a}
      onNavigate={paraElAlta ? () => dejarCorreoParaElAlta(paraElAlta) : undefined}
    >
      {children}
    </Link>
  );
}
