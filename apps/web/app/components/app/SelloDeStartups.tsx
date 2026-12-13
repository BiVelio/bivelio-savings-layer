import { RUTA_CORTA, RUTA_LARGA } from "@/app/components/UnTwiceLogo";

/*
 * EL SELLO Y LA INSIGNIA DE UNTWICE FOR STARTUPS (13-12-2026).
 *
 * El emblema del programa: un sello azul noche con un anillo en el degradado
 * de la marca (#2563ff → #22c9ee → #5ef2a5) y, dentro, el trazo de la ruta de
 * UnTwice con un punto en cada extremo (el mismo dibujo que el logotipo,
 * `RUTA_LARGA` y `RUTA_CORTA` de UnTwiceLogo.tsx). Sobrio: sin emojis ni
 * dibujos, y sin el nombre de ninguna comunidad.
 *
 *   · `InsigniaDeStartups`: la insignia horizontal, LA DEL CONTRATO con
 *     untwice.com (https://untwice.com/compartido/startups/
 *     insignia-untwice-for-startups.svg, 480 × 160), trazo a trazo: el
 *     sello, «UnTwice.» (con su punto final), «for Startups» y «MEMBER»,
 *     con el texto convertido en trazos (se ve igual en todas partes, sin
 *     depender de la letra). Igual en todos los idiomas: solo su nombre
 *     accesible (`etiqueta`) va en el de quien la mira. Copiada de la
 *     versión final del fichero de la web (13-12-2026, sha256
 *     1c585082…48e64c); si la web la cambia, se cambia aquí con ella
 *     (insignia-del-contrato.test.ts lo comprueba).
 *   · `SelloDeStartups`: el mismo sello, solo y en pequeño, para el
 *     distintivo de la barra. Decoración (`aria-hidden`): el botón que lo
 *     lleva dice qué es. Con el trazo de la ruta más grueso que en la
 *     insignia, para que se siga leyendo a 24 px.
 *
 * LLEVAN SU PROPIO FONDO, así que se leen igual sobre la barra clara del
 * panel que sobre un fondo de noche: el azul noche destaca sobre lo claro y el
 * filete y el anillo de la marca lo separan de lo oscuro.
 *
 * Los degradados de la ruta van en coordenadas de usuario (como el del
 * logotipo: uno de caja no pintaría la línea recta, que no tiene alto) y los
 * `id`, con un prefijo por pieza: dos sellos en la misma página necesitan dos.
 * El prefijo acaba en guion y el nombre va pegado detrás de la llave: si el
 * guion fuera detrás de la llave, scripts/hoja-del-panel.mjs leería que el
 * código compone clases que acaban en «guion + ruta», y la regla de la ruta de
 * la hoja de acceso pasaría por pública.
 */

/** Los tres colores del degradado de la marca. */
const MARCA = ["#2563ff", "#22c9ee", "#5ef2a5"] as const;

function Marca({ id, x1, y1, x2, y2 }: { id: string; x1: number; y1: number; x2: number; y2: number }) {
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
      <stop offset="0" stopColor={MARCA[0]} />
      <stop offset=".55" stopColor={MARCA[1]} />
      <stop offset="1" stopColor={MARCA[2]} />
    </linearGradient>
  );
}

/** El sello solo (64 × 64), el de la insignia en pequeño. */
export function SelloDeStartups({ id, className }: { id: string; className?: string }) {
  const p = `uts-sello-${id}-`;
  return (
    <svg className={className} viewBox="0 0 64 64" width="64" height="64" focusable="false" aria-hidden="true">
      <defs>
        <Marca id={`${p}anillo`} x1={2} y1={2} x2={62} y2={62} />
        <Marca id={`${p}ruta`} x1={10} y1={0} x2={110} y2={0} />
        <radialGradient id={`${p}halo`} cx="32" cy="32" r="26" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#22c9ee" stopOpacity=".16" />
          <stop offset="1" stopColor="#22c9ee" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill="#0b1226" stroke={`url(#${p}anillo)`} strokeWidth="3.5" />
      <circle cx="32" cy="32" r="24.5" fill={`url(#${p}halo)`} stroke="#ffffff" strokeOpacity=".2" strokeWidth="1.25" />
      {/* La ruta (centro 60,30 en su caja de 120 × 64) a escala 0,31, centrada en el sello. */}
      <g transform="translate(13.4 22.7) scale(.31)">
        <path d={RUTA_LARGA} fill="none" stroke={`url(#${p}ruta)`} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
        <path d={RUTA_CORTA} fill="none" stroke={`url(#${p}ruta)`} strokeWidth="13" strokeLinecap="round" />
        <circle cx="10" cy="54" r="10" fill={MARCA[0]} />
        <circle cx="110" cy="54" r="10" fill={MARCA[2]} />
      </g>
    </svg>
  );
}

/** «UnTwice», en trazos (blanco); los dos puntos («i» y final) van aparte, en círculos. */
const LETRAS_UNTWICE =
  "M196.65 59.55Q192.6 59.55 189.43 57.85Q186.26 56.15 184.44 53.18Q182.62 50.21 182.62 46.44V24.73H189.75V45.98Q189.75 48.01 190.65 49.64Q191.55 51.27 193.11 52.19Q194.67 53.11 196.65 53.11Q198.68 53.11 200.22 52.19Q201.76 51.27 202.66 49.64Q203.55 48.01 203.55 45.98V24.73H210.68V46.44Q210.68 50.21 208.87 53.18Q207.05 56.15 203.87 57.85Q200.7 59.55 196.65 59.55ZM215.83 59V33.88H222.27V38.85L221.91 37.75Q222.78 35.49 224.74 34.41Q226.69 33.33 229.31 33.33Q232.16 33.33 234.3 34.53Q236.44 35.72 237.64 37.86Q238.83 40 238.83 42.87V59H231.93V44.33Q231.93 42.85 231.36 41.8Q230.78 40.74 229.74 40.14Q228.71 39.54 227.35 39.54Q226 39.54 224.94 40.14Q223.88 40.74 223.31 41.8Q222.73 42.85 222.73 44.33V59ZM250.06 59V30.94H241.36V24.73H265.74V30.94H257.19V59ZM273.56 59 264.92 33.88H272.05L278.12 52.01L275.63 51.96L282.4 33.88H288.38L295.09 51.96L292.61 52.01L298.68 33.88H305.86L297.16 59H291.18L284.19 39.59H286.58L279.54 59ZM308.89 59V33.88H315.79V59ZM333.18 59.55Q329.41 59.55 326.39 57.83Q323.38 56.1 321.61 53.11Q319.84 50.12 319.84 46.4Q319.84 42.67 321.59 39.7Q323.34 36.74 326.37 35.03Q329.41 33.33 333.18 33.33Q335.99 33.33 338.38 34.3Q340.77 35.26 342.47 36.99Q344.17 38.71 344.91 41.06L338.93 43.64Q338.29 41.75 336.75 40.65Q335.2 39.54 333.18 39.54Q331.39 39.54 329.98 40.42Q328.58 41.29 327.77 42.85Q326.97 44.42 326.97 46.44Q326.97 48.47 327.77 50.03Q328.58 51.59 329.98 52.47Q331.39 53.34 333.18 53.34Q335.25 53.34 336.77 52.24Q338.29 51.13 338.93 49.25L344.91 51.87Q344.22 54.08 342.52 55.83Q340.82 57.57 338.42 58.56Q336.03 59.55 333.18 59.55ZM361.06 59.55Q357.05 59.55 354.11 57.78Q351.17 56.01 349.56 53.02Q347.95 50.03 347.95 46.4Q347.95 42.62 349.62 39.68Q351.3 36.74 354.16 35.03Q357.01 33.33 360.6 33.33Q363.59 33.33 365.89 34.28Q368.19 35.22 369.77 36.92Q371.36 38.62 372.19 40.85Q373.02 43.08 373.02 45.71Q373.02 46.44 372.95 47.16Q372.88 47.87 372.69 48.37H353.88V43.31H368.78L365.52 45.71Q365.98 43.73 365.47 42.19Q364.97 40.65 363.7 39.75Q362.44 38.85 360.6 38.85Q358.8 38.85 357.51 39.73Q356.23 40.6 355.58 42.3Q354.94 44 355.08 46.44Q354.89 48.56 355.58 50.17Q356.27 51.78 357.7 52.67Q359.12 53.57 361.15 53.57Q362.99 53.57 364.3 52.84Q365.61 52.1 366.35 50.81L371.87 53.43Q371.13 55.27 369.54 56.65Q367.96 58.03 365.79 58.79Q363.63 59.55 361.06 59.55Z";
/** «for Startups», en trazos. */
const LETRAS_FOR_STARTUPS =
  "M185.82 107V86.83H181.24V82.11H185.82V80.83Q185.82 78.04 186.98 76.12Q188.14 74.2 190.19 73.19Q192.24 72.18 194.88 72.18Q195.41 72.18 196.05 72.25Q196.7 72.32 197.11 72.41V76.92Q196.72 76.82 196.27 76.8Q195.82 76.78 195.53 76.78Q193.46 76.78 192.22 77.73Q190.99 78.69 190.99 80.83V82.11H196.7V86.83H190.99V107ZM212.61 107.55Q209 107.55 206.05 105.86Q203.09 104.17 201.34 101.23Q199.6 98.28 199.6 94.53Q199.6 90.78 201.33 87.86Q203.07 84.94 206.01 83.25Q208.96 81.56 212.61 81.56Q216.27 81.56 219.2 83.24Q222.14 84.92 223.86 87.84Q225.59 90.76 225.59 94.53Q225.59 98.31 223.83 101.25Q222.07 104.19 219.13 105.87Q216.2 107.55 212.61 107.55ZM212.61 102.72Q214.8 102.72 216.5 101.66Q218.2 100.61 219.19 98.74Q220.18 96.88 220.18 94.53Q220.18 92.19 219.19 90.36Q218.2 88.53 216.5 87.46Q214.8 86.39 212.61 86.39Q210.43 86.39 208.72 87.46Q207 88.53 206 90.36Q205 92.19 205 94.53Q205 96.88 206 98.74Q207 100.61 208.72 101.66Q210.43 102.72 212.61 102.72ZM230.65 107V82.11H235.59V87.15L235.13 86.41Q235.98 83.95 237.82 82.88Q239.66 81.81 242.24 81.81H243.76V86.53H241.59Q239 86.53 237.41 88.13Q235.82 89.73 235.82 92.65V107ZM267.86 107.55Q264.62 107.55 261.87 106.34Q259.12 105.14 257.18 103.01Q255.23 100.88 254.34 98.14L258.91 96.21Q260.16 99.36 262.56 101.08Q264.96 102.79 268.09 102.79Q269.93 102.79 271.3 102.2Q272.67 101.62 273.43 100.57Q274.19 99.53 274.19 98.12Q274.19 96.26 273.13 95.14Q272.07 94.03 270 93.41L263.56 91.38Q259.69 90.19 257.68 87.71Q255.67 85.24 255.67 81.93Q255.67 79.06 257.08 76.86Q258.5 74.66 261.01 73.42Q263.51 72.18 266.73 72.18Q269.81 72.18 272.36 73.27Q274.9 74.36 276.7 76.25Q278.51 78.14 279.36 80.62L274.85 82.57Q273.82 79.86 271.69 78.4Q269.56 76.94 266.76 76.94Q265.05 76.94 263.75 77.51Q262.46 78.09 261.74 79.16Q261.03 80.23 261.03 81.65Q261.03 83.31 262.09 84.6Q263.15 85.89 265.31 86.55L271.31 88.42Q275.4 89.68 277.46 92Q279.52 94.33 279.52 97.75Q279.52 100.63 278.04 102.84Q276.55 105.05 273.93 106.3Q271.31 107.55 267.86 107.55ZM295.87 107.28Q291.94 107.28 289.79 105.08Q287.64 102.88 287.64 98.88V86.83H283.25V82.11H283.94Q285.69 82.11 286.66 81.11Q287.64 80.11 287.64 78.37V76.41H292.81V82.11H298.47V86.83H292.81V98.65Q292.81 99.92 293.23 100.81Q293.64 101.71 294.57 102.19Q295.51 102.68 296.98 102.68Q297.32 102.68 297.78 102.63Q298.24 102.58 298.66 102.54V107Q298.04 107.11 297.25 107.2Q296.47 107.28 295.87 107.28ZM310.96 107.55Q308.43 107.55 306.52 106.67Q304.61 105.78 303.56 104.18Q302.5 102.58 302.5 100.44Q302.5 98.42 303.39 96.81Q304.29 95.2 306.17 94.1Q308.04 92.99 310.89 92.53L319.56 91.11V95.2L311.93 96.51Q309.86 96.88 308.88 97.83Q307.9 98.79 307.9 100.26Q307.9 101.66 309 102.56Q310.09 103.46 311.77 103.46Q313.88 103.46 315.47 102.55Q317.06 101.64 317.94 100.09Q318.83 98.54 318.83 96.65V90.26Q318.83 88.44 317.46 87.27Q316.09 86.09 313.84 86.09Q311.79 86.09 310.24 87.16Q308.69 88.23 307.95 89.96L303.62 87.8Q304.34 85.95 305.89 84.55Q307.44 83.15 309.54 82.36Q311.63 81.56 314 81.56Q316.94 81.56 319.21 82.67Q321.47 83.77 322.74 85.72Q324 87.68 324 90.26V107H319.06V102.52L320.09 102.63Q319.22 104.15 317.87 105.25Q316.53 106.36 314.79 106.95Q313.06 107.55 310.96 107.55ZM330.1 107V82.11H335.04V87.15L334.58 86.41Q335.43 83.95 337.27 82.88Q339.11 81.81 341.69 81.81H343.21V86.53H341.05Q338.45 86.53 336.86 88.13Q335.27 89.73 335.27 92.65V107ZM357.97 107.28Q354.04 107.28 351.89 105.08Q349.74 102.88 349.74 98.88V86.83H345.35V82.11H346.04Q347.78 82.11 348.76 81.11Q349.74 80.11 349.74 78.37V76.41H354.91V82.11H360.57V86.83H354.91V98.65Q354.91 99.92 355.33 100.81Q355.74 101.71 356.67 102.19Q357.61 102.68 359.08 102.68Q359.42 102.68 359.88 102.63Q360.34 102.58 360.76 102.54V107Q360.14 107.11 359.35 107.2Q358.57 107.28 357.97 107.28ZM374.72 107.55Q371.91 107.55 369.78 106.29Q367.66 105.02 366.5 102.76Q365.33 100.49 365.33 97.5V82.11H370.51V97.02Q370.51 98.72 371.2 100.01Q371.89 101.3 373.14 102.01Q374.4 102.72 376.01 102.72Q377.64 102.72 378.89 102Q380.15 101.27 380.85 99.94Q381.55 98.61 381.55 96.79V82.11H386.72V107H381.78V102.12L382.35 102.77Q381.48 105.09 379.44 106.32Q377.41 107.55 374.72 107.55ZM392.8 116.2V82.11H397.74V87.27L397.17 86.09Q398.52 83.98 400.82 82.77Q403.12 81.56 406.09 81.56Q409.63 81.56 412.45 83.28Q415.27 84.99 416.91 87.92Q418.56 90.85 418.56 94.56Q418.56 98.21 416.92 101.17Q415.29 104.12 412.47 105.84Q409.65 107.55 406.07 107.55Q403.19 107.55 400.82 106.36Q398.45 105.16 397.14 102.91L397.97 101.94V116.2ZM405.56 102.72Q407.77 102.72 409.48 101.66Q411.2 100.61 412.17 98.75Q413.15 96.9 413.15 94.56Q413.15 92.19 412.17 90.36Q411.2 88.53 409.48 87.46Q407.77 86.39 405.56 86.39Q403.4 86.39 401.67 87.45Q399.95 88.51 398.96 90.36Q397.97 92.21 397.97 94.56Q397.97 96.9 398.96 98.75Q399.95 100.61 401.67 101.66Q403.4 102.72 405.56 102.72ZM432.82 107.55Q428.97 107.55 426.11 105.68Q423.25 103.8 422.1 100.61L426.08 98.72Q427.09 100.86 428.87 102.1Q430.65 103.34 432.82 103.34Q434.66 103.34 435.81 102.5Q436.96 101.66 436.96 100.26Q436.96 99.34 436.45 98.77Q435.94 98.19 435.18 97.82Q434.43 97.45 433.64 97.25L429.73 96.14Q426.49 95.22 424.9 93.37Q423.32 91.52 423.32 89.04Q423.32 86.78 424.47 85.1Q425.62 83.42 427.64 82.49Q429.66 81.56 432.22 81.56Q435.62 81.56 438.29 83.24Q440.96 84.92 442.06 87.93L438.04 89.82Q437.3 88 435.71 86.94Q434.13 85.89 432.15 85.89Q430.45 85.89 429.45 86.69Q428.45 87.5 428.45 88.78Q428.45 89.66 428.91 90.23Q429.37 90.81 430.1 91.15Q430.84 91.5 431.62 91.73L435.67 92.92Q438.73 93.82 440.39 95.67Q442.06 97.52 442.06 100.12Q442.06 102.31 440.89 103.99Q439.72 105.67 437.65 106.61Q435.58 107.55 432.82 107.55Z";
/** «MEMBER», en trazos (menta). */
const LETRAS_MEMBER =
  "M206 136V125.57H207.82L211.73 130.88H210.86L214.68 125.57H216.5V136H214.59V127.74L215.34 127.93L211.36 133.2H211.14L207.28 127.93L207.91 127.74V136ZM221 136V125.57H227.94V127.25H222.91V129.93H227.66V131.61H222.91V134.32H227.94V136ZM231.83 136V125.57H233.65L237.56 130.88H236.69L240.51 125.57H242.33V136H240.43V127.74L241.17 127.93L237.19 133.2H236.97L233.11 127.93L233.74 127.74V136ZM246.84 136V125.57H251.24Q252.27 125.57 253.01 125.93Q253.75 126.28 254.14 126.94Q254.53 127.59 254.53 128.51Q254.53 129.23 254.15 129.85Q253.77 130.48 252.93 130.87L252.93 129.99Q253.7 130.29 254.15 130.73Q254.59 131.16 254.78 131.69Q254.97 132.22 254.97 132.8Q254.97 134.31 253.98 135.15Q252.99 136 251.24 136ZM248.74 134.32H251.43Q252.17 134.32 252.62 133.91Q253.06 133.49 253.06 132.81Q253.06 132.12 252.62 131.7Q252.17 131.28 251.43 131.28H248.74ZM248.74 129.61H251.33Q251.92 129.61 252.27 129.27Q252.63 128.94 252.63 128.39Q252.63 127.83 252.27 127.52Q251.92 127.2 251.33 127.2H248.74ZM259.01 136V125.57H265.95V127.25H260.92V129.93H265.67V131.61H260.92V134.32H265.95V136ZM269.84 136V125.57H273.73Q274.79 125.57 275.61 125.95Q276.43 126.34 276.89 127.07Q277.35 127.81 277.35 128.87Q277.35 129.94 276.84 130.7Q276.33 131.46 275.46 131.82L277.85 136H275.7L273.13 131.42L274.37 132.15H271.75V136ZM271.75 130.47H273.75Q274.27 130.47 274.64 130.27Q275.02 130.07 275.23 129.71Q275.45 129.34 275.45 128.86Q275.45 128.37 275.23 128.01Q275.02 127.65 274.64 127.45Q274.27 127.25 273.75 127.25H271.75Z";

/**
 * La insignia horizontal (480 × 160), la del contrato. `etiqueta` es su
 * nombre accesible en el idioma de quien la mira.
 */
export function InsigniaDeStartups({ id, etiqueta, className }: { id: string; etiqueta: string; className?: string }) {
  const p = `uts-insignia-${id}-`;
  return (
    <svg className={className} viewBox="0 0 480 160" width="480" height="160" role="img" aria-label={etiqueta} focusable="false">
      <defs>
        <linearGradient id={`${p}fondo`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#17223f" />
          <stop offset="1" stopColor="#0a0f1f" />
        </linearGradient>
        <linearGradient id={`${p}borde`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="480" y2="0">
          <stop offset="0" stopColor="#2563ff" />
          <stop offset=".55" stopColor="#22c9ee" />
          <stop offset="1" stopColor="#5ef2a5" />
        </linearGradient>
        <linearGradient id={`${p}anillo`} gradientUnits="userSpaceOnUse" x1="40" y1="26" x2="152" y2="134">
          <stop offset="0" stopColor="#2563ff" />
          <stop offset=".55" stopColor="#22c9ee" />
          <stop offset="1" stopColor="#5ef2a5" />
        </linearGradient>
        <linearGradient id={`${p}ruta`} gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="110" y2="0">
          <stop offset="0" stopColor="#2563ff" />
          <stop offset=".55" stopColor="#22c9ee" />
          <stop offset="1" stopColor="#5ef2a5" />
        </linearGradient>
        <radialGradient id={`${p}halo`} cx="96" cy="80" r="50" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#22c9ee" stopOpacity=".16" />
          <stop offset="1" stopColor="#22c9ee" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="1" y="1" width="478" height="158" rx="22" fill={`url(#${p}fondo)`} />
      <rect x="1" y="1" width="478" height="158" rx="22" fill="none" stroke={`url(#${p}borde)`} strokeOpacity=".55" strokeWidth="2" />
      <circle cx="96" cy="80" r="56" fill="#0b1226" stroke={`url(#${p}anillo)`} strokeWidth="3" />
      <circle cx="96" cy="80" r="49" fill={`url(#${p}halo)`} stroke="#ffffff" strokeOpacity=".14" strokeWidth="1" />
      <g transform="translate(63 62.675) scale(.55)">
        <path d={RUTA_LARGA} fill="none" stroke={`url(#${p}ruta)`} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
        <path d={RUTA_CORTA} fill="none" stroke={`url(#${p}ruta)`} strokeWidth="8" strokeLinecap="round" />
        <circle cx="10" cy="54" r="7" fill="#2563ff" />
        <circle cx="110" cy="54" r="7" fill="#5ef2a5" />
      </g>
      <path fill="#ffffff" d={LETRAS_UNTWICE} />
      {/* El punto de la «i» y el punto final del logotipo («UnTwice.»). */}
      <circle cx="312.34" cy="28.18" r="4.83" fill="#22c3e6" />
      <circle cx="383.73" cy="54.17" r="4.83" fill="#22c3e6" />
      <path fill="#c9d6f7" d={LETRAS_FOR_STARTUPS} />
      <path d="M181 130.75 H197" stroke="#5ef2a5" strokeOpacity=".7" strokeWidth="1.5" strokeLinecap="round" />
      <path fill="#5ef2a5" d={LETRAS_MEMBER} />
    </svg>
  );
}
