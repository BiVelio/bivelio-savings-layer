/**
 * Los glifos del acceso. Trazo de 1.6 sobre 20×20, como los del `Notice`
 * de la fundación: decoran, no informan (el estado lo dice el texto), así que
 * van siempre con `aria-hidden`.
 */
const TRAZO = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const DIBUJOS = {
  correo: "M3.2 5.6h13.6v9.2H3.2zM3.6 6l6.4 5 6.4-5",
  hecho: "M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM6.9 10.2l2.2 2.2 4-4.4",
  error: "M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM10 6.4v4.4M10 13.5v.01",
  info: "M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM10 9.2v4.3M10 6.5v.01",
  ojo: "M2.4 10s2.8-5 7.6-5 7.6 5 7.6 5-2.8 5-7.6 5-7.6-5-7.6-5zM10 12.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z",
  ojoCerrado: "M3.2 3.2l13.6 13.6M8.3 5.3A7.6 7.6 0 0 1 10 5c4.8 0 7.6 5 7.6 5a13 13 0 0 1-2.2 2.8M12.9 14.3A7 7 0 0 1 10 15c-4.8 0-7.6-5-7.6-5a13 13 0 0 1 3.1-3.6M8.4 8.4a2.3 2.3 0 0 0 3.2 3.2",
  flecha: "M4.5 10h11M11.5 6l4 4-4 4",
  candado: "M5.6 9.2h8.8v7H5.6zM7.4 9.2V6.9a2.6 2.6 0 0 1 5.2 0v2.3M10 12.2v1.6",
  organizacion: "M4 16.5V4.6h7.4v11.9M11.4 8.4H16v8.1M3 16.5h14M6.6 7.4h2.2M6.6 10.2h2.2M6.6 13h2.2M13.4 11.2h.6M13.4 13.8h.6",
  persona: "M10 10.2a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2zM4.2 16.4c.6-2.6 2.9-4 5.8-4s5.2 1.4 5.8 4",
  /** La galleta mordida de «Ajustes de cookies», al pie (AccesoShell). */
  galleta: "M11.3 2.6A7.5 7.5 0 1 0 17.4 8.7a2.4 2.4 0 0 1-2.6-3.1 2.4 2.4 0 0 1-3.5-3zM7 7.6h.01M12.7 12.9h.01M8.3 12.9h.01M10.9 9.5h.01",
} as const;

export type NombreDeIcono = keyof typeof DIBUJOS;

export function Icono({ nombre }: { nombre: NombreDeIcono }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden focusable="false">
      <path {...TRAZO} d={DIBUJOS[nombre]} />
    </svg>
  );
}
