import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";

/**
 * La MISMA factura de ejemplo que `HowItWorks.tsx`, y no por casualidad: esta
 * tarjeta la cachean LinkedIn y X durante días, así que una cifra que aquí se
 * quede vieja sigue circulando aunque la página ya diga otra cosa. Primero fue
 * «$330 → $160» escrito a mano; después «$100 → $90», del suelo de la tirada
 * sintética del 12-09. Ahora, como la página: la factura de partida y «depende»
 * — cuánto baja depende de cuánto repite el tráfico, y eso no cabe en un número.
 */
const FACTURA_EJEMPLO = 100;

import { locales } from "@/i18n/config";

/**
 * Tarjeta social de «¿Dónde se instala el ahorro?», una por idioma — el mismo
 * patrón que la OG de la landing. El gancho aquí es el propio diagrama: la
 * capa en verde entre «tu aplicación» y la API, con la factura antes/después.
 * Texto desde las mismas traducciones que la página, para no desincronizarse.
 */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "UnTwice — how it works";

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

const INK = "#0F1218";
const INK_SOFT = "#5A6070";
const LINE = "#DEE4E7";
const MINT = "#14A06F";
const MINT_SOFT = "#E7F6EE";
const PANEL = "#F4F6F9";

function Node({ title, mint }: { title: string; mint?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: mint ? MINT_SOFT : "#FFFFFF",
        border: `2px solid ${mint ? MINT : LINE}`,
        borderRadius: 14,
        padding: "14px 22px",
        fontSize: 26,
        fontWeight: 700,
        color: mint ? MINT : INK,
        letterSpacing: -0.5,
      }}
    >
      {title}
    </div>
  );
}

function Arrow() {
  return <div style={{ display: "flex", fontSize: 30, color: INK_SOFT }}>→</div>;
}

export default async function Image({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "howItWorks" });

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: 16,
          background: "#FDFDFD",
          padding: "48px 80px 44px",
          borderTop: `10px solid ${MINT}`,
          fontFamily: "sans-serif",
        }}
      >
        {/* LA MARCA DE UNTWICE (12-12-2026): el dibujo de la ruta, «UnTwice» y
            «by BiVelio», como el logotipo del sitio (UnTwiceLogo.tsx). Antes,
            un cuadrado «B/» con «BiVelio» y «BV-SALA · UNTWICE» debajo. */}
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <svg width="90" height="48" viewBox="0 0 120 64">
            <defs>
              <linearGradient id="og-ruta" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="110" y2="0">
                <stop offset="0" stopColor="#2563ff" />
                <stop offset=".55" stopColor="#22c9ee" />
                <stop offset="1" stopColor="#5ef2a5" />
              </linearGradient>
            </defs>
            <path d="M10 54 V36 Q10 28 18 28 H30 Q38 28 38 20 V14 Q38 6 46 6 H100 Q110 6 110 16 V54" fill="none" stroke="url(#og-ruta)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M10 54 H110" fill="none" stroke="url(#og-ruta)" strokeWidth="8" strokeLinecap="round" />
            <circle cx="10" cy="54" r="7" fill="#2563ff" />
            <circle cx="110" cy="54" r="7" fill="#5ef2a5" />
          </svg>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 30, fontWeight: 800, color: INK, letterSpacing: -0.6 }}>UnTwice</div>
            <div style={{ fontSize: 17, color: INK_SOFT, letterSpacing: 0.4 }}>by BiVelio</div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ display: "flex", fontSize: 54, fontWeight: 700, letterSpacing: -1.8, lineHeight: 1.08, color: INK, maxWidth: 1040 }}>
            {`${t("title")} ${t("titleAccent")}`}
          </div>
          {/* EL DIAGRAMA ARRIBA Y LA FACTURA DEBAJO, en dos líneas. Antes iban
              en una sola fila: la factura no cabía a la derecha de las tres
              cajas y se cortaba («$100 → It depen…»); en alemán, además, se
              montaba sobre «Anbieter-API». Así cabe el idioma más largo. */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 16,
              background: PANEL,
              border: `2px solid ${LINE}`,
              borderRadius: 18,
              padding: "20px 28px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <Node title={t("nodeApp")} />
              <Arrow />
              <Node title="BV-SALA" mint />
              <Arrow />
              <Node title={t("nodeApi")} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, borderTop: `2px solid ${LINE}`, paddingTop: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ display: "flex", fontSize: 30, color: INK_SOFT }}>${FACTURA_EJEMPLO}</div>
                <div style={{ display: "flex", fontSize: 32, fontWeight: 700, color: MINT }}>→ {t("billWith")}</div>
              </div>
              <div style={{ display: "flex", fontSize: 17, color: INK_SOFT, letterSpacing: 1.5, textTransform: "uppercase" }}>
                {t("billDepends")}
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: `2px solid ${LINE}`, paddingTop: 24 }}>
          <div style={{ display: "flex", fontSize: 25, color: INK, fontWeight: 700 }}>untwice.com</div>
          <div style={{ display: "flex", fontSize: 22, color: INK_SOFT }}>{t("mAfterV")}</div>
        </div>
      </div>
    ),
    size,
  );
}
