import type { ReactNode } from "react";

import { ANCHO_MINIMO_DE_LA_CABECERA, ANCHO_MINIMO_DEL_PERSONAJE, type NombreDeArte } from "./arte";
import { ArteDeUntwice } from "./ArteDeUntwice";

/**
 * THE PAGE-HEAD ILLUSTRATION of a technical page (level 2c): one drawing, or a
 * small group of characters, in the free column at the end of the page head.
 * Goes INSIDE the head element, as its last child; the sheet positions it
 * outside the text column, so it never sits over text. Desktop only
 * (from `ANCHO_MINIMO_DE_LA_CABECERA`); below that nothing is downloaded.
 */
export function IlustracionDeCabecera({ artes, variante }: { artes: readonly NombreDeArte[]; variante?: string }) {
  return (
    <span className={variante ? `utd-cabecera utd-cabecera--${variante}` : "utd-cabecera"} aria-hidden="true" data-n={artes.length}>
      {artes.map((a) => (
        <ArteDeUntwice key={a} arte={a} desde={ANCHO_MINIMO_DE_LA_CABECERA} />
      ))}
    </span>
  );
}

/**
 * A CHARACTER AS A GUIDE beside a notice (level 2c). The notice keeps its
 * markup and becomes the first column; the character stands in its own
 * column at the end, so it can never cover the text. Pass ONE element. From `ANCHO_MINIMO_DEL_PERSONAJE` only; below that the
 * wrapper is a plain block and nothing is downloaded.
 */
export function ConGuia({ personaje, children, className }: { personaje: NombreDeArte; children: ReactNode; className?: string }) {
  return (
    <div className={className ? `utd-con-guia ${className}` : "utd-con-guia"}>
      {children}
      <ArteDeUntwice arte={personaje} desde={ANCHO_MINIMO_DEL_PERSONAJE} className="utd-personaje" />
    </div>
  );
}

/**
 * A character on its own (the guardian beside the privacy folder). `desde`: the
 * width from which the piece it stands beside exists, so it is never
 * downloaded for a box that is not painted.
 */
export function Personaje({ personaje, desde = ANCHO_MINIMO_DEL_PERSONAJE, className }: { personaje: NombreDeArte; desde?: number; className?: string }) {
  return <ArteDeUntwice arte={personaje} desde={desde} className={className ? `utd-personaje ${className}` : "utd-personaje"} />;
}
