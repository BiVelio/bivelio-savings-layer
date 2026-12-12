"use client";

/**
 * El botón «Exportar CSV» del histórico de UnTwice for Startups. El CSV ya
 * viene hecho del servidor (`historialACsv`, con las celdas a salvo de la
 * inyección de fórmulas): aquí solo se baja como fichero, en el navegador. No
 * hay ruta que lo sirva, así que nada lo guarda en una caché ni lo apunta en un
 * registro.
 */
export function DescargarCsvDelHistorial({ csv, nombre, etiqueta }: { csv: string; nombre: string; etiqueta: string }) {
  function descargar() {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return (
    <button type="button" className="btn btn-ghost btn-sm sth-csv" onClick={descargar}>
      <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
        <path d="M8 2.5v8M4.8 7.6 8 10.8l3.2-3.2M3 13.5h10" />
      </svg>
      {etiqueta}
    </button>
  );
}
