/* The UnTwice route mark on its own (the long way round and the straight
   shortcut under it), without the words: where the full lockup does not fit,
   such as the head of a receipt. Decorative: always `aria-hidden`.

   Same drawing as the one inside the lockup (UnTwiceLogo.tsx). The gradient is
   in user space so the straight line is painted, and each mark on a page needs
   its own gradient id: pass a different `id` to each. */
export function UnTwiceRuta({ id, className }: { id: string; className?: string }) {
  const gradiente = `ut-r-${id}`;
  return (
    <svg className={className} viewBox="0 0 120 64" aria-hidden="true" focusable="false">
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
  );
}
