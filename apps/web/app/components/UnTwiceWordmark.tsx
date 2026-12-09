/* The «UnTwice.» and «BiVelio.» wordmarks of the UnTwice family: a brand-colour
   dot over each «i» and a brand-colour final period, like «BiVelio.» on
   bivelio.com. The drawing lives in app/untwice.css (`.wm`, `.wm-i`,
   `.wm-dot`), a port of untwice.com's wordmark sheet, measured for Plus
   Jakarta Sans at weights 500 to 800.

   NOT an image, like `BivelioWordmark`: real letters, so the mark is sharp at
   any size, inherits the colour around it and weighs nothing. The letters stay
   real text ("UnTwice.", "BiVelio."): search, copy and screen readers get the
   words, and forced colours or print show the plain letters.

   Logo lockups only. Running prose keeps "UnTwice", with no period. No ® or ™:
   neither name is a registered mark. */

/** «UnTwice.» with its two brand dots. */
export function UnTwiceWordmark({ className }: { className?: string }) {
  return (
    <span className={["wm", className].filter(Boolean).join(" ")}>
      UnTw<span className="wm-i">i</span>ce<span className="wm-dot">.</span>
    </span>
  );
}

/** «BiVelio.» in the same drawing, for the «by BiVelio.» signature. */
export function BivelioFirma({ className }: { className?: string }) {
  return (
    <span className={["wm", className].filter(Boolean).join(" ")}>
      B<span className="wm-i">i</span>Vel<span className="wm-i">i</span>o<span className="wm-dot">.</span>
    </span>
  );
}
