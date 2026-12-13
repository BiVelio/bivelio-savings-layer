import { BivelioFirma, UnTwiceWordmark } from "./UnTwiceWordmark";

/* The UnTwice lockup: the route mark (the long way round and the straight
   shortcut under it), «UnTwice.» and «by BiVelio.». Its accessible name is
   always "UnTwice by BiVelio" and is set by whoever wraps it (the link): the
   drawing and the words are `aria-hidden` here so the name is read once.

   The gradient is in user space so the straight shortcut line is painted (a
   bounding-box gradient has no height on a horizontal line). Two logos on one
   page need two gradient ids: pass a different `id` to each. */

/** The accessible name of every UnTwice lockup. */
export const NOMBRE_DEL_LOGO = "UnTwice by BiVelio";

/**
 * The two strokes of the route mark, in its 120 × 64 box: the long way round
 * and the straight shortcut under it, with a dot at each end (10,54 and
 * 110,54). Shared with the UnTwice for Startups seal (SelloDeStartups.tsx).
 */
export const RUTA_LARGA = "M10 54 V36 Q10 28 18 28 H30 Q38 28 38 20 V14 Q38 6 46 6 H100 Q110 6 110 16 V54";
export const RUTA_CORTA = "M10 54 H110";

/**
 * The route mark alone: the long way round and the straight shortcut under it.
 * Decoration (`aria-hidden`): whoever places it names what it stands for. Used
 * where the «S» of Savings used to stamp a piece (the receipt, level 3).
 */
export function UnTwiceRuta({ id, className }: { id: string; className?: string }) {
  const gradiente = `ut-g-${id}`;
  return (
    <svg className={["ut-logo-ruta", className].filter(Boolean).join(" ")} viewBox="0 0 120 64" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={gradiente} gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="110" y2="0">
          <stop offset="0" stopColor="#2563ff" />
          <stop offset=".55" stopColor="#22c9ee" />
          <stop offset="1" stopColor="#5ef2a5" />
        </linearGradient>
      </defs>
      <path
        d={RUTA_LARGA}
        fill="none"
        stroke={`url(#${gradiente})`}
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d={RUTA_CORTA} fill="none" stroke={`url(#${gradiente})`} strokeWidth="8" strokeLinecap="round" />
      <circle cx="10" cy="54" r="7" fill="#2563ff" />
      <circle cx="110" cy="54" r="7" fill="#5ef2a5" />
    </svg>
  );
}

export function UnTwiceLogo({ id, className }: { id: string; className?: string }) {
  return (
    <span className={["ut-logo", className].filter(Boolean).join(" ")} aria-hidden="true">
      <UnTwiceRuta id={id} />
      <span className="ut-logo-palabras">
        <UnTwiceWordmark className="ut-logo-nombre" />
        <span className="ut-logo-por">
          by <BivelioFirma />
        </span>
      </span>
    </span>
  );
}
