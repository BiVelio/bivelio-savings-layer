"use client";

import { useTranslations, useLocale } from "next-intl";

import { useRouter } from "@/i18n/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { BASE, authConfigured } from "@/lib/supabase/env";
import { enPausa } from "@/lib/mudanza/pausa";
import { corporateUrl } from "@/lib/corporate";
import { safeNextPath } from "@/app/auth/safe-next";
import { textoDeErrorDeAuth } from "@/lib/auth/error-de-auth";
import { nextEnElIdioma } from "@/lib/auth/next-en-el-idioma";
import { LICENSE_CLOUD_URL } from "@/app/components/LegalGoverns";
import { sufijoDeIdsDeClicDelAlta } from "@/lib/medicion/ids-de-clic-navegador";

import { Button } from "@/vendor/affectui/button-clean";
import { TextField } from "@/vendor/affectui/text-field-clean";

import { AccesoEnviado, MensajeDeAcceso } from "./acceso/AccesoEstado";
import {
  ESPERA_DEL_ENLACE_MS,
  botonDelEnlaceApagado,
  esAltaDeCuentaExistente,
  fraseDeCuentaExistente,
  pasoAlVencerLaEspera,
  pedirEnlaceDeAcceso,
  subvistaDeEnvio,
  type PasoDelEnlace,
} from "./acceso/alta-con-cuenta";
import { CampoClave } from "./acceso/CampoClave";
import { correoDeLaConsulta, direccionSinCorreo, tomarCorreoParaElAlta } from "./acceso/correo-del-alta";
import { EnlaceConDestino } from "./acceso/EnlaceConDestino";
import { Icono } from "./acceso/iconos";
import { IntroDeAcceso } from "./acceso/PersonajeDeAcceso";

type Msg = { type: "error" | "info" | "idle"; text: string };

/**
 * «BV-SALA» no se parte por el guion (a 320 px salía «BV-» al final de una
 * línea y «SALA» al principio de la siguiente). Solo se envuelve el nombre:
 * el texto del mensaje no cambia.
 */
function sinPartirElNombre(trozos: ReactNode): ReactNode {
  const lista = Array.isArray(trozos) ? trozos : [trozos];
  return lista.flatMap((trozo, i) =>
    typeof trozo === "string"
      ? trozo.split(/(BV-SALA)/).map((parte, j) => (parte === "BV-SALA" ? <span key={`${i}-${j}`} className="acc-nw">{parte}</span> : parte))
      : [trozo],
  );
}

/**
 * EL FORMULARIO DE ENTRADA Y DE ALTA, con lo que lo rodea en la tarjeta.
 *
 * Desde la propuesta «castillo» (10-12-2026) la tarjeta entera depende de la
 * vista, así que el formulario pinta también lo de alrededor, que le llega ya
 * escrito desde la página (servidor):
 *   · `intro`: el titular y la entradilla de la vista normal. La vista
 *     «¿La olvidaste?» pinta los suyos («Restablece tu contraseña»): la
 *     pantalla tiene siempre UN `<h1>`, el de lo que se ve;
 *   · `avisos`: lo que va entre el titular y los campos (la vuelta de Stripe,
 *     el enlace ya usado, el plan elegido en el alta);
 *   · `pie`: lo que va bajo el formulario (el cruce entre entrada y alta, la
 *     salida al motor open source). En la vista de recuperación, en su lugar,
 *     «← Volver a iniciar sesión».
 * Cuando el envío terminó (la subvista «revisa tu correo», o «Ya tienes una
 * cuenta», donde no se ha enviado nada: opción D) no queda nada de eso: su
 * título pasa a ser el `<h1>`.
 */
export default function AuthForm({
  mode,
  intro,
  avisos,
  pie,
}: {
  mode: "signup" | "login";
  intro: ReactNode;
  avisos?: ReactNode;
  pie?: ReactNode;
}) {
  const t = useTranslations("auth");
  const tn = useTranslations("nav");
  const tm = useTranslations("mantenimiento");
  const locale = useLocale();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<Msg>({ type: "idle", text: "" });
  const [loading, setLoading] = useState(false);
  // Sub-vista de recuperación: solo aparece en login. Pide el email y manda el
  // enlace de reset. El cambio de contraseña se hace en /reset-password, adonde
  // lleva ese enlace tras pasar por /auth/callback.
  const [view, setView] = useState<"form" | "reset">("form");
  // EL ENLACE PARA ENTRAR DE LA TARJETA «YA TIENES UNA CUENTA» (opción D,
  // 13-12-2026). El alta no lo manda: lo pide la persona con un botón. Aquí se
  // guarda en qué punto está, el texto del error si lo hubo, adónde lleva el
  // enlace (lo que el alta calculó al enviar el formulario) y si el botón
  // sigue apagado por la ventana de envío de Supabase.
  const [enlace, setEnlace] = useState<{ paso: PasoDelEnlace; error?: string }>({ paso: "sin-pedir" });
  const [redirectDelEnlace, setRedirectDelEnlace] = useState<string | null>(null);
  const [enlaceEnEspera, setEnlaceEnEspera] = useState(false);
  const pidiendoEnlace = useRef(false);
  const tandaDelEnlace = useRef(0);
  const relojDelEnlace = useRef<ReturnType<typeof setTimeout> | null>(null);
  const formulario = useRef<HTMLFormElement>(null);
  const vistaAnterior = useRef(view);

  // AL CAMBIAR DE VISTA (no al montar): el foco va al titular nuevo —el botón
  // que se pulsó ya no existe— y la pestaña dice dónde se está.
  useEffect(() => {
    if (vistaAnterior.current === view) return;
    vistaAnterior.current = view;
    formulario.current?.closest(".acc-card")?.querySelector<HTMLElement>("h1")?.focus();
  }, [view]);
  // EL ALTA CON LA DIRECCIÓN YA ESCRITA. «Crear una cuenta», en la tarjeta
  // «Revisa tu bandeja» de la recuperación, deja aquí la dirección que se
  // escribió, en la memoria de la página y no en la URL; un enlace directo
  // puede traerla en la consulta (`?email=`). Se recoge al montar, validada y
  // normalizada (acceso/correo-del-alta.ts), y solo llega al `value` del
  // campo, y si el campo sigue vacío. Un `?email=` se quita de la barra, sea
  // válido o no: el resto de la consulta (el `next` con el plan) se queda.
  useEffect(() => {
    if (mode !== "signup") return;
    const correo = tomarCorreoParaElAlta() ?? correoDeLaConsulta(window.location.search);
    if (correo) setEmail((escrito) => escrito || correo);
    const sinCorreo = direccionSinCorreo(window.location.href);
    // Con `null`, como pide Next (igual que BotonDeTema con `?tema=`).
    if (sinCorreo !== null) window.history.replaceState(null, "", sinCorreo);
  }, [mode]);
  // El reloj del botón no sobrevive a la pantalla.
  useEffect(
    () => () => {
      if (relojDelEnlace.current) clearTimeout(relojDelEnlace.current);
    },
    [],
  );
  useEffect(() => {
    if (view !== "reset") return;
    const antes = document.title;
    document.title = t("resetTabTitle");
    return () => {
      document.title = antes;
    };
  }, [view, t]);

  /**
   * ADÓNDE VOLVER DESPUÉS DE ENTRAR. Lo trae `?next=` y lo pone, por ahora, el
   * enlace de una invitación: quien la recibe sin sesión iniciada tenía que
   * firmar y luego VOLVER AL CORREO a buscar el enlace otra vez, que es el tipo
   * de paso manual que sobra en un producto que se vende solo.
   *
   * SE LEE AL ENVIAR, no con `useSearchParams()`. Ese hook obliga a envolver el
   * formulario en un `<Suspense>` y saca de la generación estática a `/login` y
   * `/signup` — el build lo rechaza de plano. Aquí el dato solo hace falta cuando
   * alguien pulsa el botón, y en ese momento el cliente ya existe.
   *
   * Pasa por `safeNextPath`, el mismo guardián que ya usan /auth/callback y
   * /auth/refresh: un `next` sin validar es una redirección abierta (CWE-601), y
   * llega directamente de una URL que fabrica cualquiera.
   */
  function destinoPedido(): string | null {
    if (typeof window === "undefined") return null;
    const pedido = new URLSearchParams(window.location.search).get("next");
    return pedido ? safeNextPath(pedido) : null;
  }

  // ESCRITURAS EN PAUSA (lib/mudanza/pausa.ts). El alta y la recuperación van del
  // navegador a Supabase, sin pasar por la API: hay que cerrarlas aquí. Entrar
  // con la contraseña sigue abierto.
  const pausa = enPausa();
  const cerrado = pausa && (mode === "signup" || view === "reset");
  // CON LA BASE NUEVA, quien no se copió no tiene cuenta y nadie se lo diría: el
  // acceso responde «correo o contraseña incorrectos» y la recuperación, que el
  // correo está enviado. En pausa no se dice: no la podría crear.
  const cuentaMudada = mode === "login" && BASE === "nueva" && !pausa;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (cerrado) return; // el aviso ya está a la vista
    const destino = destinoPedido();
    if (!authConfigured) {
      setMsg({ type: "error", text: t("notWired") });
      return;
    }
    // El formulario lleva `noValidate`, así que `required` no para nada: sin esto
    // un envío vacío llegaba a Supabase como alta anónima y volvía en inglés.
    if (!email.trim() || (view !== "reset" && !password)) {
      setMsg({ type: "error", text: t(view === "reset" ? "errors.emailInvalid" : "errors.missingFields") });
      return;
    }
    setLoading(true);
    setMsg({ type: "idle", text: "" });
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    try {
      if (view === "reset") {
        // El enlace del email vuelve a /auth/callback, que crea la sesión de
        // recuperación y redirige a la página de nueva contraseña (con locale).
        const next = encodeURIComponent(`/${locale}/reset-password`);
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth/callback?next=${next}`,
        });
        if (error) throw error;
        setMsg({ type: "info", text: t("resetEmailSent") });
      } else if (mode === "signup") {
        // El `?next=` NO es cosmético: la plantilla de correo compartida de la
        // suite construye el enlace desde `{{ .RedirectTo }}` + `&token_hash=…`,
        // así que un redirectTo SIN query string produce una URL malformada. Y
        // además conserva el idioma, igual que ya hace la rama de recuperación.
        // El `next` pedido va en el idioma de ESTA página (auditoría del 10-12,
        // ADS-M3): quien cambió de idioma en el alta recibe el correo, la
        // confirmación y el panel en el que eligió (next-en-el-idioma.ts). Lo
        // usan los dos correos del alta: la confirmación y, si la cuenta ya
        // existía y la persona lo pide, el enlace para entrar.
        const nextSignup = encodeURIComponent(destino ? nextEnElIdioma(destino, locale) : `/${locale}/dashboard`);
        // El clic del anuncio (`gclid`, `gbraid`, `wbraid`), si lo hay, viaja
        // en el enlace de confirmación como parámetros de primer nivel, junto
        // a `next`: el callback los pasa a /signup/success, donde se cuenta la
        // conversión. Sin ellos, el enlace es el de siempre (ids-de-clic.ts).
        const anuncio = sufijoDeIdsDeClicDelAlta();
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${nextSignup}${anuncio}`,
          },
        });
        if (error) throw error;
        // CUENTA EXISTENTE: Supabase no crea nada y NO envía el correo de
        // confirmación — `identities` llega vacío. Decirle «revisa tu correo» a
        // quien olvidó su cuenta es engañoso, así que se le dice la verdad
        // (dueño, 2026-11-16, #569). Con eso el alta SÍ deja ver que un correo
        // tiene cuenta: se decidió aquel día, y la respuesta de Supabase ya lo
        // distinguía.
        //
        // OPCIÓN D (CEO, 13-12-2026): «LA OPCION D creo que es la mejor verdad?
        // La otra es como que altera una posible vulnerabilidad». Cambia en
        // parte lo del 16-11, que además mandaba aquí mismo un enlace de acceso:
        // AQUÍ YA NO SE ENVÍA NADA. Con el envío automático, cualquiera que
        // escribiera una dirección ajena en el alta hacía llegar un correo a
        // ese buzón. La tarjeta ofrece «Iniciar sesión» (con el destino) y un
        // botón, «Envíame un enlace para entrar»: el enlace solo sale si la
        // persona lo pulsa (`pedirEnlace`, abajo). Aquí solo se guarda adónde
        // llevaría, que es lo mismo que hasta hoy: el `next` saneado y en el
        // idioma de la página, sin los identificadores del anuncio. La
        // contraseña recién escrita no se guarda: la tarjeta lo dice.
        if (esAltaDeCuentaExistente(data)) {
          setRedirectDelEnlace(`${window.location.origin}/auth/callback?next=${nextSignup}`);
          reiniciarEnlace();
          setMsg({ type: "info", text: t("existingAccount") });
        } else {
          setMsg({ type: "info", text: t("checkEmail") });
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (destino) {
          // Navegación DURA a propósito. El `destino` ya viene con su prefijo de
          // idioma (`/es/invitacion/…`), y el router de next-intl le añadiría
          // otro: `/es/es/invitacion/…`. Una recarga completa tras iniciar sesión
          // no cuesta nada y no tiene ese modo de fallo.
          window.location.assign(destino);
          return;
        }
        router.push("/dashboard");
        router.refresh();
      }
    } catch (err) {
      setMsg({ type: "error", text: textoDeErrorDeAuth(err, t) });
    } finally {
      setLoading(false);
    }
  }

  /** La tarjeta «Ya tienes una cuenta» empieza de cero: sin enlace pedido y con el botón encendido. */
  function reiniciarEnlace() {
    if (relojDelEnlace.current) clearTimeout(relojDelEnlace.current);
    relojDelEnlace.current = null;
    pidiendoEnlace.current = false;
    // Una respuesta que llegue de una tarjeta anterior («Usar otro correo»
    // mientras se enviaba) ya no pinta nada en esta.
    tandaDelEnlace.current += 1;
    setEnlaceEnEspera(false);
    setEnlace({ paso: "sin-pedir" });
  }

  /**
   * «ENVÍAME UN ENLACE PARA ENTRAR»: el único sitio desde el que sale ese
   * correo, y solo al pulsar el botón (opción D, 13-12-2026). Mientras envía no
   * admite otro clic. Si sale, o si Supabase dice que ahora no puede enviar
   * otro, el botón queda apagado `ESPERA_DEL_ENLACE_MS` (la ventana de
   * Supabase): antes de eso, otro clic solo podía devolver el límite. El límite
   * no prueba que haya salido un correo y su frase no lo afirma
   * (acceso/alta-con-cuenta.ts). Cualquier otro error se enseña como error y
   * se puede reintentar.
   */
  async function pedirEnlace() {
    if (!redirectDelEnlace || pidiendoEnlace.current || botonDelEnlaceApagado(enlace.paso, enlaceEnEspera)) return;
    pidiendoEnlace.current = true;
    const tanda = tandaDelEnlace.current;
    setEnlace({ paso: "enviando" });
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const aviso = await pedirEnlaceDeAcceso(createClient().auth, email, redirectDelEnlace);
      if (tanda !== tandaDelEnlace.current) return;
      setEnlaceEnEspera(true);
      // Al vencer la espera el botón se enciende, y la frase del límite («ahora
      // mismo no podemos enviarte otro enlace») deja de ser cierta: se quita.
      relojDelEnlace.current = setTimeout(() => {
        setEnlaceEnEspera(false);
        setEnlace((antes) => ({ ...antes, paso: pasoAlVencerLaEspera(antes.paso) }));
      }, ESPERA_DEL_ENLACE_MS);
      setEnlace({ paso: aviso === "existingAccountLinkRecent" ? "limite" : "enviado" });
    } catch (err) {
      if (tanda !== tandaDelEnlace.current) return;
      setEnlace({ paso: "error", error: textoDeErrorDeAuth(err, t) });
    } finally {
      if (tanda === tandaDelEnlace.current) pidiendoEnlace.current = false;
    }
  }

  const enReset = view === "reset";

  // QUÉ PASÓ AL ENVIAR. Los avisos de éxito —alta pendiente de confirmar,
  // cuenta que ya existía (ahí no se envió nada: opción D) y enlace de
  // recuperación— dejan de ser una franja sobre un formulario que ya no sirve
  // y pasan a ser una subvista propia. Se deduce del texto que `onSubmit` ya dejó en `msg`
  // (todos salen de `t`): acceso/alta-con-cuenta.ts.
  const enviado = subvistaDeEnvio(msg, t);

  if (enviado) {
    const enlaceApagado = botonDelEnlaceApagado(enlace.paso, enlaceEnEspera);
    return (
      <AccesoEnviado
        icono="correo"
        nivel={1}
        titulo={
          enviado === "existente"
            ? t("sentTitleExisting")
            : enviado === "nueva"
              ? t("sentTitleNew")
              : t("sentTitleReset")
        }
        correo={email}
        etiquetaCorreo={t("sentEmailLabel")}
        // SIN CUENTA, SIN CALLEJÓN (CEO, 12-12-2026: no estaba registrado y
        // esperaba un correo que no llegó). Esta tarjeta es la misma para
        // cualquier dirección: ESTA PANTALLA no dice si tiene cuenta. Otras sí
        // lo dejan ver (el alta, arriba, con «Ya tienes una cuenta»), así que
        // no es un secreto que el producto guarde; decir aquí «no existe» pide
        // consultar el Supabase compartido y es decisión del CEO
        // (acceso/correo-del-alta.ts). La tarjeta dice qué hacer si no llega
        // nada y ofrece el alta con la dirección ya escrita. Si en el alta la
        // cuenta sí existía («existente»), no se ha enviado nada: se entra con
        // la contraseña o se pide el enlace con el botón.
        nota={enviado === "recuperacion" ? t("resetNoAccountHint") : undefined}
        acciones={
          <>
            {/* Tras cambiar de base, también aquí: es donde alguien espera un correo que no llegará. */}
            {enviado === "recuperacion" && cuentaMudada ? <MensajeDeAcceso tipo="info">{tm("cuenta")}</MensajeDeAcceso> : null}
            {enviado === "existente" ? (
              <>
                {/* Lo que pasó con el enlace PEDIDO: salió, o falló. El límite
                    de envío no va aquí: cambia la frase de la tarjeta. */}
                {enlace.paso === "enviado" ? <MensajeDeAcceso tipo="info">{t("existingAccountLinkSent")}</MensajeDeAcceso> : null}
                {enlace.paso === "error" && enlace.error ? <MensajeDeAcceso tipo="error">{enlace.error}</MensajeDeAcceso> : null}
                {/* Lo principal: entrar con la contraseña, sin perder el destino. */}
                <EnlaceConDestino a="/login" className="btn btn-primary btn-block">
                  {t("signIn")}
                </EnlaceConDestino>
                {/* `aria-disabled` y no `disabled`: el foco no se cae del botón
                    al apagarse (como el Button de affectUI mientras carga). El
                    clic lo para `pedirEnlace`. */}
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  aria-disabled={enlaceApagado || undefined}
                  aria-busy={enlace.paso === "enviando" || undefined}
                  onClick={pedirEnlace}
                >
                  {/* Mientras envía, el mismo «Un momento…» del botón del formulario:
                      que se vea (y se oiga) que el clic ha hecho algo. */}
                  {enlace.paso === "enviando" ? t("working") : t("existingAccountSendLink")}
                </button>
              </>
            ) : null}
            {enviado === "recuperacion" ? (
              <EnlaceConDestino a="/signup" correo={email} className="btn btn-ghost btn-block">
                {t("resetCreateAccount")}
              </EnlaceConDestino>
            ) : null}
            <button
              type="button"
              className="acc-enlace"
              onClick={() => {
                setMsg({ type: "idle", text: "" });
                reiniciarEnlace();
                if (enviado === "recuperacion") setView("form");
              }}
            >
              {enviado === "recuperacion" ? t("backToLogin") : t("useAnotherEmail")}
            </button>
          </>
        }
      >
        {enviado === "existente" ? t(fraseDeCuentaExistente(enlace.paso)) : msg.text}
      </AccesoEnviado>
    );
  }

  const conError = msg.type === "error";

  return (
    <>
      {/* La vista «¿La olvidaste?» es del login: su mismo personaje (el
          guardián), así que la tira de la escena —los otros tres— no lo
          repite en el móvil. El gato es el de /reset-password. */}
      {enReset ? (
        <IntroDeAcceso titulo={t("resetTitle")} sub={<p className="sub">{t("resetSubtitle")}</p>} personaje="guardian" />
      ) : (
        intro
      )}
      {enReset ? null : avisos}
      {pausa ? <MensajeDeAcceso tipo="info">{tm("acceso")}</MensajeDeAcceso> : null}
      {cuentaMudada ? <MensajeDeAcceso tipo="info">{tm("cuenta")}</MensajeDeAcceso> : null}
      <form ref={formulario} onSubmit={onSubmit} noValidate aria-busy={loading || undefined} data-vista={view}>
        {msg.type !== "idle" ? (
          <MensajeDeAcceso tipo={msg.type} id="auth-aviso">
            {msg.text}
          </MensajeDeAcceso>
        ) : null}
        <TextField
          className="acc-campo"
          id="email"
          label={t("workEmail")}
          type="email"
          icon={<Icono nombre="correo" />}
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("emailPlaceholder")}
          invalid={conError}
          aria-describedby={conError ? "auth-aviso" : undefined}
        />
        {!enReset ? (
          <CampoClave
            id="password"
            etiqueta={t("password")}
            valor={password}
            alCambiar={setPassword}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            placeholder="••••••••"
            invalido={conError}
            descritoPor={conError ? "auth-aviso" : undefined}
            mostrar={t("showPassword")}
            ocultar={t("hidePassword")}
            // «¿La olvidaste?», en la fila de la etiqueta y detrás del campo en
            // el DOM: abre aquí mismo la vista de recuperación (como antes).
            accesorio={
              mode === "login" ? (
                <button
                  type="button"
                  className="acc-olvido"
                  onClick={() => {
                    setMsg({ type: "idle", text: "" });
                    setView("reset");
                  }}
                >
                  {t("forgotShort")}
                  <span className="sr-only"> {t("forgotShortSr")}</span>
                </button>
              ) : undefined
            }
          />
        ) : null}
        {/* El Button de affectUI: mientras se espera al servidor no admite otro
            envío (`aria-disabled` + clic anulado) y una banda de luz recorre el
            rótulo. Es el único movimiento de la pantalla, y solo en ese rato. */}
        <Button className="acc-enviar" type="submit" variant="primary" size="xl" block loading={loading} disabled={cerrado}>
          {loading ? t("working") : enReset ? t("sendResetLink") : mode === "signup" ? t("createAccountCta") : t("signInCta")}
        </Button>
        {/* Bajo el botón de alta, qué se acepta al crear la cuenta: las
            condiciones de la nube (LICENSE-CLOUD.md) y la política de privacidad
            de BiVelio, que es la que cubre el correo y la organización
            (`privacyPage.account`). En otra pestaña: leerlas no borra lo
            tecleado. Y se avisa a quien usa lector de pantalla con el mismo
            texto y la misma forma que el resto de enlaces que abren otra
            pestaña (`nav.newTab` en un `sr-only` tras el contenido, como el
            enlace del aviso de cookies: i18n/Enlace.tsx). */}
        {mode === "signup" ? (
          <p className="acc-legal">
            {t.rich("signupLegal", {
              terms: (c) => (
                <a href={LICENSE_CLOUD_URL} target="_blank" rel="noopener noreferrer">
                  {sinPartirElNombre(c)}
                  <span className="sr-only"> {tn("newTab")}</span>
                </a>
              ),
              privacy: (c) => (
                <a href={corporateUrl("/privacy", locale)} target="_blank" rel="noopener noreferrer">
                  {c}
                  <span className="sr-only"> {tn("newTab")}</span>
                </a>
              ),
            })}
          </p>
        ) : null}
      </form>
      {enReset ? (
        <p className="acc-cruce">
          <button
            type="button"
            className="acc-enlace"
            onClick={() => {
              setMsg({ type: "idle", text: "" });
              setView("form");
            }}
          >
            {t("backToLogin")}
          </button>
        </p>
      ) : (
        pie
      )}
    </>
  );
}
