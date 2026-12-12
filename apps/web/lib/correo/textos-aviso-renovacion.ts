// Solo el TIPO: invitacion.ts importa la carcasa, y un valor de vuelta sería un ciclo.
import type { Idioma } from "./invitacion";

/**
 * EL TEXTO DEL AVISO DE LA RENOVACIÓN DEL AÑO GRATIS (UnTwice for Startups):
 * «Your free year of UnTwice Cloud Team ends on <fecha>». Es el aviso que la
 * app YA promete (la página de Cuenta, la tarjeta del plan y el correo de la
 * consola: «te lo recordaremos 30 y 7 días antes»). Lo manda el cron diario de
 * lib/startups/avisos.ts, solo con BVSALA_STARTUPS_AVISOS=1.
 *
 * Fichero APARTE de textos-startups.ts a propósito: aquel es «el ÚNICO correo
 * de la consola» (un test lo vigila) y este no es de la consola, es de la
 * renovación. Hace falta el OK del CEO para encenderlo: comparte carcasa y
 * remitente con los demás correos de UnTwice.
 *
 * LO QUE DICE, Y NADA MÁS (decisión del CEO del 12-12-2026, #688): el año
 * gratis acaba el <fecha>; ese día el plan Team anual se renueva solo al
 * precio de su suscripción (`{importe}`, por `{asientos}` asientos) y se cobra
 * en su tarjeta, salvo que cancele antes; se cancela cuando quiera desde
 * «Gestionar plan» (la MISMA etiqueta que el botón de la app, en cada idioma:
 * un test la compara con messages/<idioma>.json), Team sigue hasta esa fecha y
 * cancelar antes no cuesta nada; para seguir no hay que hacer nada. Por qué le
 * llega: avisamos `{primero}` y `{ultimo}` días antes (STARTUPS.diasDeAviso).
 *
 * Mismo tratamiento que los demás correos de UnTwice (textos-untwice.ts): tú en
 * es, ca, it y pt (europeo); du en de; je en nl; ty en pl; sen en tr; vous en
 * fr; Anda en id; bạn en vi. Los doce son `Record<Idioma, …>`: un idioma nuevo
 * no compila sin su copy.
 *
 * REGLAS:
 *  - ninguna cifra escrita a mano: la fecha, el importe, los asientos y los
 *    días de aviso llegan por parámetro (`{fecha}`, `{importe}`, `{asientos}`,
 *    `{primero}`, `{ultimo}`), ya formateados con el Intl del idioma;
 *  - sin plurales de ICU: ningún texto pone una palabra que cambie con la
 *    cifra salvo «días» tras `{primero}`/`{ultimo}` (30 y 7: plural en los doce)
 *    y los asientos (10 o más en el programa, como la página de Cuenta);
 *  - la fecha larga empieza por la cifra a secas («8 gennaio», «1 de gener»):
 *    en italiano y catalán NUNCA un artículo pegado a `{fecha}` («il 8», «del
 *    11», «al 1» son incorrectos; serían l’8, dell’11, a l’1). Va un sustantivo
 *    en medio: «il giorno {fecha}», «el dia {fecha}». (En francés, el «1er» lo
 *    pone `fechaDelFinal`.) Un test lo vigila con los días 1, 8 y 11;
 *  - nada de «vuelve a Measure» (lo de antes de #688) ni del cargo de prueba de
 *    0,50 € (pendiente del CEO, no se promete);
 *  - ningún nombre de programa ni de socio: el repositorio es público;
 *  - la trampa de siempre: /Shield|Privacy|suite/i está prohibido en todo el
 *    correo (en francés tampoco «ensuite» ni «tout de suite»).
 */

export interface PlantillaAvisoDeRenovacion {
  /** `{fecha}`. Todo lo que lleva es nuestro (ningún dato que escriba un tercero). */
  asunto: string;
  /** `{fecha}`. */
  preencabezado: string;
  /** `{fecha}`. */
  titulo: string;
  /** `{fecha}` (dos veces, la primera en <b>), `{importe}` (en <b>) y `{asientos}`. */
  cuerpo: string;
  /** Cómo se cancela: «Gestionar plan» (la etiqueta de la app) y `{fecha}`. */
  cancelar: string;
  /** Para seguir con Team no hay que hacer nada. */
  seguir: string;
  /** Por qué le llega: `{primero}` y `{ultimo}` días antes (STARTUPS.diasDeAviso). */
  porQue: string;
  boton: string;
  soporte: string;
}

export const AVISO_RENOVACION: Record<Idioma, PlantillaAvisoDeRenovacion> = {
  es: {
    asunto: "Tu año gratis de UnTwice Cloud Team termina el {fecha}",
    preencabezado: "Si lo cancelas antes del {fecha}, no pagas nada. Para seguir con Team, no tienes que hacer nada.",
    titulo: "Tu año gratis termina el {fecha}",
    cuerpo:
      "Tu año gratis de UnTwice Cloud Team termina el <b>{fecha}</b>. El {fecha}, el plan Team anual se renueva automáticamente a <b>{importe}</b> al año por {asientos} asientos y se cobra en tu tarjeta, salvo que lo canceles antes.",
    cancelar:
      "Puedes cancelarlo cuando quieras en «Gestionar plan», en tu página de Cuenta: Team sigue hasta el {fecha} y, si lo cancelas antes, no pagas nada.",
    seguir: "¿Quieres seguir con Team? No tienes que hacer nada.",
    porQue: "Te lo recordamos {primero} y {ultimo} días antes de la renovación, como te dijimos al activarlo.",
    boton: "Ir a mi Cuenta",
    soporte: "¿Dudas? Escribe a support@bivelio.com.",
  },
  en: {
    asunto: "Your free year of UnTwice Cloud Team ends on {fecha}",
    preencabezado: "Cancel before {fecha} and you pay nothing. To keep Team, you don't need to do anything.",
    titulo: "Your free year ends on {fecha}",
    cuerpo:
      "Your free year of UnTwice Cloud Team ends on <b>{fecha}</b>. On {fecha} the Team yearly plan renews automatically at <b>{importe}</b> a year for {asientos} seats, charged to your card, unless you cancel before.",
    cancelar:
      "Cancel any time from “Manage plan” on your Account page: Team stays until {fecha}, and cancelling before costs nothing.",
    seguir: "Want to keep Team? You don't need to do anything.",
    porQue: "We remind you {primero} and {ultimo} days before the renewal, as we told you when you activated it.",
    boton: "Go to my Account",
    soporte: "Questions? Write to support@bivelio.com.",
  },
  ca: {
    asunto: "El teu any gratuït d’UnTwice Cloud Team s’acaba el dia {fecha}",
    preencabezado: "Si el cancel·les abans del dia {fecha}, no pagues res. Per continuar amb Team, no cal que facis res.",
    titulo: "El teu any gratuït s’acaba el dia {fecha}",
    cuerpo:
      "El teu any gratuït d’UnTwice Cloud Team s’acaba el dia <b>{fecha}</b>. El dia {fecha}, el pla Team anual es renova automàticament a <b>{importe}</b> l’any per {asientos} seients i es cobra a la teva targeta, tret que el cancel·lis abans.",
    cancelar:
      "Pots cancel·lar-lo quan vulguis a «Gestiona el pla», a la teva pàgina de Compte: Team continua fins al dia {fecha} i, si el cancel·les abans, no pagues res.",
    seguir: "Vols continuar amb Team? No cal que facis res.",
    porQue: "T’ho recordem {primero} i {ultimo} dies abans de la renovació, tal com et vam dir quan el vas activar.",
    boton: "Anar al meu Compte",
    soporte: "Dubtes? Escriu a support@bivelio.com.",
  },
  de: {
    asunto: "Dein kostenloses Jahr UnTwice Cloud Team endet am {fecha}",
    preencabezado: "Kündigst du vor dem {fecha}, zahlst du nichts. Willst du Team behalten, musst du nichts tun.",
    titulo: "Dein kostenloses Jahr endet am {fecha}",
    cuerpo:
      "Dein kostenloses Jahr UnTwice Cloud Team endet am <b>{fecha}</b>. Am {fecha} verlängert sich der Team-Jahresplan automatisch zum Preis von <b>{importe}</b> pro Jahr für {asientos} Seats und wird von deiner Karte abgebucht, außer du kündigst vorher.",
    cancelar:
      "Du kannst jederzeit auf deiner Kontoseite unter „Plan verwalten“ kündigen: Team bleibt bis zum {fecha} aktiv, und wenn du vorher kündigst, zahlst du nichts.",
    seguir: "Du willst Team behalten? Dann musst du nichts tun.",
    porQue: "Wir erinnern dich {primero} und {ultimo} Tage vor der Verlängerung daran, wie bei der Aktivierung angekündigt.",
    boton: "Zu meinem Konto",
    soporte: "Fragen? Schreib an support@bivelio.com.",
  },
  fr: {
    asunto: "Votre année gratuite d’UnTwice Cloud Team se termine le {fecha}",
    preencabezado: "Si vous annulez avant le {fecha}, vous ne payez rien. Pour garder Team, vous n’avez rien à faire.",
    titulo: "Votre année gratuite se termine le {fecha}",
    cuerpo:
      "Votre année gratuite d’UnTwice Cloud Team se termine le <b>{fecha}</b>. Le {fecha}, le forfait Team annuel se renouvelle automatiquement à <b>{importe}</b> par an pour {asientos} sièges, débité sur votre carte, sauf si vous l’annulez avant.",
    cancelar:
      "Vous pouvez l’annuler à tout moment dans « Gérer le forfait », sur votre page Compte : Team reste actif jusqu’au {fecha} et, si vous annulez avant, vous ne payez rien.",
    seguir: "Vous voulez garder Team ? Vous n’avez rien à faire.",
    porQue: "Nous vous le rappelons {primero} et {ultimo} jours avant le renouvellement, comme annoncé lors de l’activation.",
    boton: "Aller à mon compte",
    soporte: "Des questions ? Écrivez à support@bivelio.com.",
  },
  id: {
    asunto: "Tahun gratis UnTwice Cloud Team Anda berakhir pada {fecha}",
    preencabezado:
      "Jika Anda membatalkan sebelum {fecha}, Anda tidak membayar apa pun. Untuk tetap memakai Team, Anda tidak perlu melakukan apa-apa.",
    titulo: "Tahun gratis Anda berakhir pada {fecha}",
    cuerpo:
      "Tahun gratis UnTwice Cloud Team Anda berakhir pada <b>{fecha}</b>. Pada {fecha}, paket Team tahunan diperpanjang otomatis seharga <b>{importe}</b> per tahun untuk {asientos} kursi dan ditagihkan ke kartu Anda, kecuali Anda membatalkannya sebelumnya.",
    cancelar:
      "Anda dapat membatalkannya kapan saja di «Kelola paket», di halaman Akun Anda: Team tetap aktif hingga {fecha}, dan jika Anda membatalkan sebelumnya, Anda tidak membayar apa pun.",
    seguir: "Ingin tetap memakai Team? Anda tidak perlu melakukan apa-apa.",
    porQue: "Kami mengingatkan Anda {primero} dan {ultimo} hari sebelum perpanjangan, seperti yang kami sampaikan saat Anda mengaktifkannya.",
    boton: "Buka Akun saya",
    soporte: "Ada pertanyaan? Tulis ke support@bivelio.com.",
  },
  it: {
    asunto: "Il tuo anno gratuito di UnTwice Cloud Team termina il giorno {fecha}",
    preencabezado: "Se lo annulli prima del giorno {fecha}, non paghi nulla. Per restare su Team, non devi fare niente.",
    titulo: "Il tuo anno gratuito termina il giorno {fecha}",
    cuerpo:
      "Il tuo anno gratuito di UnTwice Cloud Team termina il giorno <b>{fecha}</b>. Il giorno {fecha} il piano Team annuale si rinnova automaticamente a <b>{importe}</b> all’anno per {asientos} postazioni, addebitato sulla tua carta, a meno che tu non lo annulli prima.",
    cancelar:
      "Puoi annullarlo quando vuoi da «Gestisci piano», nella tua pagina Account: Team resta attivo fino al giorno {fecha} e, se lo annulli prima, non paghi nulla.",
    seguir: "Vuoi restare su Team? Non devi fare niente.",
    porQue: "Te lo ricordiamo {primero} e {ultimo} giorni prima del rinnovo, come ti avevamo detto quando l’hai attivato.",
    boton: "Vai al mio Account",
    soporte: "Domande? Scrivi a support@bivelio.com.",
  },
  nl: {
    asunto: "Je gratis jaar UnTwice Cloud Team eindigt op {fecha}",
    preencabezado: "Zeg je op vóór {fecha}, dan betaal je niets. Wil je Team houden, dan hoef je niets te doen.",
    titulo: "Je gratis jaar eindigt op {fecha}",
    cuerpo:
      "Je gratis jaar UnTwice Cloud Team eindigt op <b>{fecha}</b>. Op {fecha} wordt het jaarabonnement Team automatisch verlengd tegen <b>{importe}</b> per jaar voor {asientos} seats en van je kaart afgeschreven, tenzij je eerder opzegt.",
    cancelar:
      "Je kunt op elk moment opzeggen via ‘Abonnement beheren’ op je accountpagina: Team blijft actief tot {fecha}, en zeg je eerder op, dan betaal je niets.",
    seguir: "Wil je Team houden? Dan hoef je niets te doen.",
    porQue: "We herinneren je er {primero} en {ultimo} dagen voor de verlenging aan, zoals we bij het activeren hebben gezegd.",
    boton: "Naar mijn account",
    soporte: "Vragen? Schrijf naar support@bivelio.com.",
  },
  pl: {
    asunto: "Twój darmowy rok UnTwice Cloud Team kończy się {fecha}",
    preencabezado: "Jeśli anulujesz plan przed {fecha}, nic nie zapłacisz. Jeśli chcesz zostać przy Team, nie musisz nic robić.",
    titulo: "Twój darmowy rok kończy się {fecha}",
    cuerpo:
      "Twój darmowy rok UnTwice Cloud Team kończy się <b>{fecha}</b>. W dniu {fecha} roczny plan Team odnowi się automatycznie w cenie <b>{importe}</b> rocznie za {asientos} stanowisk, a kwota zostanie pobrana z Twojej karty, chyba że wcześniej anulujesz plan.",
    cancelar:
      "Możesz anulować plan w dowolnym momencie w „Zarządzaj planem” na stronie Konto: Team działa do {fecha}, a jeśli anulujesz wcześniej, nic nie zapłacisz.",
    seguir: "Chcesz zostać przy Team? Nie musisz nic robić.",
    porQue: "Przypominamy Ci o tym {primero} i {ultimo} dni przed odnowieniem, tak jak zapowiedzieliśmy przy aktywacji.",
    boton: "Przejdź do mojego konta",
    soporte: "Pytania? Napisz na support@bivelio.com.",
  },
  pt: {
    asunto: "O teu ano grátis de UnTwice Cloud Team termina a {fecha}",
    preencabezado: "Se cancelares antes de {fecha}, não pagas nada. Para continuares com o Team, não tens de fazer nada.",
    titulo: "O teu ano grátis termina a {fecha}",
    cuerpo:
      "O teu ano grátis de UnTwice Cloud Team termina a <b>{fecha}</b>. A {fecha}, o plano Team anual renova-se automaticamente ao preço de <b>{importe}</b> por ano para {asientos} lugares e é cobrado no teu cartão, a não ser que o canceles antes.",
    cancelar:
      "Podes cancelar quando quiseres em «Gerir plano», na tua página Conta: o Team continua até {fecha} e, se cancelares antes, não pagas nada.",
    seguir: "Queres continuar com o Team? Não tens de fazer nada.",
    porQue: "Lembramos-te {primero} e {ultimo} dias antes da renovação, como te dissemos quando o ativaste.",
    boton: "Ir para a minha Conta",
    soporte: "Dúvidas? Escreve para support@bivelio.com.",
  },
  tr: {
    asunto: "UnTwice Cloud Team ile ücretsiz yılın {fecha} tarihinde bitiyor",
    preencabezado:
      "{fecha} tarihinden önce iptal edersen hiçbir ücret ödemezsin. Team'i kullanmaya devam etmek için hiçbir şey yapman gerekmez.",
    titulo: "Ücretsiz yılın {fecha} tarihinde bitiyor",
    cuerpo:
      "UnTwice Cloud Team ile ücretsiz yılın <b>{fecha}</b> tarihinde bitiyor. {fecha} tarihinde yıllık Team planı, {asientos} koltuk için yılda <b>{importe}</b> fiyatıyla otomatik olarak yenilenir ve daha önce iptal etmezsen ücret kartından alınır.",
    cancelar:
      "Hesap sayfandaki «Planı yönet» bölümünden istediğin zaman iptal edebilirsin: Team {fecha} tarihine kadar devam eder ve daha önce iptal edersen hiçbir ücret ödemezsin.",
    seguir: "Team'i kullanmaya devam etmek mi istiyorsun? Hiçbir şey yapman gerekmez.",
    porQue: "Etkinleştirirken söylediğimiz gibi, yenilemeden {primero} ve {ultimo} gün önce sana hatırlatıyoruz.",
    boton: "Hesabıma git",
    soporte: "Soruların mı var? support@bivelio.com adresine yaz.",
  },
  vi: {
    asunto: "Năm miễn phí UnTwice Cloud Team của bạn kết thúc vào {fecha}",
    preencabezado: "Nếu huỷ trước {fecha}, bạn không phải trả gì. Để tiếp tục dùng Team, bạn không cần làm gì cả.",
    titulo: "Năm miễn phí của bạn kết thúc vào {fecha}",
    cuerpo:
      "Năm miễn phí UnTwice Cloud Team của bạn kết thúc vào <b>{fecha}</b>. Vào {fecha}, gói Team theo năm sẽ tự động gia hạn với giá <b>{importe}</b> mỗi năm cho {asientos} ghế và được trừ vào thẻ của bạn, trừ khi bạn huỷ trước.",
    cancelar:
      "Bạn có thể huỷ bất cứ lúc nào trong «Quản lý gói» ở trang Tài khoản: Team vẫn hoạt động đến {fecha}, và nếu huỷ trước, bạn không phải trả gì.",
    seguir: "Bạn muốn tiếp tục dùng Team? Bạn không cần làm gì cả.",
    porQue: "Chúng tôi nhắc bạn {primero} ngày và {ultimo} ngày trước khi gia hạn, như đã nói khi bạn kích hoạt.",
    boton: "Đến Tài khoản của tôi",
    soporte: "Có câu hỏi? Hãy viết cho support@bivelio.com.",
  },
};
