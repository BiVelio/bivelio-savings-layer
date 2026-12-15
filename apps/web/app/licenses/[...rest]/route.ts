import { noExiste } from "@/lib/api/respuestas";

/**
 * TODA RUTA DE `/licenses/…` QUE NO EXISTE: 404 en JSON, como en `/api/`
 * (app/api/[...rest]/route.ts, app-H9). Aquí solo existe
 * `/licenses/revocations`, que la llaman los programas instalados; lo demás
 * respondía la página HTML de 404 de la app.
 */
export { noExiste as GET, noExiste as HEAD, noExiste as POST, noExiste as PUT, noExiste as PATCH, noExiste as DELETE, noExiste as OPTIONS };
