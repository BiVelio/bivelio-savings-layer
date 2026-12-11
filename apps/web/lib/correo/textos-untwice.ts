// Solo el TIPO: invitacion.ts importa este módulo, y un valor de vuelta sería un ciclo.
import type { Idioma } from "./invitacion";

/**
 * LOS TEXTOS DE LOS CORREOS DE UNTWICE — solo los de Savings (auth e invitación
 * a un equipo). Privacy/Shield y GPOS no leen nada de aquí.
 *
 * POR QUÉ UN FICHERO APARTE. Hasta el 10-12-2026 la copy de los correos de auth
 * era de la plataforma («su cuenta de BiVelio», de usted) y la compartían los
 * tres productos. El dueño recibió la confirmación de alta de Savings y dijo «me
 * llega como Savings y sin estilo propio… hay que mejorarlo drásticamente»:
 * Savings pasa a hablar como UnTwice, de tú como untwice.com, con su propia
 * carcasa (carcasa-untwice.ts). Lo de los otros dos productos no se toca.
 *
 * LOS DOCE IDIOMAS. Cada idioma tiene TRES piezas: `TEXTOS_AUTH_UNTWICE[idioma]`
 * (una por acción), `COMUNES_UNTWICE[idioma]` e `INVITACION_UNTWICE[idioma]`, y
 * las tres son `Record<Idioma, …>`: un idioma nuevo en `Idioma` no compila hasta
 * que tiene su copy de UnTwice, así que nunca sale un correo con dos idiomas
 * mezclados ni con la copy vieja de BiVelio. es y en, del redactor; los otros
 * diez, de traducción (10-12-2026), con el tratamiento que usa la app en
 * `messages/<idioma>.json`: tú en ca, it y pt (europeo); du en de; je en nl; ty
 * en pl; sen en tr; vous en fr; Anda en id; bạn en vi.
 *
 * TRAMPA PARA QUIEN TRADUZCA: un test prohíbe /Shield|Privacy|suite/i en todo el
 * correo, sin mirar límites de palabra. En francés no valen «ensuite», «tout de
 * suite» ni «suite à»; en italiano y neerlandés, la palabra corriente «privacy».
 *
 * REGLAS DE LA COPY (decisiones del dueño): corta y verdadera; nunca «never pay
 * twice»; ninguna cifra; como mucho una línea de marketing (el lema, una vez, en
 * el pie); el enlace caduca, pero el código no sabe cuándo (lo decide la
 * configuración de Supabase), así que ningún texto inventa un plazo. La
 * invitación sí lo sabe (`{dias}`).
 */

/** Los juegos de copy de auth de UnTwice. GoTrue manda más tipos; los desconocidos caen en `generica`. */
export type AccionUntwice =
  | "confirmar"
  | "recuperar"
  | "entrar"
  | "invitar"
  | "cambiarCorreo"
  | "reautenticar"
  | "generica";

export const ACCIONES_UNTWICE: readonly AccionUntwice[] = [
  "confirmar",
  "recuperar",
  "entrar",
  "invitar",
  "cambiarCorreo",
  "reautenticar",
  "generica",
];

/** Qué juego lleva cada `email_action_type` de GoTrue. */
export function accionUntwice(accion: string): AccionUntwice {
  switch (accion) {
    case "signup":
      return "confirmar";
    case "recovery":
      return "recuperar";
    case "magiclink":
      return "entrar";
    case "invite":
      return "invitar";
    case "email_change":
      return "cambiarCorreo";
    case "reauthentication":
      return "reautenticar";
    default:
      return "generica";
  }
}

/** Las escenas de untwice.com que acompañan a cada correo (ver ARTE_PUBLICADO en carcasa-untwice.ts). */
export type Escena = "verificar" | "recuperar" | "invitacion" | "registro-listo";

export const ESCENA_DE: Record<AccionUntwice | "equipo", Escena> = {
  confirmar: "verificar",
  recuperar: "recuperar",
  entrar: "recuperar",
  invitar: "invitacion",
  cambiarCorreo: "registro-listo",
  reautenticar: "verificar",
  generica: "verificar",
  equipo: "invitacion",
};

export interface CopyAccionUntwice {
  /** Fijo: sin nada que venga de fuera. */
  asunto: string;
  /** La línea gris que los buzones enseñan junto al asunto. Fija, como el asunto. */
  preencabezado: string;
  titulo: string;
  /** Una o dos frases, para cuando hay enlace (botón). */
  cuerpo: string;
  boton: string;
  /** «Si no has sido tú…»: qué pasa si no haces nada. */
  ignorar: string;
  /**
   * Lo que cambia cuando solo llega un código, sin enlace. Hoy solo lo usa
   * `reautenticar`: su asunto habla del código y no puede salir en un correo
   * que no lo lleva (ni al revés).
   */
  soloCodigo?: Partial<Pick<CopyAccionUntwice, "asunto" | "ignorar">>;
}

export interface ComunesUntwice {
  /** El cuerpo cuando solo llega un código (sin enlace). */
  cuerpoCodigo: string;
  /** El preencabezado cuando solo llega un código (el de cada acción habla de pulsar). */
  preencabezadoCodigo: string;
  /** Encima del enlace en texto plano, para cuando el botón no funciona. */
  enlaceAlternativo: string;
  seguridadEnlace: string;
  seguridadCodigo: string;
  /** El lema de UnTwice (DECISIONES 08-12), como en el pie de untwice.com. Una vez, en el pie. */
  lema: string;
  /** El texto alternativo de cada escena. */
  arte: Record<Escena, string>;
}

export interface PlantillaInvitacionUntwice {
  /**
   * FIJO: sin sustituciones. El asunto es lo primero que lee un desconocido, con
   * nuestro remitente al lado, y llevaba el nombre de la organización — que lo
   * escribe el usuario. «URGENT: your invoice is overdue, pay at …» como nombre
   * salía tal cual de asunto. Quien invita no elige ni una palabra de él.
   */
  asunto: string;
  preencabezado: string;
  titulo: string;
  /** `{quien}` = quien invita, `{org}` = la organización, `{rol}` = el rol, una vez cada uno. Lleva <b>…</b>. */
  cuerpo: string;
  boton: string;
  /** `{dias}`, en plural: DIAS_DE_VIGENCIA (lib/org/invitaciones.ts) es 7 y un test lo vigila. */
  caduca: string;
  ignorar: string;
  roles: Record<"admin" | "member" | "billing", string>;
}

export const TEXTOS_AUTH_UNTWICE: Record<Idioma, Record<AccionUntwice, CopyAccionUntwice>> = {
  es: {
    confirmar: {
      asunto: "Confirma tu correo para entrar en UnTwice",
      preencabezado: "Un clic y tu cuenta de UnTwice queda activa.",
      titulo: "Confirma tu correo",
      cuerpo: "Ya casi está. Confirma que esta dirección es tuya y tu cuenta de UnTwice quedará activa.",
      boton: "Confirmar mi correo",
      ignorar: "Si no has creado una cuenta en UnTwice, ignora este correo: no se activará nada.",
    },
    recuperar: {
      asunto: "Restablece tu contraseña de UnTwice",
      preencabezado: "Pulsa el botón para elegir una contraseña nueva.",
      titulo: "Elige una contraseña nueva",
      cuerpo: "Hemos recibido una petición para restablecer la contraseña de tu cuenta de UnTwice. Pulsa el botón para elegir una nueva.",
      boton: "Elegir contraseña nueva",
      ignorar: "Si no lo has pedido tú, ignora este correo: tu contraseña seguirá siendo la misma.",
    },
    entrar: {
      asunto: "Tu enlace para entrar en UnTwice",
      preencabezado: "Entra en tu cuenta sin contraseña.",
      titulo: "Entra en UnTwice",
      cuerpo: "Pulsa el botón y entrarás en tu cuenta de UnTwice, sin contraseña.",
      boton: "Entrar en UnTwice",
      ignorar: "Si no has intentado entrar, ignora este correo: tu cuenta sigue igual.",
    },
    invitar: {
      asunto: "Te han invitado a UnTwice",
      preencabezado: "Acepta la invitación para crear tu cuenta.",
      titulo: "Tienes una invitación a UnTwice",
      cuerpo: "Te han invitado a crear una cuenta de UnTwice. Pulsa el botón para aceptar la invitación.",
      boton: "Aceptar la invitación",
      ignorar: "Si no esperabas esta invitación, ignora este correo.",
    },
    cambiarCorreo: {
      asunto: "Confirma el cambio de correo en UnTwice",
      preencabezado: "Confirma el cambio de dirección de tu cuenta.",
      titulo: "Confirma el cambio de correo",
      cuerpo: "Hemos recibido una petición para cambiar el correo de tu cuenta de UnTwice. Pulsa el botón para confirmar el cambio.",
      boton: "Confirmar el cambio",
      ignorar: "Si no lo has pedido tú, ignora este correo: tu dirección no cambiará.",
    },
    reautenticar: {
      asunto: "Confirma que eres tú en UnTwice",
      preencabezado: "Confirma que eres tú para continuar.",
      titulo: "Confirma que eres tú",
      cuerpo: "Pulsa el botón para confirmar que eres tú y seguir donde lo dejaste.",
      boton: "Confirmar que soy yo",
      ignorar: "Si no lo has pedido tú, ignora este correo y no compartas el enlace con nadie.",
      soloCodigo: {
        asunto: "Tu código de verificación de UnTwice",
        ignorar: "Si no lo has pedido tú, ignora este correo y no compartas el código con nadie.",
      },
    },
    generica: {
      asunto: "Acción pendiente en tu cuenta de UnTwice",
      preencabezado: "Pulsa el botón para continuar.",
      titulo: "Tienes una acción pendiente",
      cuerpo: "Hemos recibido una petición relacionada con tu cuenta de UnTwice. Pulsa el botón para continuar.",
      boton: "Continuar",
      ignorar: "Si no has pedido nada, ignora este correo: no pasará nada.",
    },
  },
  en: {
    confirmar: {
      asunto: "Confirm your email to start using UnTwice",
      preencabezado: "One click and your UnTwice account is active.",
      titulo: "Confirm your email",
      cuerpo: "Almost there. Confirm this address is yours and your UnTwice account will be active.",
      boton: "Confirm my email",
      ignorar: "If you didn't create an UnTwice account, ignore this email — nothing will be activated.",
    },
    recuperar: {
      asunto: "Reset your UnTwice password",
      preencabezado: "Use the button to choose a new password.",
      titulo: "Choose a new password",
      cuerpo: "We got a request to reset the password for your UnTwice account. Use the button to choose a new one.",
      boton: "Choose a new password",
      ignorar: "If you didn't ask for this, ignore this email — your password stays the same.",
    },
    entrar: {
      asunto: "Your sign-in link for UnTwice",
      preencabezado: "Sign in to your account, no password needed.",
      titulo: "Sign in to UnTwice",
      cuerpo: "Use the button to sign in to your UnTwice account — no password needed.",
      boton: "Sign in to UnTwice",
      ignorar: "If you didn't try to sign in, ignore this email — nothing changes on your account.",
    },
    invitar: {
      asunto: "You're invited to UnTwice",
      preencabezado: "Accept the invitation to create your account.",
      titulo: "You have an invitation to UnTwice",
      cuerpo: "You've been invited to create an UnTwice account. Use the button to accept the invitation.",
      boton: "Accept the invitation",
      ignorar: "If you weren't expecting this invitation, ignore this email.",
    },
    cambiarCorreo: {
      asunto: "Confirm your email change on UnTwice",
      preencabezado: "Confirm the change of address on your account.",
      titulo: "Confirm your email change",
      cuerpo: "We got a request to change the email address of your UnTwice account. Use the button to confirm the change.",
      boton: "Confirm the change",
      ignorar: "If you didn't ask for this, ignore this email — your address won't change.",
    },
    reautenticar: {
      asunto: "Confirm it's you on UnTwice",
      preencabezado: "Confirm it's you to continue.",
      titulo: "Confirm it's you",
      cuerpo: "Use the button to confirm it's you and pick up where you left off.",
      boton: "Confirm it's me",
      ignorar: "If you didn't ask for this, ignore this email and don't share the link with anyone.",
      soloCodigo: {
        asunto: "Your UnTwice verification code",
        ignorar: "If you didn't ask for this, ignore this email and don't share the code with anyone.",
      },
    },
    generica: {
      asunto: "Action pending on your UnTwice account",
      preencabezado: "Use the button to continue.",
      titulo: "You have a pending action",
      cuerpo: "We got a request related to your UnTwice account. Use the button to continue.",
      boton: "Continue",
      ignorar: "If you didn't ask for anything, ignore this email — nothing will happen.",
    },
  },
  ca: {
    confirmar: {
      asunto: "Confirma el teu correu per entrar a UnTwice",
      preencabezado: "Un clic i el teu compte d'UnTwice queda actiu.",
      titulo: "Confirma el teu correu",
      cuerpo: "Ja gairebé hi ets. Confirma que aquesta adreça és teva i el teu compte d'UnTwice quedarà actiu.",
      boton: "Confirmar el meu correu",
      ignorar: "Si no has creat cap compte a UnTwice, ignora aquest correu: no s'activarà res.",
    },
    recuperar: {
      asunto: "Restableix la teva contrasenya d'UnTwice",
      preencabezado: "Prem el botó per triar una contrasenya nova.",
      titulo: "Tria una contrasenya nova",
      cuerpo: "Hem rebut una petició per restablir la contrasenya del teu compte d'UnTwice. Prem el botó per triar-ne una de nova.",
      boton: "Triar contrasenya nova",
      ignorar: "Si no ho has demanat tu, ignora aquest correu: la teva contrasenya continuarà sent la mateixa.",
    },
    entrar: {
      asunto: "El teu enllaç per entrar a UnTwice",
      preencabezado: "Entra al teu compte sense contrasenya.",
      titulo: "Entra a UnTwice",
      cuerpo: "Prem el botó i entraràs al teu compte d'UnTwice, sense contrasenya.",
      boton: "Entrar a UnTwice",
      ignorar: "Si no has intentat entrar, ignora aquest correu: el teu compte continua igual.",
    },
    invitar: {
      asunto: "T'han convidat a UnTwice",
      preencabezado: "Accepta la invitació per crear el teu compte.",
      titulo: "Tens una invitació a UnTwice",
      cuerpo: "T'han convidat a crear un compte d'UnTwice. Prem el botó per acceptar la invitació.",
      boton: "Acceptar la invitació",
      ignorar: "Si no esperaves aquesta invitació, ignora aquest correu.",
    },
    cambiarCorreo: {
      asunto: "Confirma el canvi de correu a UnTwice",
      preencabezado: "Confirma el canvi d'adreça del teu compte.",
      titulo: "Confirma el canvi de correu",
      cuerpo: "Hem rebut una petició per canviar el correu del teu compte d'UnTwice. Prem el botó per confirmar el canvi.",
      boton: "Confirmar el canvi",
      ignorar: "Si no ho has demanat tu, ignora aquest correu: la teva adreça no canviarà.",
    },
    reautenticar: {
      asunto: "Confirma que ets tu a UnTwice",
      preencabezado: "Confirma que ets tu per continuar.",
      titulo: "Confirma que ets tu",
      cuerpo: "Prem el botó per confirmar que ets tu i continuar on ho havies deixat.",
      boton: "Confirmar que soc jo",
      ignorar: "Si no ho has demanat tu, ignora aquest correu i no comparteixis l'enllaç amb ningú.",
      soloCodigo: {
        asunto: "El teu codi de verificació d'UnTwice",
        ignorar: "Si no ho has demanat tu, ignora aquest correu i no comparteixis el codi amb ningú.",
      },
    },
    generica: {
      asunto: "Acció pendent al teu compte d'UnTwice",
      preencabezado: "Prem el botó per continuar.",
      titulo: "Tens una acció pendent",
      cuerpo: "Hem rebut una petició relacionada amb el teu compte d'UnTwice. Prem el botó per continuar.",
      boton: "Continuar",
      ignorar: "Si no has demanat res, ignora aquest correu: no passarà res.",
    },
  },
  de: {
    confirmar: {
      asunto: "Bestätige deine E-Mail-Adresse für UnTwice",
      preencabezado: "Ein Klick, und dein UnTwice-Konto ist aktiv.",
      titulo: "Bestätige deine E-Mail-Adresse",
      cuerpo: "Fast geschafft. Bestätige, dass diese Adresse dir gehört, und dein UnTwice-Konto wird aktiviert.",
      boton: "E-Mail bestätigen",
      ignorar: "Wenn du kein UnTwice-Konto erstellt hast, ignoriere diese E-Mail – es wird nichts aktiviert.",
    },
    recuperar: {
      asunto: "Setze dein UnTwice-Passwort zurück",
      preencabezado: "Klicke auf den Button, um ein neues Passwort zu wählen.",
      titulo: "Wähle ein neues Passwort",
      cuerpo: "Wir haben eine Anfrage erhalten, das Passwort deines UnTwice-Kontos zurückzusetzen. Klicke auf den Button, um ein neues zu wählen.",
      boton: "Neues Passwort wählen",
      ignorar: "Wenn du das nicht angefordert hast, ignoriere diese E-Mail – dein Passwort bleibt unverändert.",
    },
    entrar: {
      asunto: "Dein Anmeldelink für UnTwice",
      preencabezado: "Melde dich ohne Passwort bei deinem Konto an.",
      titulo: "Melde dich bei UnTwice an",
      cuerpo: "Klicke auf den Button, um dich ohne Passwort bei deinem UnTwice-Konto anzumelden.",
      boton: "Bei UnTwice anmelden",
      ignorar: "Wenn du nicht versucht hast, dich anzumelden, ignoriere diese E-Mail – an deinem Konto ändert sich nichts.",
    },
    invitar: {
      asunto: "Du wurdest zu UnTwice eingeladen",
      preencabezado: "Nimm die Einladung an, um dein Konto zu erstellen.",
      titulo: "Du hast eine Einladung zu UnTwice",
      cuerpo: "Du wurdest eingeladen, ein UnTwice-Konto zu erstellen. Klicke auf den Button, um die Einladung anzunehmen.",
      boton: "Einladung annehmen",
      ignorar: "Wenn du diese Einladung nicht erwartet hast, ignoriere diese E-Mail.",
    },
    cambiarCorreo: {
      asunto: "Bestätige die E-Mail-Änderung bei UnTwice",
      preencabezado: "Bestätige die Adressänderung für dein Konto.",
      titulo: "Bestätige die Adressänderung",
      cuerpo: "Wir haben eine Anfrage erhalten, die E-Mail-Adresse deines UnTwice-Kontos zu ändern. Klicke auf den Button, um die Änderung zu bestätigen.",
      boton: "Änderung bestätigen",
      ignorar: "Wenn du das nicht angefordert hast, ignoriere diese E-Mail – deine Adresse bleibt unverändert.",
    },
    reautenticar: {
      asunto: "Bestätige bei UnTwice, dass du es bist",
      preencabezado: "Bestätige, dass du es bist, um fortzufahren.",
      titulo: "Bestätige, dass du es bist",
      cuerpo: "Klicke auf den Button, um zu bestätigen, dass du es bist, und dort weiterzumachen, wo du aufgehört hast.",
      boton: "Identität bestätigen",
      ignorar: "Wenn du das nicht angefordert hast, ignoriere diese E-Mail und gib den Link an niemanden weiter.",
      soloCodigo: {
        asunto: "Dein UnTwice-Bestätigungscode",
        ignorar: "Wenn du das nicht angefordert hast, ignoriere diese E-Mail und gib den Code an niemanden weiter.",
      },
    },
    generica: {
      asunto: "Ausstehende Aktion in deinem UnTwice-Konto",
      preencabezado: "Klicke auf den Button, um fortzufahren.",
      titulo: "Eine Aktion steht noch aus",
      cuerpo: "Wir haben eine Anfrage zu deinem UnTwice-Konto erhalten. Klicke auf den Button, um fortzufahren.",
      boton: "Fortfahren",
      ignorar: "Wenn du nichts angefordert hast, ignoriere diese E-Mail – es passiert nichts.",
    },
  },
  fr: {
    confirmar: {
      asunto: "Confirmez votre e-mail pour accéder à UnTwice",
      preencabezado: "Un clic et votre compte UnTwice est activé.",
      titulo: "Confirmez votre adresse e-mail",
      cuerpo: "Vous y êtes presque. Confirmez que cette adresse est bien la vôtre et votre compte UnTwice sera activé.",
      boton: "Confirmer mon e-mail",
      ignorar: "Si vous n'avez pas créé de compte UnTwice, ignorez cet e-mail : rien ne sera activé.",
    },
    recuperar: {
      asunto: "Réinitialisez votre mot de passe UnTwice",
      preencabezado: "Cliquez sur le bouton pour choisir un nouveau mot de passe.",
      titulo: "Choisissez un nouveau mot de passe",
      cuerpo: "Nous avons reçu une demande de réinitialisation du mot de passe de votre compte UnTwice. Cliquez sur le bouton pour en choisir un nouveau.",
      boton: "Choisir un mot de passe",
      ignorar: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre mot de passe reste le même.",
    },
    entrar: {
      asunto: "Votre lien de connexion à UnTwice",
      preencabezado: "Connectez-vous à votre compte, sans mot de passe.",
      titulo: "Connectez-vous à UnTwice",
      cuerpo: "Cliquez sur le bouton pour vous connecter à votre compte UnTwice, sans mot de passe.",
      boton: "Se connecter à UnTwice",
      ignorar: "Si vous n'avez pas essayé de vous connecter, ignorez cet e-mail : rien ne change sur votre compte.",
    },
    invitar: {
      asunto: "Votre invitation à rejoindre UnTwice",
      preencabezado: "Acceptez l'invitation pour créer votre compte.",
      titulo: "Une invitation vous attend sur UnTwice",
      cuerpo: "On vous invite à créer un compte UnTwice. Cliquez sur le bouton pour accepter l'invitation.",
      boton: "Accepter l'invitation",
      ignorar: "Si vous n'attendiez pas cette invitation, ignorez cet e-mail.",
    },
    cambiarCorreo: {
      asunto: "Confirmez le changement d'e-mail sur UnTwice",
      preencabezado: "Confirmez le changement d'adresse de votre compte.",
      titulo: "Confirmez le changement d'adresse e-mail",
      cuerpo: "Nous avons reçu une demande de modification de l'adresse e-mail de votre compte UnTwice. Cliquez sur le bouton pour confirmer le changement.",
      boton: "Confirmer le changement",
      ignorar: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre adresse ne changera pas.",
    },
    reautenticar: {
      asunto: "Confirmez qu'il s'agit bien de vous sur UnTwice",
      preencabezado: "Confirmez qu'il s'agit bien de vous pour continuer.",
      titulo: "Confirmez qu'il s'agit bien de vous",
      cuerpo: "Cliquez sur le bouton pour confirmer qu'il s'agit bien de vous et reprendre là où vous en étiez.",
      boton: "Confirmer mon identité",
      ignorar: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail et ne communiquez ce lien à personne.",
      soloCodigo: {
        asunto: "Votre code de vérification UnTwice",
        ignorar: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail et ne communiquez ce code à personne.",
      },
    },
    generica: {
      asunto: "Action en attente sur votre compte UnTwice",
      preencabezado: "Cliquez sur le bouton pour continuer.",
      titulo: "Une action est en attente",
      cuerpo: "Nous avons reçu une demande concernant votre compte UnTwice. Cliquez sur le bouton pour continuer.",
      boton: "Continuer",
      ignorar: "Si vous n'avez rien demandé, ignorez cet e-mail : il ne se passera rien.",
    },
  },
  id: {
    confirmar: {
      asunto: "Konfirmasi email Anda untuk mulai memakai UnTwice",
      preencabezado: "Satu klik dan akun UnTwice Anda aktif.",
      titulo: "Konfirmasi email Anda",
      cuerpo: "Hampir selesai. Konfirmasi bahwa alamat ini milik Anda, dan akun UnTwice Anda akan aktif.",
      boton: "Konfirmasi email saya",
      ignorar: "Jika Anda tidak membuat akun UnTwice, abaikan email ini: tidak ada yang akan diaktifkan.",
    },
    recuperar: {
      asunto: "Atur ulang kata sandi UnTwice Anda",
      preencabezado: "Klik tombol untuk memilih kata sandi baru.",
      titulo: "Pilih kata sandi baru",
      cuerpo: "Kami menerima permintaan untuk mengatur ulang kata sandi akun UnTwice Anda. Klik tombol untuk memilih yang baru.",
      boton: "Pilih kata sandi baru",
      ignorar: "Jika Anda tidak memintanya, abaikan email ini: kata sandi Anda tetap sama.",
    },
    entrar: {
      asunto: "Tautan masuk UnTwice Anda",
      preencabezado: "Masuk ke akun Anda tanpa kata sandi.",
      titulo: "Masuk ke UnTwice",
      cuerpo: "Klik tombol untuk masuk ke akun UnTwice Anda, tanpa kata sandi.",
      boton: "Masuk ke UnTwice",
      ignorar: "Jika Anda tidak mencoba masuk, abaikan email ini: tidak ada yang berubah pada akun Anda.",
    },
    invitar: {
      asunto: "Anda diundang ke UnTwice",
      preencabezado: "Terima undangan untuk membuat akun Anda.",
      titulo: "Ada undangan ke UnTwice untuk Anda",
      cuerpo: "Anda diundang untuk membuat akun UnTwice. Klik tombol untuk menerima undangan.",
      boton: "Terima undangan",
      ignorar: "Jika Anda tidak mengharapkan undangan ini, abaikan email ini.",
    },
    cambiarCorreo: {
      asunto: "Konfirmasi perubahan email di UnTwice",
      preencabezado: "Konfirmasi perubahan alamat pada akun Anda.",
      titulo: "Konfirmasi perubahan email",
      cuerpo: "Kami menerima permintaan untuk mengubah alamat email akun UnTwice Anda. Klik tombol untuk mengonfirmasi perubahan.",
      boton: "Konfirmasi perubahan",
      ignorar: "Jika Anda tidak memintanya, abaikan email ini: alamat Anda tidak akan berubah.",
    },
    reautenticar: {
      asunto: "Konfirmasi bahwa ini Anda di UnTwice",
      preencabezado: "Konfirmasi bahwa ini memang Anda untuk melanjutkan.",
      titulo: "Konfirmasi bahwa ini Anda",
      cuerpo: "Klik tombol untuk mengonfirmasi bahwa ini memang Anda dan lanjutkan dari tempat terakhir Anda.",
      boton: "Ya, ini saya",
      ignorar: "Jika Anda tidak memintanya, abaikan email ini dan jangan bagikan tautan ini kepada siapa pun.",
      soloCodigo: {
        asunto: "Kode verifikasi UnTwice Anda",
        ignorar: "Jika Anda tidak memintanya, abaikan email ini dan jangan bagikan kode kepada siapa pun.",
      },
    },
    generica: {
      asunto: "Tindakan tertunda di akun UnTwice Anda",
      preencabezado: "Klik tombol untuk melanjutkan.",
      titulo: "Ada tindakan yang tertunda",
      cuerpo: "Kami menerima permintaan terkait akun UnTwice Anda. Klik tombol untuk melanjutkan.",
      boton: "Lanjutkan",
      ignorar: "Jika Anda tidak meminta apa pun, abaikan email ini: tidak akan terjadi apa-apa.",
    },
  },
  it: {
    confirmar: {
      asunto: "Conferma la tua email per entrare in UnTwice",
      preencabezado: "Un clic e il tuo account UnTwice è attivo.",
      titulo: "Conferma la tua email",
      cuerpo: "Ci sei quasi. Conferma che questo indirizzo è tuo e il tuo account UnTwice sarà attivo.",
      boton: "Conferma la mia email",
      ignorar: "Se non hai creato un account UnTwice, ignora questa email: non verrà attivato nulla.",
    },
    recuperar: {
      asunto: "Reimposta la tua password di UnTwice",
      preencabezado: "Premi il pulsante per scegliere una nuova password.",
      titulo: "Scegli una nuova password",
      cuerpo: "Abbiamo ricevuto una richiesta di reimpostazione della password del tuo account UnTwice. Premi il pulsante per sceglierne una nuova.",
      boton: "Scegli una password",
      ignorar: "Se non l'hai richiesto tu, ignora questa email: la tua password resta la stessa.",
    },
    entrar: {
      asunto: "Il tuo link per accedere a UnTwice",
      preencabezado: "Accedi al tuo account senza password.",
      titulo: "Accedi a UnTwice",
      cuerpo: "Premi il pulsante per accedere al tuo account UnTwice, senza password.",
      boton: "Accedi a UnTwice",
      ignorar: "Se non hai provato ad accedere, ignora questa email: il tuo account resta com'è.",
    },
    invitar: {
      asunto: "Hai ricevuto un invito per UnTwice",
      preencabezado: "Accetta l'invito per creare il tuo account.",
      titulo: "Hai un invito per UnTwice",
      cuerpo: "Ti hanno invitato a creare un account UnTwice. Premi il pulsante per accettare l'invito.",
      boton: "Accetta l'invito",
      ignorar: "Se non aspettavi questo invito, ignora questa email.",
    },
    cambiarCorreo: {
      asunto: "Conferma il cambio di email su UnTwice",
      preencabezado: "Conferma il cambio di indirizzo del tuo account.",
      titulo: "Conferma il cambio di email",
      cuerpo: "Abbiamo ricevuto una richiesta per cambiare l'email del tuo account UnTwice. Premi il pulsante per confermare il cambio.",
      boton: "Conferma il cambio",
      ignorar: "Se non l'hai richiesto tu, ignora questa email: il tuo indirizzo non cambierà.",
    },
    reautenticar: {
      asunto: "Conferma che sei tu su UnTwice",
      preencabezado: "Conferma che sei tu per continuare.",
      titulo: "Conferma che sei tu",
      cuerpo: "Premi il pulsante per confermare che sei tu e riprendere da dove avevi lasciato.",
      boton: "Conferma che sono io",
      ignorar: "Se non l'hai richiesto tu, ignora questa email e non condividere il link con nessuno.",
      soloCodigo: {
        asunto: "Il tuo codice di verifica UnTwice",
        ignorar: "Se non l'hai richiesto tu, ignora questa email e non condividere il codice con nessuno.",
      },
    },
    generica: {
      asunto: "Azione in sospeso sul tuo account UnTwice",
      preencabezado: "Premi il pulsante per continuare.",
      titulo: "Hai un'azione in sospeso",
      cuerpo: "Abbiamo ricevuto una richiesta relativa al tuo account UnTwice. Premi il pulsante per continuare.",
      boton: "Continua",
      ignorar: "Se non hai richiesto nulla, ignora questa email: non succederà niente.",
    },
  },
  nl: {
    confirmar: {
      asunto: "Bevestig je e-mailadres om UnTwice te gebruiken",
      preencabezado: "Eén klik en je UnTwice-account is actief.",
      titulo: "Bevestig je e-mailadres",
      cuerpo: "Bijna klaar. Bevestig dat dit adres van jou is en je UnTwice-account wordt actief.",
      boton: "E-mailadres bevestigen",
      ignorar: "Heb je geen account bij UnTwice aangemaakt? Negeer dan deze e-mail: er wordt niets geactiveerd.",
    },
    recuperar: {
      asunto: "Stel je UnTwice-wachtwoord opnieuw in",
      preencabezado: "Klik op de knop om een nieuw wachtwoord te kiezen.",
      titulo: "Kies een nieuw wachtwoord",
      cuerpo: "We hebben een verzoek ontvangen om het wachtwoord van je UnTwice-account opnieuw in te stellen. Klik op de knop om een nieuw wachtwoord te kiezen.",
      boton: "Nieuw wachtwoord kiezen",
      ignorar: "Heb je dit niet aangevraagd? Negeer dan deze e-mail: je wachtwoord blijft hetzelfde.",
    },
    entrar: {
      asunto: "Je inloglink voor UnTwice",
      preencabezado: "Log in op je account, zonder wachtwoord.",
      titulo: "Log in bij UnTwice",
      cuerpo: "Klik op de knop om in te loggen op je UnTwice-account, zonder wachtwoord.",
      boton: "Inloggen bij UnTwice",
      ignorar: "Heb je niet geprobeerd in te loggen? Negeer dan deze e-mail: er verandert niets aan je account.",
    },
    invitar: {
      asunto: "Je bent uitgenodigd voor UnTwice",
      preencabezado: "Accepteer de uitnodiging om je account aan te maken.",
      titulo: "Je hebt een uitnodiging voor UnTwice",
      cuerpo: "Je bent uitgenodigd om een UnTwice-account aan te maken. Klik op de knop om de uitnodiging te accepteren.",
      boton: "Uitnodiging accepteren",
      ignorar: "Verwachtte je deze uitnodiging niet? Negeer dan deze e-mail.",
    },
    cambiarCorreo: {
      asunto: "Bevestig je e-mailwijziging bij UnTwice",
      preencabezado: "Bevestig de adreswijziging van je account.",
      titulo: "Bevestig de wijziging van je e-mailadres",
      cuerpo: "We hebben een verzoek ontvangen om het e-mailadres van je UnTwice-account te wijzigen. Klik op de knop om de wijziging te bevestigen.",
      boton: "Wijziging bevestigen",
      ignorar: "Heb je dit niet aangevraagd? Negeer dan deze e-mail: je adres verandert niet.",
    },
    reautenticar: {
      asunto: "Bevestig bij UnTwice dat jij het bent",
      preencabezado: "Bevestig dat jij het bent om door te gaan.",
      titulo: "Bevestig dat jij het bent",
      cuerpo: "Klik op de knop om te bevestigen dat jij het bent en verder te gaan waar je gebleven was.",
      boton: "Ja, ik ben het",
      ignorar: "Heb je dit niet aangevraagd? Negeer dan deze e-mail en deel de link met niemand.",
      soloCodigo: {
        asunto: "Je UnTwice-verificatiecode",
        ignorar: "Heb je dit niet aangevraagd? Negeer dan deze e-mail en deel de code met niemand.",
      },
    },
    generica: {
      asunto: "Openstaande actie voor je UnTwice-account",
      preencabezado: "Klik op de knop om door te gaan.",
      titulo: "Er staat een actie voor je open",
      cuerpo: "We hebben een verzoek ontvangen over je UnTwice-account. Klik op de knop om door te gaan.",
      boton: "Doorgaan",
      ignorar: "Heb je niets aangevraagd? Negeer dan deze e-mail: er gebeurt niets.",
    },
  },
  pl: {
    confirmar: {
      asunto: "Potwierdź e-mail, aby wejść do UnTwice",
      preencabezado: "Jedno kliknięcie i Twoje konto UnTwice będzie aktywne.",
      titulo: "Potwierdź adres e-mail",
      cuerpo: "Już prawie gotowe. Potwierdź, że ten adres należy do Ciebie, a Twoje konto UnTwice zostanie aktywowane.",
      boton: "Potwierdź mój e-mail",
      ignorar: "Jeśli konto w UnTwice nie zostało założone przez Ciebie, zignoruj tę wiadomość: nic nie zostanie aktywowane.",
    },
    recuperar: {
      asunto: "Zresetuj hasło do UnTwice",
      preencabezado: "Kliknij przycisk, aby wybrać nowe hasło.",
      titulo: "Wybierz nowe hasło",
      cuerpo: "Otrzymaliśmy prośbę o zresetowanie hasła do Twojego konta UnTwice. Kliknij przycisk, aby wybrać nowe.",
      boton: "Wybierz nowe hasło",
      ignorar: "Jeśli to nie była Twoja prośba, zignoruj tę wiadomość: hasło się nie zmieni.",
    },
    entrar: {
      asunto: "Twój link do logowania w UnTwice",
      preencabezado: "Zaloguj się na swoje konto bez hasła.",
      titulo: "Zaloguj się do UnTwice",
      cuerpo: "Kliknij przycisk, aby zalogować się na swoje konto UnTwice bez hasła.",
      boton: "Zaloguj się do UnTwice",
      ignorar: "Jeśli to nie Ty próbujesz się zalogować, zignoruj tę wiadomość: na Twoim koncie nic się nie zmieni.",
    },
    invitar: {
      asunto: "Zaproszenie do UnTwice",
      preencabezado: "Przyjmij zaproszenie, aby założyć konto.",
      titulo: "Masz zaproszenie do UnTwice",
      cuerpo: "Zaproszono Cię do założenia konta UnTwice. Kliknij przycisk, aby przyjąć zaproszenie.",
      boton: "Przyjmij zaproszenie",
      ignorar: "Jeśli nie spodziewasz się tego zaproszenia, zignoruj tę wiadomość.",
    },
    cambiarCorreo: {
      asunto: "Potwierdź zmianę adresu e-mail w UnTwice",
      preencabezado: "Potwierdź zmianę adresu na swoim koncie.",
      titulo: "Potwierdź zmianę adresu e-mail",
      cuerpo: "Otrzymaliśmy prośbę o zmianę adresu e-mail Twojego konta UnTwice. Kliknij przycisk, aby potwierdzić zmianę.",
      boton: "Potwierdź zmianę",
      ignorar: "Jeśli to nie była Twoja prośba, zignoruj tę wiadomość: Twój adres się nie zmieni.",
    },
    reautenticar: {
      asunto: "Potwierdź w UnTwice, że to Ty",
      preencabezado: "Potwierdź, że to Ty, aby kontynuować.",
      titulo: "Potwierdź, że to Ty",
      cuerpo: "Kliknij przycisk, aby potwierdzić, że to Ty, i dokończyć to, co robisz.",
      boton: "Potwierdzam, że to ja",
      ignorar: "Jeśli to nie była Twoja prośba, zignoruj tę wiadomość i nie udostępniaj nikomu linku.",
      soloCodigo: {
        asunto: "Twój kod weryfikacyjny UnTwice",
        ignorar: "Jeśli to nie była Twoja prośba, zignoruj tę wiadomość i nie udostępniaj nikomu kodu.",
      },
    },
    generica: {
      asunto: "Oczekująca akcja na Twoim koncie UnTwice",
      preencabezado: "Kliknij przycisk, aby kontynuować.",
      titulo: "Masz oczekującą akcję",
      cuerpo: "Otrzymaliśmy prośbę dotyczącą Twojego konta UnTwice. Kliknij przycisk, aby kontynuować.",
      boton: "Kontynuuj",
      ignorar: "Jeśli to nie była Twoja prośba, zignoruj tę wiadomość: nic się nie stanie.",
    },
  },
  pt: {
    confirmar: {
      asunto: "Confirma o teu e-mail para entrares no UnTwice",
      preencabezado: "Um clique e a tua conta UnTwice fica ativa.",
      titulo: "Confirma o teu e-mail",
      cuerpo: "Está quase. Confirma que este endereço é teu e a tua conta UnTwice fica ativa.",
      boton: "Confirmar o meu e-mail",
      ignorar: "Se não criaste uma conta no UnTwice, ignora este e-mail: nada será ativado.",
    },
    recuperar: {
      asunto: "Redefine a tua palavra-passe do UnTwice",
      preencabezado: "Clica no botão para escolheres uma nova palavra-passe.",
      titulo: "Escolhe uma nova palavra-passe",
      cuerpo: "Recebemos um pedido para redefinir a palavra-passe da tua conta UnTwice. Clica no botão para escolheres uma nova.",
      boton: "Escolher palavra-passe",
      ignorar: "Se não foste tu que pediste, ignora este e-mail: a tua palavra-passe continua igual.",
    },
    entrar: {
      asunto: "O teu link para entrares no UnTwice",
      preencabezado: "Entra na tua conta sem palavra-passe.",
      titulo: "Entra no UnTwice",
      cuerpo: "Clica no botão e entras na tua conta UnTwice, sem palavra-passe.",
      boton: "Entrar no UnTwice",
      ignorar: "Se não tentaste entrar, ignora este e-mail: a tua conta continua igual.",
    },
    invitar: {
      asunto: "Recebeste um convite para o UnTwice",
      preencabezado: "Aceita o convite para criares a tua conta.",
      titulo: "Tens um convite para o UnTwice",
      cuerpo: "Convidaram-te para criar uma conta UnTwice. Clica no botão para aceitares o convite.",
      boton: "Aceitar o convite",
      ignorar: "Se não estavas à espera deste convite, ignora este e-mail.",
    },
    cambiarCorreo: {
      asunto: "Confirma a alteração de e-mail no UnTwice",
      preencabezado: "Confirma a alteração de endereço da tua conta.",
      titulo: "Confirma a alteração de e-mail",
      cuerpo: "Recebemos um pedido para alterar o e-mail da tua conta UnTwice. Clica no botão para confirmares a alteração.",
      boton: "Confirmar a alteração",
      ignorar: "Se não foste tu que pediste, ignora este e-mail: o teu endereço não vai mudar.",
    },
    reautenticar: {
      asunto: "Confirma que és tu no UnTwice",
      preencabezado: "Confirma que és tu para continuares.",
      titulo: "Confirma que és tu",
      cuerpo: "Clica no botão para confirmares que és tu e continuares onde ficaste.",
      boton: "Confirmar que sou eu",
      ignorar: "Se não foste tu que pediste, ignora este e-mail e não partilhes o link com ninguém.",
      soloCodigo: {
        asunto: "O teu código de verificação do UnTwice",
        ignorar: "Se não foste tu que pediste, ignora este e-mail e não partilhes o código com ninguém.",
      },
    },
    generica: {
      asunto: "Ação pendente na tua conta UnTwice",
      preencabezado: "Clica no botão para continuares.",
      titulo: "Tens uma ação pendente",
      cuerpo: "Recebemos um pedido relacionado com a tua conta UnTwice. Clica no botão para continuares.",
      boton: "Continuar",
      ignorar: "Se não pediste nada, ignora este e-mail: não vai acontecer nada.",
    },
  },
  tr: {
    confirmar: {
      asunto: "UnTwice'a girmek için e-postanı doğrula",
      preencabezado: "Tek tıkla UnTwice hesabın etkinleşir.",
      titulo: "E-postanı doğrula",
      cuerpo: "Neredeyse bitti. Bu adresin sana ait olduğunu doğrula, UnTwice hesabın etkinleşsin.",
      boton: "E-postamı doğrula",
      ignorar: "UnTwice'ta hesap oluşturmadıysan bu e-postayı yok say: hiçbir şey etkinleştirilmez.",
    },
    recuperar: {
      asunto: "UnTwice şifreni sıfırla",
      preencabezado: "Yeni bir şifre seçmek için düğmeye tıkla.",
      titulo: "Yeni bir şifre seç",
      cuerpo: "UnTwice hesabının şifresini sıfırlamak için bir istek aldık. Yeni bir şifre seçmek için düğmeye tıkla.",
      boton: "Yeni şifre seç",
      ignorar: "Bu isteği sen yapmadıysan bu e-postayı yok say: şifren aynı kalır.",
    },
    entrar: {
      asunto: "UnTwice giriş bağlantın",
      preencabezado: "Hesabına şifresiz giriş yap.",
      titulo: "UnTwice'a giriş yap",
      cuerpo: "Düğmeye tıkla ve UnTwice hesabına şifresiz giriş yap.",
      boton: "UnTwice'a giriş yap",
      ignorar: "Giriş yapmayı denemediysen bu e-postayı yok say: hesabında hiçbir şey değişmez.",
    },
    invitar: {
      asunto: "UnTwice'a davet edildin",
      preencabezado: "Hesabını oluşturmak için daveti kabul et.",
      titulo: "UnTwice'a bir davetin var",
      cuerpo: "Bir UnTwice hesabı oluşturmaya davet edildin. Daveti kabul etmek için düğmeye tıkla.",
      boton: "Daveti kabul et",
      ignorar: "Bu daveti beklemiyorsan bu e-postayı yok say.",
    },
    cambiarCorreo: {
      asunto: "UnTwice'ta e-posta değişikliğini onayla",
      preencabezado: "Hesabının adres değişikliğini onayla.",
      titulo: "E-posta değişikliğini onayla",
      cuerpo: "UnTwice hesabının e-posta adresini değiştirmek için bir istek aldık. Değişikliği onaylamak için düğmeye tıkla.",
      boton: "Değişikliği onayla",
      ignorar: "Bu isteği sen yapmadıysan bu e-postayı yok say: adresin değişmez.",
    },
    reautenticar: {
      asunto: "UnTwice'ta sen olduğunu doğrula",
      preencabezado: "Devam etmek için sen olduğunu doğrula.",
      titulo: "Sen olduğunu doğrula",
      cuerpo: "Sen olduğunu doğrulamak ve kaldığın yerden devam etmek için düğmeye tıkla.",
      boton: "Ben olduğumu doğrula",
      ignorar: "Bu isteği sen yapmadıysan bu e-postayı yok say ve bağlantıyı kimseyle paylaşma.",
      soloCodigo: {
        asunto: "UnTwice doğrulama kodun",
        ignorar: "Bu isteği sen yapmadıysan bu e-postayı yok say ve kodu kimseyle paylaşma.",
      },
    },
    generica: {
      asunto: "UnTwice hesabında bekleyen bir işlem var",
      preencabezado: "Devam etmek için düğmeye tıkla.",
      titulo: "Bekleyen bir işlemin var",
      cuerpo: "UnTwice hesabınla ilgili bir istek aldık. Devam etmek için düğmeye tıkla.",
      boton: "Devam et",
      ignorar: "Hiçbir şey istemediysen bu e-postayı yok say: hiçbir şey olmaz.",
    },
  },
  vi: {
    confirmar: {
      asunto: "Xác nhận email để bắt đầu dùng UnTwice",
      preencabezado: "Chỉ một cú nhấp là tài khoản UnTwice của bạn được kích hoạt.",
      titulo: "Xác nhận email của bạn",
      cuerpo: "Sắp xong rồi. Hãy xác nhận địa chỉ này là của bạn để kích hoạt tài khoản UnTwice.",
      boton: "Xác nhận email của tôi",
      ignorar: "Nếu bạn không tạo tài khoản UnTwice, hãy bỏ qua email này: sẽ không có gì được kích hoạt.",
    },
    recuperar: {
      asunto: "Đặt lại mật khẩu UnTwice của bạn",
      preencabezado: "Nhấn nút để chọn mật khẩu mới.",
      titulo: "Chọn mật khẩu mới",
      cuerpo: "Chúng tôi đã nhận được yêu cầu đặt lại mật khẩu cho tài khoản UnTwice của bạn. Nhấn nút để chọn mật khẩu mới.",
      boton: "Chọn mật khẩu mới",
      ignorar: "Nếu bạn không yêu cầu việc này, hãy bỏ qua email này: mật khẩu của bạn vẫn giữ nguyên.",
    },
    entrar: {
      asunto: "Liên kết đăng nhập UnTwice của bạn",
      preencabezado: "Đăng nhập vào tài khoản mà không cần mật khẩu.",
      titulo: "Đăng nhập vào UnTwice",
      cuerpo: "Nhấn nút để đăng nhập vào tài khoản UnTwice của bạn, không cần mật khẩu.",
      boton: "Đăng nhập vào UnTwice",
      ignorar: "Nếu bạn không thử đăng nhập, hãy bỏ qua email này: tài khoản của bạn không có gì thay đổi.",
    },
    invitar: {
      asunto: "Bạn được mời tham gia UnTwice",
      preencabezado: "Chấp nhận lời mời để tạo tài khoản.",
      titulo: "Bạn có lời mời tham gia UnTwice",
      cuerpo: "Bạn được mời tạo một tài khoản UnTwice. Nhấn nút để chấp nhận lời mời.",
      boton: "Chấp nhận lời mời",
      ignorar: "Nếu bạn không chờ đợi lời mời này, hãy bỏ qua email này.",
    },
    cambiarCorreo: {
      asunto: "Xác nhận thay đổi email trên UnTwice",
      preencabezado: "Xác nhận việc đổi địa chỉ email của tài khoản.",
      titulo: "Xác nhận thay đổi email",
      cuerpo: "Chúng tôi đã nhận được yêu cầu đổi địa chỉ email của tài khoản UnTwice của bạn. Nhấn nút để xác nhận thay đổi.",
      boton: "Xác nhận thay đổi",
      ignorar: "Nếu bạn không yêu cầu việc này, hãy bỏ qua email này: địa chỉ của bạn sẽ không thay đổi.",
    },
    reautenticar: {
      asunto: "Xác nhận đó là bạn trên UnTwice",
      preencabezado: "Xác nhận đó là bạn để tiếp tục.",
      titulo: "Xác nhận đó là bạn",
      cuerpo: "Nhấn nút để xác nhận đó là bạn và tiếp tục từ chỗ bạn đã dừng.",
      boton: "Xác nhận là tôi",
      ignorar: "Nếu bạn không yêu cầu việc này, hãy bỏ qua email này và đừng chia sẻ liên kết với bất kỳ ai.",
      soloCodigo: {
        asunto: "Mã xác minh UnTwice của bạn",
        ignorar: "Nếu bạn không yêu cầu việc này, hãy bỏ qua email này và đừng chia sẻ mã với bất kỳ ai.",
      },
    },
    generica: {
      asunto: "Có thao tác đang chờ trên tài khoản UnTwice của bạn",
      preencabezado: "Nhấn nút để tiếp tục.",
      titulo: "Bạn có một thao tác đang chờ",
      cuerpo: "Chúng tôi đã nhận được một yêu cầu liên quan đến tài khoản UnTwice của bạn. Nhấn nút để tiếp tục.",
      boton: "Tiếp tục",
      ignorar: "Nếu bạn không yêu cầu gì, hãy bỏ qua email này: sẽ không có gì xảy ra.",
    },
  },
};

export const COMUNES_UNTWICE: Record<Idioma, ComunesUntwice> = {
  es: {
    cuerpoCodigo: "Escribe este código en UnTwice para continuar:",
    preencabezadoCodigo: "Escribe este código en UnTwice para continuar.",
    enlaceAlternativo: "¿No funciona el botón? Copia y pega este enlace en tu navegador:",
    seguridadEnlace: "Por seguridad, el enlace caduca y solo funciona una vez.",
    seguridadCodigo: "Por seguridad, el código caduca y solo funciona una vez.",
    lema: "Reutiliza las respuestas que ya pagaste, con recibo de cada llamada.",
    arte: {
      verificar: "El guardián de UnTwice revisa dos sobres con su lupa.",
      recuperar: "El guardián de UnTwice abre una puerta del castillo con su llave.",
      invitacion: "Un gato de UnTwice trae una carta sellada.",
      "registro-listo": "Una conejita de UnTwice echa una carta al buzón.",
    },
  },
  en: {
    cuerpoCodigo: "Enter this code in UnTwice to continue:",
    preencabezadoCodigo: "Enter this code in UnTwice to continue.",
    enlaceAlternativo: "Button not working? Copy and paste this link into your browser:",
    seguridadEnlace: "For your security, the link expires and works only once.",
    seguridadCodigo: "For your security, the code expires and works only once.",
    lema: "Reuse the answers you already paid for, with a receipt for each call.",
    arte: {
      verificar: "The UnTwice guardian checks two envelopes with a magnifying glass.",
      recuperar: "The UnTwice guardian opens a castle door with a key.",
      invitacion: "An UnTwice cat brings a sealed letter.",
      "registro-listo": "An UnTwice rabbit posts a letter in the mailbox.",
    },
  },
  ca: {
    cuerpoCodigo: "Escriu aquest codi a UnTwice per continuar:",
    preencabezadoCodigo: "Escriu aquest codi a UnTwice per continuar.",
    enlaceAlternativo: "El botó no funciona? Copia i enganxa aquest enllaç al navegador:",
    seguridadEnlace: "Per seguretat, l'enllaç caduca i només funciona una vegada.",
    seguridadCodigo: "Per seguretat, el codi caduca i només funciona una vegada.",
    lema: "Reutilitza les respostes que ja has pagat, amb un rebut de cada crida.",
    arte: {
      verificar: "El guardià d'UnTwice revisa dos sobres amb la seva lupa.",
      recuperar: "El guardià d'UnTwice obre una porta del castell amb la seva clau.",
      invitacion: "Un gat d'UnTwice porta una carta segellada.",
      "registro-listo": "Una conilleta d'UnTwice tira una carta a la bústia.",
    },
  },
  de: {
    cuerpoCodigo: "Gib diesen Code in UnTwice ein, um fortzufahren:",
    preencabezadoCodigo: "Gib diesen Code in UnTwice ein, um fortzufahren.",
    enlaceAlternativo: "Der Button funktioniert nicht? Kopiere diesen Link und füge ihn in deinen Browser ein:",
    seguridadEnlace: "Zu deiner Sicherheit läuft der Link ab und funktioniert nur einmal.",
    seguridadCodigo: "Zu deiner Sicherheit läuft der Code ab und funktioniert nur einmal.",
    lema: "Nutze die Antworten wieder, die du schon bezahlt hast – mit einem Beleg für jeden Aufruf.",
    arte: {
      verificar: "Der Wächter von UnTwice prüft zwei Umschläge mit seiner Lupe.",
      recuperar: "Der Wächter von UnTwice öffnet mit seinem Schlüssel eine Tür der Burg.",
      invitacion: "Eine Katze von UnTwice bringt einen versiegelten Brief.",
      "registro-listo": "Eine Häsin von UnTwice wirft einen Brief in den Briefkasten.",
    },
  },
  fr: {
    cuerpoCodigo: "Saisissez ce code dans UnTwice pour continuer :",
    preencabezadoCodigo: "Saisissez ce code dans UnTwice pour continuer.",
    enlaceAlternativo: "Le bouton ne fonctionne pas ? Copiez et collez ce lien dans votre navigateur :",
    seguridadEnlace: "Pour votre sécurité, le lien expire et ne fonctionne qu'une seule fois.",
    seguridadCodigo: "Pour votre sécurité, le code expire et ne fonctionne qu'une seule fois.",
    lema: "Réutilisez les réponses que vous avez déjà payées, avec un reçu pour chaque appel.",
    arte: {
      verificar: "Le gardien d'UnTwice examine deux enveloppes à la loupe.",
      recuperar: "Le gardien d'UnTwice ouvre une porte du château avec sa clé.",
      invitacion: "Un chat d'UnTwice apporte une lettre scellée.",
      "registro-listo": "Une petite lapine d'UnTwice glisse une lettre dans la boîte aux lettres.",
    },
  },
  id: {
    cuerpoCodigo: "Masukkan kode ini di UnTwice untuk melanjutkan:",
    preencabezadoCodigo: "Masukkan kode ini di UnTwice untuk melanjutkan.",
    enlaceAlternativo: "Tombol tidak berfungsi? Salin dan tempel tautan ini di browser Anda:",
    seguridadEnlace: "Demi keamanan, tautan ini kedaluwarsa dan hanya bisa dipakai sekali.",
    seguridadCodigo: "Demi keamanan, kode ini kedaluwarsa dan hanya bisa dipakai sekali.",
    lema: "Gunakan kembali jawaban yang sudah Anda bayar, dengan struk untuk setiap panggilan.",
    arte: {
      verificar: "Penjaga UnTwice memeriksa dua amplop dengan kaca pembesarnya.",
      recuperar: "Penjaga UnTwice membuka sebuah pintu kastel dengan kuncinya.",
      invitacion: "Seekor kucing UnTwice membawa surat bersegel.",
      "registro-listo": "Seekor kelinci UnTwice memasukkan surat ke kotak pos.",
    },
  },
  it: {
    cuerpoCodigo: "Inserisci questo codice in UnTwice per continuare:",
    preencabezadoCodigo: "Inserisci questo codice in UnTwice per continuare.",
    enlaceAlternativo: "Il pulsante non funziona? Copia e incolla questo link nel browser:",
    seguridadEnlace: "Per sicurezza, il link scade e funziona una sola volta.",
    seguridadCodigo: "Per sicurezza, il codice scade e funziona una sola volta.",
    lema: "Riutilizza le risposte che hai già pagato, con una ricevuta per ogni chiamata.",
    arte: {
      verificar: "Il guardiano di UnTwice esamina due buste con la sua lente d'ingrandimento.",
      recuperar: "Il guardiano di UnTwice apre una porta del castello con la sua chiave.",
      invitacion: "Un gatto di UnTwice porta una lettera sigillata.",
      "registro-listo": "Una coniglietta di UnTwice imbuca una lettera nella cassetta delle lettere.",
    },
  },
  nl: {
    cuerpoCodigo: "Voer deze code in UnTwice in om door te gaan:",
    preencabezadoCodigo: "Voer deze code in UnTwice in om door te gaan.",
    enlaceAlternativo: "Werkt de knop niet? Kopieer deze link en plak hem in je browser:",
    seguridadEnlace: "Voor je veiligheid verloopt de link en werkt hij maar één keer.",
    seguridadCodigo: "Voor je veiligheid verloopt de code en werkt hij maar één keer.",
    lema: "Hergebruik de antwoorden die je al hebt betaald, met een bon voor elke aanroep.",
    arte: {
      verificar: "De bewaker van UnTwice bekijkt twee enveloppen met zijn vergrootglas.",
      recuperar: "De bewaker van UnTwice opent met zijn sleutel een deur van het kasteel.",
      invitacion: "Een kat van UnTwice brengt een verzegelde brief.",
      "registro-listo": "Een konijntje van UnTwice doet een brief in de brievenbus.",
    },
  },
  pl: {
    cuerpoCodigo: "Wpisz ten kod w UnTwice, aby kontynuować:",
    preencabezadoCodigo: "Wpisz ten kod w UnTwice, aby kontynuować.",
    enlaceAlternativo: "Przycisk nie działa? Skopiuj ten link i wklej go w przeglądarce:",
    seguridadEnlace: "Dla bezpieczeństwa link wygasa i działa tylko raz.",
    seguridadCodigo: "Dla bezpieczeństwa kod wygasa i działa tylko raz.",
    lema: "Wykorzystuj ponownie odpowiedzi, które masz już opłacone, z paragonem za każde wywołanie.",
    arte: {
      verificar: "Strażnik UnTwice ogląda dwie koperty przez lupę.",
      recuperar: "Strażnik UnTwice otwiera kluczem drzwi zamku.",
      invitacion: "Kot UnTwice przynosi zapieczętowany list.",
      "registro-listo": "Króliczka UnTwice wrzuca list do skrzynki pocztowej.",
    },
  },
  pt: {
    cuerpoCodigo: "Introduz este código no UnTwice para continuares:",
    preencabezadoCodigo: "Introduz este código no UnTwice para continuares.",
    enlaceAlternativo: "O botão não funciona? Copia e cola este link no teu navegador:",
    seguridadEnlace: "Por segurança, o link expira e só funciona uma vez.",
    seguridadCodigo: "Por segurança, o código expira e só funciona uma vez.",
    lema: "Reutiliza as respostas que já pagaste, com um recibo de cada chamada.",
    arte: {
      verificar: "O guardião do UnTwice examina dois envelopes com a sua lupa.",
      recuperar: "O guardião do UnTwice abre uma porta do castelo com a sua chave.",
      invitacion: "Um gato do UnTwice traz uma carta selada.",
      "registro-listo": "Uma coelhinha do UnTwice põe uma carta na caixa do correio.",
    },
  },
  tr: {
    cuerpoCodigo: "Devam etmek için bu kodu UnTwice'a gir:",
    preencabezadoCodigo: "Devam etmek için bu kodu UnTwice'a gir.",
    enlaceAlternativo: "Düğme çalışmıyor mu? Bu bağlantıyı kopyalayıp tarayıcına yapıştır:",
    seguridadEnlace: "Güvenliğin için bağlantının süresi dolar ve yalnızca bir kez çalışır.",
    seguridadCodigo: "Güvenliğin için kodun süresi dolar ve yalnızca bir kez çalışır.",
    lema: "Parasını zaten ödediğin yanıtları yeniden kullan, her çağrının fişiyle.",
    arte: {
      verificar: "UnTwice'ın bekçisi büyüteciyle iki zarfı inceliyor.",
      recuperar: "UnTwice'ın bekçisi anahtarıyla şatonun bir kapısını açıyor.",
      invitacion: "UnTwice'ın bir kedisi mühürlü bir mektup getiriyor.",
      "registro-listo": "UnTwice'ın bir tavşanı posta kutusuna bir mektup atıyor.",
    },
  },
  vi: {
    cuerpoCodigo: "Nhập mã này vào UnTwice để tiếp tục:",
    preencabezadoCodigo: "Nhập mã này vào UnTwice để tiếp tục.",
    enlaceAlternativo: "Nút không hoạt động? Hãy sao chép và dán liên kết này vào trình duyệt:",
    seguridadEnlace: "Để bảo mật, liên kết sẽ hết hạn và chỉ dùng được một lần.",
    seguridadCodigo: "Để bảo mật, mã sẽ hết hạn và chỉ dùng được một lần.",
    lema: "Dùng lại những câu trả lời bạn đã trả tiền, kèm biên lai cho từng lệnh gọi.",
    arte: {
      verificar: "Người gác cổng của UnTwice xem xét hai phong bì bằng kính lúp.",
      recuperar: "Người gác cổng của UnTwice mở một cánh cửa lâu đài bằng chìa khóa.",
      invitacion: "Một chú mèo của UnTwice mang đến một lá thư có dấu niêm phong.",
      "registro-listo": "Một cô thỏ của UnTwice bỏ thư vào hộp thư.",
    },
  },
};

export const INVITACION_UNTWICE: Record<Idioma, PlantillaInvitacionUntwice> = {
  es: {
    asunto: "Te han invitado a un equipo en UnTwice",
    preencabezado: "Acepta la invitación para unirte al equipo.",
    titulo: "Únete al equipo en UnTwice",
    cuerpo: "{quien} te ha invitado a unirte a <b>{org}</b> en UnTwice con el rol de <b>{rol}</b>.",
    boton: "Aceptar la invitación",
    caduca: "El enlace caduca en {dias} días.",
    ignorar: "Si no esperabas esta invitación, ignora este correo: no pasará nada.",
    roles: { admin: "administrador", member: "miembro", billing: "facturación" },
  },
  en: {
    asunto: "You're invited to join a team on UnTwice",
    preencabezado: "Accept the invitation to join the team.",
    titulo: "Join the team on UnTwice",
    cuerpo: "{quien} has invited you to join <b>{org}</b> on UnTwice as <b>{rol}</b>.",
    boton: "Accept the invitation",
    caduca: "This link expires in {dias} days.",
    ignorar: "If you weren't expecting this invitation, ignore this email — nothing will happen.",
    roles: { admin: "an administrator", member: "a member", billing: "billing" },
  },
  ca: {
    asunto: "T'han convidat a un equip a UnTwice",
    preencabezado: "Accepta la invitació per unir-te a l'equip.",
    titulo: "Uneix-te a l'equip a UnTwice",
    cuerpo: "{quien} t'ha convidat a unir-te a <b>{org}</b> a UnTwice amb el rol <b>{rol}</b>.",
    boton: "Acceptar la invitació",
    caduca: "L'enllaç caduca d'aquí a {dias} dies.",
    ignorar: "Si no esperaves aquesta invitació, ignora aquest correu: no passarà res.",
    roles: { admin: "administrador", member: "membre", billing: "facturació" },
  },
  de: {
    asunto: "Du wurdest in ein Team bei UnTwice eingeladen",
    preencabezado: "Nimm die Einladung an, um dem Team beizutreten.",
    titulo: "Tritt dem Team bei UnTwice bei",
    cuerpo: "{quien} hat dich eingeladen, <b>{org}</b> bei UnTwice in der Rolle <b>{rol}</b> beizutreten.",
    boton: "Einladung annehmen",
    caduca: "Der Link läuft in {dias} Tagen ab.",
    ignorar: "Wenn du diese Einladung nicht erwartet hast, ignoriere diese E-Mail – es passiert nichts.",
    roles: { admin: "Administrator", member: "Mitglied", billing: "Buchhaltung" },
  },
  fr: {
    asunto: "Invitation à rejoindre une équipe sur UnTwice",
    preencabezado: "Acceptez l'invitation pour rejoindre l'équipe.",
    titulo: "Rejoignez l'équipe sur UnTwice",
    cuerpo: "{quien} vous invite à rejoindre <b>{org}</b> sur UnTwice avec le rôle <b>{rol}</b>.",
    boton: "Accepter l'invitation",
    caduca: "Ce lien expire dans {dias} jours.",
    ignorar: "Si vous n'attendiez pas cette invitation, ignorez cet e-mail : il ne se passera rien.",
    roles: { admin: "administrateur", member: "membre", billing: "facturation" },
  },
  id: {
    asunto: "Anda diundang ke sebuah tim di UnTwice",
    preencabezado: "Terima undangan untuk bergabung dengan tim.",
    titulo: "Bergabunglah dengan tim di UnTwice",
    cuerpo: "{quien} mengundang Anda untuk bergabung dengan <b>{org}</b> di UnTwice dengan peran <b>{rol}</b>.",
    boton: "Terima undangan",
    caduca: "Tautan ini kedaluwarsa dalam {dias} hari.",
    ignorar: "Jika Anda tidak mengharapkan undangan ini, abaikan email ini: tidak akan terjadi apa-apa.",
    roles: { admin: "administrator", member: "anggota", billing: "penagihan" },
  },
  it: {
    asunto: "Invito a unirti a un team su UnTwice",
    preencabezado: "Accetta l'invito per unirti al team.",
    titulo: "Unisciti al team su UnTwice",
    cuerpo: "{quien} ti invita a unirti a <b>{org}</b> su UnTwice con il ruolo di <b>{rol}</b>.",
    boton: "Accetta l'invito",
    caduca: "Il link scade tra {dias} giorni.",
    ignorar: "Se non aspettavi questo invito, ignora questa email: non succederà niente.",
    roles: { admin: "amministratore", member: "membro", billing: "fatturazione" },
  },
  nl: {
    asunto: "Je bent uitgenodigd voor een team op UnTwice",
    preencabezado: "Accepteer de uitnodiging om lid te worden van het team.",
    titulo: "Word lid van het team op UnTwice",
    cuerpo: "{quien} heeft je uitgenodigd om lid te worden van <b>{org}</b> op UnTwice, met de rol <b>{rol}</b>.",
    boton: "Uitnodiging accepteren",
    caduca: "Deze link verloopt over {dias} dagen.",
    ignorar: "Verwachtte je deze uitnodiging niet? Negeer dan deze e-mail: er gebeurt niets.",
    roles: { admin: "beheerder", member: "lid", billing: "facturatie" },
  },
  pl: {
    asunto: "Zaproszenie do zespołu w UnTwice",
    preencabezado: "Przyjmij zaproszenie, aby dołączyć do zespołu.",
    titulo: "Dołącz do zespołu w UnTwice",
    cuerpo: "{quien} zaprasza Cię do organizacji <b>{org}</b> w UnTwice w roli: <b>{rol}</b>.",
    boton: "Przyjmij zaproszenie",
    caduca: "Link wygasa za {dias} dni.",
    ignorar: "Jeśli nie spodziewasz się tego zaproszenia, zignoruj tę wiadomość: nic się nie stanie.",
    roles: { admin: "administrator", member: "członek", billing: "rozliczenia" },
  },
  pt: {
    asunto: "Tens um convite para uma equipa no UnTwice",
    preencabezado: "Aceita o convite para te juntares à equipa.",
    titulo: "Junta-te à equipa no UnTwice",
    cuerpo: "{quien} convidou-te para te juntares a <b>{org}</b> no UnTwice com a função de <b>{rol}</b>.",
    boton: "Aceitar o convite",
    caduca: "O link expira dentro de {dias} dias.",
    ignorar: "Se não estavas à espera deste convite, ignora este e-mail: não vai acontecer nada.",
    roles: { admin: "administrador", member: "membro", billing: "faturação" },
  },
  tr: {
    asunto: "UnTwice'ta bir ekibe davet edildin",
    preencabezado: "Ekibe katılmak için daveti kabul et.",
    titulo: "UnTwice'ta ekibe katıl",
    cuerpo: "{quien}, seni UnTwice'ta <b>{org}</b> kuruluşuna <b>{rol}</b> rolüyle katılmaya davet etti.",
    boton: "Daveti kabul et",
    caduca: "Bu bağlantının süresi {dias} gün içinde dolar.",
    ignorar: "Bu daveti beklemiyorsan bu e-postayı yok say: hiçbir şey olmaz.",
    roles: { admin: "yönetici", member: "üye", billing: "faturalandırma" },
  },
  vi: {
    asunto: "Bạn được mời tham gia một nhóm trên UnTwice",
    preencabezado: "Chấp nhận lời mời để tham gia nhóm.",
    titulo: "Tham gia nhóm trên UnTwice",
    cuerpo: "{quien} đã mời bạn tham gia <b>{org}</b> trên UnTwice với vai trò <b>{rol}</b>.",
    boton: "Chấp nhận lời mời",
    caduca: "Liên kết này sẽ hết hạn sau {dias} ngày.",
    ignorar: "Nếu bạn không chờ đợi lời mời này, hãy bỏ qua email này: sẽ không có gì xảy ra.",
    roles: { admin: "quản trị viên", member: "thành viên", billing: "thanh toán" },
  },
};

/**
 * LA LÍNEA LEGAL, en los doce idiomas: la del pie de la web, tal cual
 * (`landing.footer.ownership` de messages/<idioma>.json; un test lo comprueba).
 * Todo texto legal de UnTwice dice que es software propiedad de BiVelio Inc,
 * EIN 35-2973094 (decisión del dueño, 08-12-2026).
 */
export const PROPIEDAD: Record<Idioma, string> = {
  es: "UnTwice es software propiedad de BiVelio Inc, EIN 35-2973094. Delaware (Estados Unidos).",
  en: "UnTwice is software owned by BiVelio Inc, EIN 35-2973094. Delaware (United States).",
  ca: "UnTwice és programari propietat de BiVelio Inc, EIN 35-2973094. Delaware (Estats Units).",
  de: "UnTwice ist Software im Eigentum von BiVelio Inc, EIN 35-2973094. Delaware (Vereinigte Staaten).",
  fr: "UnTwice est un logiciel appartenant à BiVelio Inc, EIN 35-2973094. Delaware (États-Unis).",
  id: "UnTwice adalah perangkat lunak milik BiVelio Inc, EIN 35-2973094. Delaware (Amerika Serikat).",
  it: "UnTwice è un software di proprietà di BiVelio Inc, EIN 35-2973094. Delaware (Stati Uniti).",
  nl: "UnTwice is software in eigendom van BiVelio Inc, EIN 35-2973094. Delaware (Verenigde Staten).",
  pl: "UnTwice to oprogramowanie należące do BiVelio Inc, EIN 35-2973094. Delaware (Stany Zjednoczone).",
  pt: "UnTwice é software propriedade da BiVelio Inc, EIN 35-2973094. Delaware (Estados Unidos).",
  tr: "UnTwice, BiVelio Inc şirketine ait bir yazılımdır, EIN 35-2973094. Delaware (Amerika Birleşik Devletleri).",
  vi: "UnTwice là phần mềm thuộc sở hữu của BiVelio Inc, EIN 35-2973094. Delaware (Hoa Kỳ).",
};
