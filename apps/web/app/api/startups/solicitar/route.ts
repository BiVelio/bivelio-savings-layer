import { NextResponse } from "next/server";

import { rechazoEnPausa } from "@/lib/api/pausa";
import { RateLimiter, ipDe } from "@/lib/rate-limit";
import { solicitar } from "@/lib/startups/acciones";
import { consolaEncendida } from "@/lib/startups/consola";
import { cuerpoDe, json, noExiste, siFallaLaBase } from "@/lib/startups/rutas";
import { contextoDeVerdad, origenDeLosEnlaces } from "@/lib/startups/servidor";

/**
 * POST /api/startups/solicitar — EL FORMULARIO PÚBLICO DEL ENLACE DE UNA
 * COMUNIDAD (/<l>/startups/solicitar/<token>). Sin sesión.
 *
 * `{ token, empresa, web, email, nota?, idioma?, sol_extra? }`. `sol_extra` es
 * el CAMPO TRAMPA: fuera de la vista y con un nombre que ningún navegador
 * autorrellena. Si llega con algo, la solicitud se guarda igual pero marcada
 * (`trampa`): nunca se aprueba sola y el emisor la ve aparte en la cola, por si
 * era una persona.
 *
 * Contra el abuso, lo de la app (lib/rate-limit.ts, en memoria por instancia):
 * por IP (5 cada 10 min, 300 en total) ANTES de nada; por correo y por dominio
 * (3 al día) solo DESPUÉS de comprobar el enlace y los datos (sin enlace nadie
 * puede agotar el cupo de una empresa). Además: correo de usar y tirar fuera,
 * correo del dominio de la web (D9), sin correos gratuitos como dominio de
 * empresa, y la misma dirección para el mismo dominio no se guarda dos veces
 * (misma respuesta: el formulario no revela qué empresas están dentro).
 *
 * Con la consola apagada, con un token sin comunidad, retirado, en pausa o
 * «solo invitación», y con cualquier otro método: 404.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Si la comunidad aprueba sola, el correo sale en la misma petición.
export const maxDuration = 30;

const POR_IP = new RateLimiter(10 * 60_000, 5, 300);
const POR_CORREO = new RateLimiter(24 * 3_600_000, 3, 100_000);
const POR_DOMINIO = new RateLimiter(24 * 3_600_000, 3, 100_000);

export async function GET(): Promise<NextResponse> {
  return noExiste();
}
export { GET as PUT, GET as PATCH, GET as DELETE, GET as OPTIONS, GET as HEAD };

export async function POST(req: Request): Promise<NextResponse> {
  if (!consolaEncendida()) return noExiste();
  const pausa = rechazoEnPausa();
  if (pausa) return pausa;
  if (!POR_IP.permitir(ipDe(req)).ok) return json({ code: "limite" }, 429);
  const c = await cuerpoDe(req);
  if (!c) return json({ code: "cuerpo" }, 400);

  try {
    const r = await solicitar(
      contextoDeVerdad(origenDeLosEnlaces(new URL(req.url).origin)),
      {
        token: c.token,
        empresa: c.empresa,
        web: c.web,
        email: c.email,
        nota: c.nota,
        idioma: c.idioma,
        trampa: typeof c.sol_extra === "string" && c.sol_extra.trim() !== "",
      },
      // Los dos se cuentan (no se corta al primero): cada intento gasta de los dos cupos.
      { limitar: (correo, dominio) => [POR_CORREO.permitir(correo).ok, POR_DOMINIO.permitir(dominio).ok].every(Boolean) },
    );
    if (r.resultado === "no_existe") return noExiste();
    if (r.resultado === "limite") return json({ code: "limite" }, 429);
    if (r.resultado === "invalida") return json({ code: r.fallo }, 400);
    return json({ ok: true });
  } catch (err) {
    return siFallaLaBase(err, "startups/solicitar");
  }
}
