import { createNavigation } from 'next-intl/navigation';
import { routing } from './routing';

// Las primitivas de next-intl, tal cual. La app las importa de `./navigation`,
// que cambia el `Link` por el de `./Enlace` (el que mira el host).
export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
