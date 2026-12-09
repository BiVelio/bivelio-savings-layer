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

export function UnTwiceLogo({ id, className }: { id: string; className?: string }) {
  const gradiente = `ut-g-${id}`;
  return (
    <span className={["ut-logo", className].filter(Boolean).join(" ")} aria-hidden="true">
      <svg className="ut-logo-ruta" viewBox="0 0 120 64" focusable="false">
        <defs>
          <linearGradient id={gradiente} gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="110" y2="0">
            <stop offset="0" stopColor="#2563ff" />
            <stop offset=".55" stopColor="#22c9ee" />
            <stop offset="1" stopColor="#5ef2a5" />
          </linearGradient>
        </defs>
        <path
          d="M10 54 V36 Q10 28 18 28 H30 Q38 28 38 20 V14 Q38 6 46 6 H100 Q110 6 110 16 V54"
          fill="none"
          stroke={`url(#${gradiente})`}
          strokeWidth="8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M10 54 H110" fill="none" stroke={`url(#${gradiente})`} strokeWidth="8" strokeLinecap="round" />
        <circle cx="10" cy="54" r="7" fill="#2563ff" />
        <circle cx="110" cy="54" r="7" fill="#5ef2a5" />
      </svg>
      <span className="ut-logo-palabras">
        <UnTwiceWordmark className="ut-logo-nombre" />
        <span className="ut-logo-por">
          by <BivelioFirma />
        </span>
      </span>
    </span>
  );
}
