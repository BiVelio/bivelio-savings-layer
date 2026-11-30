import { defineRouting } from 'next-intl/routing';
import { locales, defaultLocale } from './config';

// localePrefix defaults to 'always' → every locale is prefixed in the URL,
// including the default (`/es`, `/es/dashboard`), exactly like bivelio.com.
export const routing = defineRouting({
  locales,
  defaultLocale,
  // SIN CABECERA `Link:` DE HREFLANG (auditoría SEO, 2026-11-30). next-intl la
  // pone por defecto en cada respuesta con los doce idiomas de la MISMA ruta y
  // `x-default` en la URL sin prefijo (`/`, `/paper`), que responde con un 307.
  // Contradecía lo que dicen el <head> y el sitemap: `x-default` en /en/…, y en
  // /paper y /migrate-to-0.5 solo `en`, porque las otras once ediciones tienen
  // su `canonical` en /en. Los `hreflang` buenos ya los declara cada página
  // (`alternates.languages`) y el sitemap, con los mismos valores y con tests;
  // dos juegos distintos para la misma URL hacen que el buscador ignore el grupo.
  alternateLinks: false,
});
