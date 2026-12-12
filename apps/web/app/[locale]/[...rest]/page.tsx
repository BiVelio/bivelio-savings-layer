import { notFound } from "next/navigation";

import { metadatosDeLa404 } from "@/app/components/metadatos-de-la-404";

/**
 * ATRAPA TODA URL QUE NO ES UNA RUTA. Sin este fichero, una dirección
 * desconocida bajo un idioma (`/es/lo-que-sea`) no casaba con NINGÚN segmento
 * de `[locale]`, así que Next ni siquiera montaba el layout del idioma y
 * servía su 404 genérica: en inglés, con `<h1 class="next-error-h1">`, sin
 * cabecera ni enlace de vuelta. Un probador que se equivocara al copiar una
 * URL del README o del panel aterrizaba en una pantalla que no parecía de
 * BiVelio (hallazgo de la verificación de la 0.4.20).
 *
 * Con el catch-all la URL SÍ casa —aquí—, el layout del idioma se monta, y
 * `notFound()` deriva al `not-found.tsx` de al lado, que hereda cabecera, pie
 * y traducciones. Es la técnica que documenta next-intl para el app router.
 * Las URL sin idioma (`/no-existe`) llegan igual: el middleware las redirige
 * antes a `/<idioma>/no-existe`.
 */
/**
 * Los metadatos de la 404, en el idioma de la URL. La 404 se pinta en el
 * navegador con el <head> de ESTA ruta; sin ellos, la pestaña pasaba a «UnTwice
 * by BiVelio» y la descripción era la del layout raíz, en inglés (auditoría
 * final, 12-12-2026; ver metadatos-de-la-404.ts).
 */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return metadatosDeLa404(locale);
}

export default function CatchAllPage() {
  notFound();
}
