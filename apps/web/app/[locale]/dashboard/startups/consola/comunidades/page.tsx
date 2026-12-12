import { getTranslations } from "next-intl/server";

import { Notice } from "@/app/components/ui/Notice";
import { secretoDeStartups } from "@/lib/billing/startups";
import { enlaceDeSolicitud, tokenVigente } from "@/lib/startups/consola";
import { FalloDeBase, type Comunidad } from "@/lib/startups/datos";

import { GestorDeComunidades, type FichaDeComunidad } from "../_consola/GestorDeComunidades";
import { CabeceraDeLaConsola } from "../_consola/PestanasDeLaConsola";
import { abrirConsola, origenDeLaPagina } from "../_consola/abrir";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "startupsConsola" });
  return { title: t("metaTitle") };
}

/**
 * CONSOLA DE STARTUPS · COMUNIDADES: los socios del programa y su enlace
 * privado de solicitud. El enlace no se guarda: se deriva aquí con el secreto
 * (`tokenVigente`) y solo lo ve el emisor. Para cualquier otro, 404.
 */
export default async function ComunidadesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { repo } = await abrirConsola();
  const t = await getTranslations({ locale, namespace: "startupsConsola" });

  let comunidades: Comunidad[];
  let usos: number[];
  try {
    comunidades = await repo.comunidades();
    usos = await Promise.all(comunidades.map((c) => repo.invitacionesDeLaComunidad(c.id)));
  } catch (err) {
    if (!(err instanceof FalloDeBase)) throw err;
    return (
      <>
        <CabeceraDeLaConsola locale={locale} />
        <Notice tono="danger">{t("dbError")}</Notice>
      </>
    );
  }
  const secreto = secretoDeStartups();
  const origen = await origenDeLaPagina();
  const fichas: FichaDeComunidad[] = comunidades.map((c, i) => {
    const token = secreto ? tokenVigente(secreto, c) : null;
    return {
      id: c.id,
      codigo: c.codigo,
      nombre: c.nombre,
      contacto: c.contacto_email ?? "",
      modo: c.modo,
      dominios: c.dominios,
      notas: c.notas ?? "",
      activa: c.activa,
      enlace: token && token !== "desincronizado" ? enlaceDeSolicitud(origen, locale, token) : null,
      desincronizado: token === "desincronizado" || (!secreto && c.enlace_huella !== null),
      codigoEditable: usos[i] === 0,
    };
  });

  return (
    <>
      <CabeceraDeLaConsola locale={locale} />
      <section className="equipo stc">
        <GestorDeComunidades comunidades={fichas} sinSecreto={!secreto} />
      </section>
    </>
  );
}
