"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { Icono, type NombreDeIcono } from "./iconos";

/**
 * EL AVISO DE UN FORMULARIO DE ACCESO. Conserva las clases de siempre
 * (`.auth-msg.error` / `.auth-msg.info`) y añade lo que faltaba: un icono, y el
 * papel ARIA que hace que un lector de pantalla lo lea al aparecer.
 */
export function MensajeDeAcceso({ tipo, id, children }: { tipo: "error" | "info"; id?: string; children: ReactNode }) {
  return (
    <div className={`auth-msg ${tipo}`} id={id} role={tipo === "error" ? "alert" : "status"}>
      <Icono nombre={tipo === "error" ? "error" : "info"} />
      <span>{children}</span>
    </div>
  );
}

/**
 * LA SUBVISTA «YA ESTÁ»: sustituye al formulario cuando la acción terminó y lo
 * que queda es ir al correo (alta pendiente de confirmar, enlace de
 * recuperación), elegir cómo entrar (cuenta que ya existía: ahí no se ha
 * enviado nada, opción D del 13-12-2026) o esperar la redirección (contraseña
 * cambiada).
 *
 * Al aparecer recibe el foco el título: quien navega con teclado o con lector
 * de pantalla acababa de pulsar un botón que ya no existe, y sin esto el foco
 * se quedaba en el vacío.
 *
 * `nivel`: 1 cuando la subvista SUSTITUYE al titular de la pantalla (el login,
 * el alta y la contraseña nueva ya no lo pintan al terminar), para que la
 * pantalla siga teniendo un `<h1>`; 2 donde el titular sigue en el DOM.
 *
 * `nota`: una línea aparte, bajo la dirección y separada por un filete (la
 * misma pieza que «Siguiente paso» de /signup/success), para lo que se hace
 * si el correo no llega. Va antes de las acciones, que es a lo que lleva.
 */
export function AccesoEnviado({
  icono,
  tono = "info",
  nivel = 2,
  titulo,
  correo,
  etiquetaCorreo,
  nota,
  acciones,
  children,
}: {
  icono: NombreDeIcono;
  tono?: "info" | "ok";
  nivel?: 1 | 2;
  titulo: string;
  /** La dirección que se escribió, para que se vea adónde mirar. */
  correo?: string;
  etiquetaCorreo?: string;
  /** «¿No te llega nada en unos minutos? …»: la salida si el correo no llega. */
  nota?: ReactNode;
  acciones?: ReactNode;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const Titulo = nivel === 1 ? "h1" : "h2";

  return (
    <div className="acc-sent" data-tone={tono} role="status">
      <span className="acc-sent-icon" aria-hidden>
        <Icono nombre={icono} />
      </span>
      <Titulo className="acc-sent-title" tabIndex={-1} ref={ref}>
        {titulo}
      </Titulo>
      {children ? <p className="acc-sent-text">{children}</p> : null}
      {correo ? (
        <p className="acc-sent-mail">
          {etiquetaCorreo ? <span className="sr-only">{etiquetaCorreo}: </span> : null}
          {correo}
        </p>
      ) : null}
      {nota ? <p className="acc-sent-next">{nota}</p> : null}
      {acciones ? <div className="acc-sent-actions">{acciones}</div> : null}
    </div>
  );
}
