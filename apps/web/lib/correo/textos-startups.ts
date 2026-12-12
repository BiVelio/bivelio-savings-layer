// Solo el TIPO: invitacion.ts importa la carcasa, y un valor de vuelta sería un ciclo.
import type { Idioma } from "./invitacion";

/**
 * EL TEXTO DEL CORREO DE UNTWICE FOR STARTUPS (la consola del emisor):
 * «Your free year of UnTwice Cloud Team», con el enlace personal de activación
 * (`/<l>/dashboard/account?vale=…`). Lo manda la consola sola al invitar, al
 * aprobar una solicitud y al reenviar. Es el ÚNICO correo nuevo que cubre el
 * OK del CEO del 12-12-2026 («un correo automático nuevo con el enlace
 * personal», que explique «paso a paso como poder verificarse»): no hay correo
 * de rechazo ni de confirmación.
 *
 * Mismo tratamiento que los demás correos de UnTwice (textos-untwice.ts): tú en
 * es, ca, it y pt (europeo); du en de; je en nl; ty en pl; sen en tr; vous en
 * fr; Anda en id; bạn en vi. Los doce son `Record<Idioma, …>`: un idioma nuevo
 * no compila sin su copy.
 *
 * REGLAS (las de la carcasa, y las del programa):
 *  - el ASUNTO es fijo: nada que escriba un tercero (el nombre de la empresa lo
 *    escribe quien solicita) llega al asunto;
 *  - ninguna cifra inventada: 12 meses y los asientos de Team son el programa
 *    (D2); el plazo del enlace, `{dias}`, es el del vale (14); el precio no se
 *    dice aquí (lo dice la página de Cuenta, con el de verdad);
 *  - LO MISMO QUE LA ACTIVACIÓN (#688, el cambio de D5 del 12-12-2026): hoy
 *    0 €, se pide una tarjeta de débito o de crédito para verificar la empresa
 *    y, a los 12 meses, el plan Team anual se renueva solo al precio publicado
 *    salvo que se cancele antes (cancelar antes no cuesta nada), con los
 *    avisos de 30 y 7 días antes (`STARTUPS.diasDeAviso`, por parámetro, como
 *    en la página de Cuenta). Nada de «sin tarjeta» ni de «vuelve a Measure»:
 *    lo vigila startups.test.ts;
 *  - los pasos, numerados: abrir el enlace, entrar con ESTA dirección (y
 *    confirmarla si se pide), activar (si la organización ya existe, solo su
 *    propietario), Stripe (dirección de facturación y tarjeta, 0 €) y listo;
 *  - quien ya paga un plan escribe a soporte (D7); una vez por empresa (D2);
 *  - soporte, support@bivelio.com (D10);
 *  - ningún nombre de programa ni de socio: el repositorio es público;
 *  - la trampa de siempre: /Shield|Privacy|suite/i está prohibido en todo el
 *    correo (en francés tampoco «ensuite» ni «tout de suite»).
 */

export interface PlantillaAnoGratis {
  /** FIJO, sin sustituciones. */
  asunto: string;
  preencabezado: string;
  titulo: string;
  /** `{empresa}` (una vez, en <b>) y `{asientos}`. */
  cuerpo: string;
  /** El título de los pasos. */
  pasosTitulo: string;
  /** Los cinco pasos, en orden (se numeran al componer). */
  pasos: readonly [string, string, string, string, string];
  boton: string;
  /** `{dias}`. */
  caduca: string;
  /**
   * Una vez por empresa y cómo sigue a los 12 meses (renovación, los avisos y
   * cómo cancelar). `{primero}` y `{ultimo}`: los días de aviso antes de la
   * renovación (STARTUPS.diasDeAviso, 30 y 7), los mismos que dice la Cuenta.
   */
  fin: string;
  /** D7: quien ya tiene un plan de pago no usa el enlace, escribe a soporte. */
  yaPagan: string;
  soporte: string;
  ignorar: string;
}

export const ANO_GRATIS: Record<Idioma, PlantillaAnoGratis> = {
  es: {
    asunto: "Tu año gratis de UnTwice Cloud Team",
    preencabezado: "Tu enlace personal para activar 12 meses de Cloud Team gratis.",
    titulo: "Tu año gratis de UnTwice Cloud Team",
    cuerpo: "<b>{empresa}</b> entra en UnTwice for Startups: 12 meses de Cloud Team con {asientos} asientos, gratis. Hoy pagas 0 €.",
    pasosTitulo: "Cómo activarlo, paso a paso:",
    pasos: [
      "Pulsa el botón de abajo.",
      "Inicia sesión en UnTwice, o crea tu cuenta, con esta misma dirección de correo. Si te pedimos que la confirmes, abre el correo de confirmación y vuelve a abrir este enlace.",
      "En tu página de Cuenta, pulsa el botón para activar tu año gratis de Team. Si tu empresa ya tiene una organización en UnTwice, solo puede hacerlo quien tiene el perfil de propietario.",
      "En la página de Stripe, escribe tu dirección de facturación y una tarjeta de débito o de crédito para verificar tu empresa. Hoy pagas 0 €.",
      "Listo: Team queda activo durante 12 meses.",
    ],
    boton: "Activar mi año gratis",
    caduca: "El enlace es personal para esta dirección, sirve una sola vez y caduca en {dias} días.",
    fin: "Un año gratis por empresa. A los 12 meses, el plan Team anual se renueva automáticamente a su precio publicado y se cobra en esa tarjeta, salvo que lo canceles antes. Te lo recordaremos {primero} y {ultimo} días antes. Puedes cancelarlo cuando quieras desde tu página de Cuenta y, si lo cancelas antes de que pasen los 12 meses, no pagas nada.",
    yaPagan: "¿Tu organización ya tiene un plan de pago? Entonces este enlace no puede empezar el año gratis: escríbenos a support@bivelio.com y acordamos contigo cuándo empieza.",
    soporte: "¿Dudas? Escribe a support@bivelio.com.",
    ignorar: "Si no esperabas este correo, ignóralo: no pasará nada.",
  },
  en: {
    asunto: "Your free year of UnTwice Cloud Team",
    preencabezado: "Your personal link to activate 12 months of Cloud Team, free.",
    titulo: "Your free year of UnTwice Cloud Team",
    cuerpo: "<b>{empresa}</b> is in UnTwice for Startups: 12 months of Cloud Team with {asientos} seats, free. You pay €0 today.",
    pasosTitulo: "How to activate it, step by step:",
    pasos: [
      "Press the button below.",
      "Sign in to UnTwice, or create your account, with this same email address. If we ask you to confirm it, open the confirmation email and then open this link again.",
      "On your Account page, press the button to activate your free Team year. If your company already has an UnTwice organization, only its owner can do this.",
      "On the Stripe page, enter your billing address and a debit or credit card to verify your company. You pay €0 today.",
      "That's it: Team is active for 12 months.",
    ],
    boton: "Activate my free year",
    caduca: "The link is personal to this email address, works once and expires in {dias} days.",
    fin: "One free year per company. After 12 months, the Team yearly plan renews automatically at its published price and is charged to that card, unless you cancel before. We'll remind you {primero} and {ultimo} days before. You can cancel any time from your Account page, and if you cancel before the 12 months are up, you pay nothing.",
    yaPagan: "Does your organization already have a paid plan? Then this link can't start the free year: write to support@bivelio.com and we'll agree its start with you.",
    soporte: "Questions? Write to support@bivelio.com.",
    ignorar: "If you weren't expecting this email, ignore it: nothing will happen.",
  },
  ca: {
    asunto: "El teu any gratuït d’UnTwice Cloud Team",
    preencabezado: "El teu enllaç personal per activar 12 mesos de Cloud Team gratis.",
    titulo: "El teu any gratuït d’UnTwice Cloud Team",
    cuerpo: "<b>{empresa}</b> entra a UnTwice for Startups: 12 mesos de Cloud Team amb {asientos} seients, gratis. Avui pagues 0 €.",
    pasosTitulo: "Com activar-lo, pas a pas:",
    pasos: [
      "Prem el botó de sota.",
      "Inicia la sessió a UnTwice, o crea el teu compte, amb aquesta mateixa adreça de correu. Si et demanem que la confirmis, obre el correu de confirmació i torna a obrir aquest enllaç.",
      "A la teva pàgina de Compte, prem el botó per activar el teu any gratuït de Team. Si la teva empresa ja té una organització a UnTwice, només ho pot fer qui té el perfil de propietari.",
      "A la pàgina d’Stripe, escriu la teva adreça de facturació i una targeta de dèbit o de crèdit per verificar la teva empresa. Avui pagues 0 €.",
      "Fet: Team queda actiu durant 12 mesos.",
    ],
    boton: "Activar el meu any gratuït",
    caduca: "L’enllaç és personal per a aquesta adreça, serveix una sola vegada i caduca d’aquí a {dias} dies.",
    fin: "Un any gratuït per empresa. Al cap de 12 mesos, el pla Team anual es renova automàticament al seu preu publicat i es cobra a aquesta targeta, tret que el cancel·lis abans. T’ho recordarem {primero} i {ultimo} dies abans. Pots cancel·lar-lo quan vulguis des de la teva pàgina de Compte i, si el cancel·les abans que passin els 12 mesos, no pagues res.",
    yaPagan: "La teva organització ja té un pla de pagament? Llavors aquest enllaç no pot començar l’any gratuït: escriu-nos a support@bivelio.com i acordem amb tu quan comença.",
    soporte: "Dubtes? Escriu a support@bivelio.com.",
    ignorar: "Si no esperaves aquest correu, ignora’l: no passarà res.",
  },
  de: {
    asunto: "Dein kostenloses Jahr UnTwice Cloud Team",
    preencabezado: "Dein persönlicher Link, um 12 Monate Cloud Team kostenlos zu aktivieren.",
    titulo: "Dein kostenloses Jahr UnTwice Cloud Team",
    cuerpo: "<b>{empresa}</b> ist bei UnTwice for Startups dabei: 12 Monate Cloud Team mit {asientos} Seats, kostenlos. Heute zahlst du 0 €.",
    pasosTitulo: "So aktivierst du es, Schritt für Schritt:",
    pasos: [
      "Klicke unten auf den Button.",
      "Melde dich mit genau dieser E-Mail-Adresse bei UnTwice an oder erstelle dein Konto. Wenn wir dich bitten, sie zu bestätigen, öffne die Bestätigungs-E-Mail und öffne danach diesen Link noch einmal.",
      "Klicke auf deiner Kontoseite auf den Button, um dein kostenloses Team-Jahr zu aktivieren. Hat dein Unternehmen schon eine Organisation bei UnTwice, kann das nur die Person mit der Rolle Inhaber.",
      "Gib auf der Stripe-Seite deine Rechnungsadresse und eine Debit- oder Kreditkarte ein, um dein Unternehmen zu verifizieren. Heute zahlst du 0 €.",
      "Fertig: Team ist 12 Monate lang aktiv.",
    ],
    boton: "Mein kostenloses Jahr aktivieren",
    caduca: "Der Link gilt nur für diese E-Mail-Adresse, funktioniert einmal und läuft in {dias} Tagen ab.",
    fin: "Ein kostenloses Jahr pro Unternehmen. Nach 12 Monaten verlängert sich der Team-Jahresplan automatisch zum veröffentlichten Preis und wird von dieser Karte abgebucht, außer du kündigst vorher. Wir erinnern dich {primero} und {ultimo} Tage vorher daran. Du kannst jederzeit auf deiner Kontoseite kündigen, und wenn du vor Ablauf der 12 Monate kündigst, zahlst du nichts.",
    yaPagan: "Hat deine Organisation schon einen bezahlten Plan? Dann kann dieser Link das kostenlose Jahr nicht starten: Schreib an support@bivelio.com, dann vereinbaren wir mit dir, wann es beginnt.",
    soporte: "Fragen? Schreib an support@bivelio.com.",
    ignorar: "Wenn du diese E-Mail nicht erwartet hast, ignoriere sie – es passiert nichts.",
  },
  fr: {
    asunto: "Votre année gratuite d’UnTwice Cloud Team",
    preencabezado: "Votre lien personnel pour activer 12 mois de Cloud Team gratuits.",
    titulo: "Votre année gratuite d’UnTwice Cloud Team",
    cuerpo: "<b>{empresa}</b> fait partie d’UnTwice for Startups : 12 mois de Cloud Team avec {asientos} sièges, gratuits. Aujourd’hui, vous payez 0 €.",
    pasosTitulo: "Pour l’activer, étape par étape :",
    pasos: [
      "Cliquez sur le bouton ci-dessous.",
      "Connectez-vous à UnTwice, ou créez votre compte, avec cette même adresse e-mail. Si nous vous demandons de la confirmer, ouvrez l’e-mail de confirmation, puis rouvrez ce lien.",
      "Sur votre page Compte, cliquez sur le bouton pour activer votre année gratuite de Team. Si votre entreprise a déjà une organisation sur UnTwice, seule la personne ayant le profil propriétaire peut le faire.",
      "Sur la page Stripe, saisissez votre adresse de facturation et une carte de débit ou de crédit pour vérifier votre entreprise. Aujourd’hui, vous payez 0 €.",
      "C’est fait : Team est actif pendant 12 mois.",
    ],
    boton: "Activer mon année gratuite",
    caduca: "Ce lien est personnel à cette adresse, ne sert qu’une fois et expire dans {dias} jours.",
    fin: "Une année gratuite par entreprise. Au bout de 12 mois, le forfait Team annuel se renouvelle automatiquement à son prix publié et il est débité sur cette carte, sauf si vous l’annulez avant. Nous vous le rappellerons {primero} et {ultimo} jours avant. Vous pouvez l’annuler à tout moment depuis votre page Compte et, si vous l’annulez avant la fin des 12 mois, vous ne payez rien.",
    yaPagan: "Votre organisation a déjà un forfait payant ? Ce lien ne peut alors pas démarrer l’année gratuite : écrivez à support@bivelio.com et nous conviendrons avec vous de sa date de début.",
    soporte: "Des questions ? Écrivez à support@bivelio.com.",
    ignorar: "Si vous n’attendiez pas cet e-mail, ignorez-le : il ne se passera rien.",
  },
  id: {
    asunto: "Tahun gratis UnTwice Cloud Team untuk Anda",
    preencabezado: "Tautan pribadi Anda untuk mengaktifkan 12 bulan Cloud Team secara gratis.",
    titulo: "Tahun gratis UnTwice Cloud Team untuk Anda",
    cuerpo: "<b>{empresa}</b> masuk dalam UnTwice for Startups: 12 bulan Cloud Team dengan {asientos} kursi, gratis. Hari ini Anda membayar €0.",
    pasosTitulo: "Cara mengaktifkannya, langkah demi langkah:",
    pasos: [
      "Tekan tombol di bawah.",
      "Masuk ke UnTwice, atau buat akun Anda, dengan alamat email yang sama ini. Jika kami meminta Anda mengonfirmasinya, buka email konfirmasi, lalu buka tautan ini lagi.",
      "Di halaman Akun Anda, tekan tombol untuk mengaktifkan tahun gratis Team Anda. Jika perusahaan Anda sudah memiliki organisasi di UnTwice, hanya pemiliknya yang dapat melakukannya.",
      "Di halaman Stripe, masukkan alamat penagihan dan kartu debit atau kartu kredit untuk memverifikasi perusahaan Anda. Hari ini Anda membayar €0.",
      "Selesai: Team aktif selama 12 bulan.",
    ],
    boton: "Aktifkan tahun gratis saya",
    caduca: "Tautan ini khusus untuk alamat email ini, hanya berlaku satu kali, dan kedaluwarsa dalam {dias} hari.",
    fin: "Satu tahun gratis per perusahaan. Setelah 12 bulan, paket Team tahunan diperpanjang otomatis dengan harga yang dipublikasikan dan ditagihkan ke kartu tersebut, kecuali Anda membatalkannya sebelumnya. Kami akan mengingatkan Anda {primero} dan {ultimo} hari sebelumnya. Anda dapat membatalkannya kapan saja dari halaman Akun Anda, dan jika Anda membatalkan sebelum 12 bulan berakhir, Anda tidak membayar apa pun.",
    yaPagan: "Organisasi Anda sudah memiliki paket berbayar? Maka tautan ini tidak dapat memulai tahun gratis: tulis ke support@bivelio.com dan kami akan menyepakati dengan Anda kapan tahun gratis Anda dimulai.",
    soporte: "Ada pertanyaan? Tulis ke support@bivelio.com.",
    ignorar: "Jika Anda tidak mengharapkan email ini, abaikan saja: tidak akan terjadi apa-apa.",
  },
  it: {
    asunto: "Il tuo anno gratuito di UnTwice Cloud Team",
    preencabezado: "Il tuo link personale per attivare 12 mesi di Cloud Team gratis.",
    titulo: "Il tuo anno gratuito di UnTwice Cloud Team",
    cuerpo: "<b>{empresa}</b> fa parte di UnTwice for Startups: 12 mesi di Cloud Team con {asientos} postazioni, gratis. Oggi paghi 0 €.",
    pasosTitulo: "Come attivarlo, passo per passo:",
    pasos: [
      "Premi il pulsante qui sotto.",
      "Accedi a UnTwice, o crea il tuo account, con questo stesso indirizzo email. Se ti chiediamo di confermarlo, apri l’email di conferma e poi riapri questo link.",
      "Nella tua pagina Account, premi il pulsante per attivare il tuo anno gratuito di Team. Se la tua azienda ha già un’organizzazione su UnTwice, può farlo solo chi ha il profilo di proprietario.",
      "Nella pagina di Stripe, inserisci il tuo indirizzo di fatturazione e una carta di debito o di credito per verificare la tua azienda. Oggi paghi 0 €.",
      "Fatto: Team resta attivo per 12 mesi.",
    ],
    boton: "Attiva il mio anno gratuito",
    caduca: "Il link è personale per questo indirizzo, vale una sola volta e scade tra {dias} giorni.",
    fin: "Un anno gratuito per azienda. Dopo 12 mesi, il piano Team annuale si rinnova automaticamente al prezzo pubblicato e viene addebitato su quella carta, a meno che tu non lo annulli prima. Te lo ricorderemo {primero} e {ultimo} giorni prima. Puoi annullarlo quando vuoi dalla tua pagina Account e, se lo annulli prima che passino i 12 mesi, non paghi nulla.",
    yaPagan: "La tua organizzazione ha già un piano a pagamento? Allora questo link non può avviare l’anno gratuito: scrivi a support@bivelio.com e concordiamo con te quando inizia.",
    soporte: "Domande? Scrivi a support@bivelio.com.",
    ignorar: "Se non aspettavi questa email, ignorala: non succederà niente.",
  },
  nl: {
    asunto: "Je gratis jaar UnTwice Cloud Team",
    preencabezado: "Je persoonlijke link om 12 maanden Cloud Team gratis te activeren.",
    titulo: "Je gratis jaar UnTwice Cloud Team",
    cuerpo: "<b>{empresa}</b> doet mee aan UnTwice for Startups: 12 maanden Cloud Team met {asientos} seats, gratis. Vandaag betaal je € 0.",
    pasosTitulo: "Zo activeer je het, stap voor stap:",
    pasos: [
      "Klik op de knop hieronder.",
      "Log in bij UnTwice, of maak je account aan, met precies dit e-mailadres. Vragen we je om het te bevestigen, open dan de bevestigingsmail en open daarna deze link opnieuw.",
      "Klik op je accountpagina op de knop om je gratis Team-jaar te activeren. Heeft je bedrijf al een organisatie in UnTwice, dan kan alleen de eigenaar dat doen.",
      "Vul op de pagina van Stripe je factuuradres en een debit- of creditcard in om je bedrijf te verifiëren. Vandaag betaal je € 0.",
      "Klaar: Team is 12 maanden actief.",
    ],
    boton: "Mijn gratis jaar activeren",
    caduca: "De link is persoonlijk voor dit e-mailadres, werkt één keer en verloopt over {dias} dagen.",
    fin: "Eén gratis jaar per bedrijf. Na 12 maanden wordt het jaarabonnement Team automatisch verlengd tegen de gepubliceerde prijs en van die kaart afgeschreven, tenzij je eerder opzegt. We herinneren je er {primero} en {ultimo} dagen van tevoren aan. Je kunt op elk moment opzeggen via je accountpagina, en zeg je op voordat de 12 maanden voorbij zijn, dan betaal je niets.",
    yaPagan: "Heeft je organisatie al een betaald abonnement? Dan kan deze link het gratis jaar niet starten: mail naar support@bivelio.com, dan spreken we met je af wanneer het begint.",
    soporte: "Vragen? Schrijf naar support@bivelio.com.",
    ignorar: "Verwachtte je deze e-mail niet? Negeer hem dan: er gebeurt niets.",
  },
  pl: {
    asunto: "Twój darmowy rok UnTwice Cloud Team",
    preencabezado: "Twój osobisty link do aktywacji 12 miesięcy Cloud Team za darmo.",
    titulo: "Twój darmowy rok UnTwice Cloud Team",
    cuerpo: "<b>{empresa}</b> dołącza do UnTwice for Startups: 12 miesięcy Cloud Team z {asientos} stanowiskami, za darmo. Dziś płacisz 0 €.",
    pasosTitulo: "Jak go aktywować, krok po kroku:",
    pasos: [
      "Kliknij przycisk poniżej.",
      "Zaloguj się do UnTwice albo załóż konto na ten sam adres e-mail. Jeśli poprosimy Cię o jego potwierdzenie, otwórz e-mail z potwierdzeniem, a potem ponownie otwórz ten link.",
      "Na stronie Konto kliknij przycisk, aby aktywować darmowy rok Team. Jeśli Twoja firma ma już organizację w UnTwice, może to zrobić tylko jej właściciel.",
      "Na stronie Stripe podaj adres rozliczeniowy oraz kartę debetową lub kredytową, aby zweryfikować firmę. Dziś płacisz 0 €.",
      "Gotowe: Team jest aktywny przez 12 miesięcy.",
    ],
    boton: "Aktywuj mój darmowy rok",
    caduca: "Link jest osobisty dla tego adresu, działa raz i wygasa za {dias} dni.",
    fin: "Jeden darmowy rok na firmę. Po 12 miesiącach roczny plan Team odnowi się automatycznie po opublikowanej cenie, a kwota zostanie pobrana z tej karty, chyba że wcześniej anulujesz plan. Przypomnimy Ci o tym {primero} i {ultimo} dni wcześniej. Możesz go anulować w każdej chwili na stronie Konto, a jeśli zrobisz to przed upływem 12 miesięcy, nic nie zapłacisz.",
    yaPagan: "Twoja organizacja ma już płatny plan? W takim razie ten link nie może rozpocząć darmowego roku: napisz na support@bivelio.com, a ustalimy z Tobą, kiedy się zacznie.",
    soporte: "Pytania? Napisz na support@bivelio.com.",
    ignorar: "Jeśli nie spodziewasz się tej wiadomości, zignoruj ją: nic się nie stanie.",
  },
  pt: {
    asunto: "O teu ano grátis de UnTwice Cloud Team",
    preencabezado: "O teu link pessoal para ativar 12 meses de Cloud Team grátis.",
    titulo: "O teu ano grátis de UnTwice Cloud Team",
    cuerpo: "<b>{empresa}</b> entra no UnTwice for Startups: 12 meses de Cloud Team com {asientos} lugares, grátis. Hoje pagas 0 €.",
    pasosTitulo: "Como o ativar, passo a passo:",
    pasos: [
      "Carrega no botão abaixo.",
      "Inicia sessão no UnTwice, ou cria a tua conta, com este mesmo endereço de e-mail. Se te pedirmos que o confirmes, abre o e-mail de confirmação e volta a abrir este link.",
      "Na tua página Conta, carrega no botão para ativar o teu ano grátis de Team. Se a tua empresa já tem uma organização no UnTwice, só quem tem o perfil de proprietário o pode fazer.",
      "Na página da Stripe, escreve o teu endereço de faturação e um cartão de débito ou de crédito para verificarmos a tua empresa. Hoje pagas 0 €.",
      "Já está: o Team fica ativo durante 12 meses.",
    ],
    boton: "Ativar o meu ano grátis",
    caduca: "O link é pessoal para este endereço, funciona uma vez e expira dentro de {dias} dias.",
    fin: "Um ano grátis por empresa. Ao fim de 12 meses, o plano Team anual renova-se automaticamente ao preço publicado e é cobrado nesse cartão, a não ser que o canceles antes. Vamos lembrar-te {primero} e {ultimo} dias antes. Podes cancelar quando quiseres na tua página Conta e, se cancelares antes de passarem os 12 meses, não pagas nada.",
    yaPagan: "A tua organização já tem um plano pago? Então este link não pode iniciar o ano grátis: escreve para support@bivelio.com e combinamos contigo quando começa.",
    soporte: "Dúvidas? Escreve para support@bivelio.com.",
    ignorar: "Se não estavas à espera deste e-mail, ignora-o: não vai acontecer nada.",
  },
  tr: {
    asunto: "UnTwice Cloud Team ile ücretsiz yılın",
    preencabezado: "12 ay ücretsiz Cloud Team'i etkinleştirmek için kişisel bağlantın.",
    titulo: "UnTwice Cloud Team ile ücretsiz yılın",
    cuerpo: "<b>{empresa}</b>, UnTwice for Startups programına katıldı: {asientos} koltuklu Cloud Team, 12 ay boyunca ücretsiz. Bugün 0 € ödersin.",
    pasosTitulo: "Adım adım nasıl etkinleştirilir:",
    pasos: [
      "Aşağıdaki düğmeye bas.",
      "Aynı e-posta adresiyle UnTwice'a giriş yap ya da hesabını oluştur. Adresi doğrulamanı istersek doğrulama e-postasını aç, ardından bu bağlantıyı yeniden aç.",
      "Hesap sayfanda ücretsiz Team yılını etkinleştirmek için düğmeye bas. Şirketinin UnTwice'ta zaten bir kuruluşu varsa bunu yalnızca kuruluşun sahibi yapabilir.",
      "Stripe sayfasında şirketini doğrulamak için fatura adresini ve bir banka kartı ya da kredi kartı gir. Bugün 0 € ödersin.",
      "Hepsi bu: Team 12 ay boyunca etkin.",
    ],
    boton: "Ücretsiz yılımı etkinleştir",
    caduca: "Bağlantı bu e-posta adresine özeldir, bir kez çalışır ve {dias} gün içinde geçerliliğini yitirir.",
    fin: "Şirket başına bir ücretsiz yıl. 12 ay sonra yıllık Team planı yayımlanan fiyatıyla otomatik olarak yenilenir ve daha önce iptal etmezsen ücret bu karttan alınır. Sana {primero} ve {ultimo} gün önce hatırlatacağız. Hesap sayfandan istediğin zaman iptal edebilirsin; 12 ay dolmadan iptal edersen hiçbir ücret ödemezsin.",
    yaPagan: "Kuruluşunun zaten ücretli bir planı mı var? O zaman bu bağlantı ücretsiz yılı başlatamaz: support@bivelio.com adresine yaz, ne zaman başlayacağını seninle birlikte belirleyelim.",
    soporte: "Sorun mu var? support@bivelio.com adresine yaz.",
    ignorar: "Bu e-postayı beklemiyorsan yok say: hiçbir şey olmaz.",
  },
  vi: {
    asunto: "Năm miễn phí UnTwice Cloud Team của bạn",
    preencabezado: "Liên kết cá nhân để kích hoạt 12 tháng Cloud Team miễn phí.",
    titulo: "Năm miễn phí UnTwice Cloud Team của bạn",
    cuerpo: "<b>{empresa}</b> đã tham gia UnTwice for Startups: 12 tháng Cloud Team với {asientos} ghế, miễn phí. Hôm nay bạn trả 0 €.",
    pasosTitulo: "Cách kích hoạt, từng bước:",
    pasos: [
      "Nhấn nút bên dưới.",
      "Đăng nhập UnTwice, hoặc tạo tài khoản, bằng chính địa chỉ email này. Nếu chúng tôi yêu cầu bạn xác nhận, hãy mở email xác nhận rồi mở lại liên kết này.",
      "Trên trang Tài khoản, nhấn nút để kích hoạt năm Team miễn phí. Nếu công ty bạn đã có tổ chức trên UnTwice, chỉ chủ sở hữu mới làm được việc này.",
      "Trên trang Stripe, nhập địa chỉ thanh toán và một thẻ ghi nợ hoặc thẻ tín dụng để xác minh công ty của bạn. Hôm nay bạn trả 0 €.",
      "Xong: Team hoạt động trong 12 tháng.",
    ],
    boton: "Kích hoạt năm miễn phí của tôi",
    caduca: "Liên kết này dành riêng cho địa chỉ email này, chỉ dùng được một lần và hết hạn sau {dias} ngày.",
    fin: "Mỗi công ty một năm miễn phí. Sau 12 tháng, gói Team theo năm sẽ tự động gia hạn theo giá đã công bố và được trừ vào thẻ đó, trừ khi bạn huỷ trước. Chúng tôi sẽ nhắc bạn {primero} ngày và {ultimo} ngày trước đó. Bạn có thể huỷ bất cứ lúc nào trong trang Tài khoản, và nếu huỷ trước khi hết 12 tháng, bạn không phải trả gì.",
    yaPagan: "Tổ chức của bạn đã có gói trả phí? Khi đó liên kết này không thể bắt đầu năm miễn phí: hãy viết cho support@bivelio.com và chúng tôi sẽ thống nhất với bạn thời điểm bắt đầu.",
    soporte: "Có câu hỏi? Hãy viết cho support@bivelio.com.",
    ignorar: "Nếu bạn không chờ đợi email này, hãy bỏ qua: sẽ không có gì xảy ra.",
  },
};
