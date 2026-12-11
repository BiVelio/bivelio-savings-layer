"use client";

import type { ReactNode } from "react";

import { TextField } from "@/vendor/affectui/text-field-clean";

import { Icono } from "./iconos";

/**
 * Un campo de contraseña. Es el Text Field de affectUI (caja blanca con filo
 * de sombra, foco de marca, 44px) con su botón de ver/ocultar: un botón de
 * verdad, con nombre accesible, `aria-pressed` y su etiqueta flotante. El
 * `<input>` conserva el `id`, el `autoComplete` y el `minLength` que ya tenían
 * los formularios.
 *
 * `accesorio` (el «¿La olvidaste?» del login): va en la fila de la etiqueta,
 * a la derecha, pero DETRÁS del campo en el DOM, así que el tabulador pasa
 * por la contraseña antes que por él. Lo coloca la hoja con una rejilla
 * (acceso.css, `.acc-con-accesorio`), sin tocar el Text Field.
 */
export function CampoClave({
  id,
  etiqueta,
  valor,
  alCambiar,
  autoComplete,
  placeholder,
  desactivado = false,
  invalido = false,
  descritoPor,
  mostrar,
  ocultar,
  accesorio,
}: {
  id: string;
  etiqueta: string;
  valor: string;
  alCambiar: (valor: string) => void;
  autoComplete: "new-password" | "current-password";
  placeholder?: string;
  desactivado?: boolean;
  invalido?: boolean;
  descritoPor?: string;
  /** Nombres accesibles del botón, ya traducidos. */
  mostrar: string;
  ocultar: string;
  /** Lo que va a la derecha de la etiqueta (ver arriba). */
  accesorio?: ReactNode;
}) {
  const campo = (
    <TextField
      className={accesorio ? undefined : "acc-campo"}
      id={id}
      label={etiqueta}
      type="password"
      icon={<Icono nombre="candado" />}
      autoComplete={autoComplete}
      required
      minLength={8}
      value={valor}
      onChange={(e) => alCambiar(e.target.value)}
      placeholder={placeholder}
      disabled={desactivado}
      invalid={invalido}
      aria-describedby={descritoPor}
      reveal={{ show: mostrar, hide: ocultar }}
    />
  );
  if (!accesorio) return campo;
  return (
    <div className="acc-campo acc-con-accesorio">
      {campo}
      {accesorio}
    </div>
  );
}
