// Locale-aware navigation primitives. Use these EVERYWHERE instead of the ones
// from `next/link` / `next/navigation` so internal links keep the active locale
// prefix automatically (`<Link href="/dashboard">` → `/es/dashboard`).
//
// `Link` es el de next-intl salvo en app.untwice.com, donde los enlaces a la
// portada salen al sitio público y los de páginas públicas no se precargan
// (ver `./Enlace`). En cualquier otro host es exactamente el de next-intl.
export { redirect, usePathname, useRouter, getPathname } from './base';
export { Link } from './Enlace';
