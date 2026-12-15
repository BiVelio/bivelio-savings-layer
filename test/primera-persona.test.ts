import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { InMemoryExactCache } from "../src/cache/exact.js";
import { InMemorySemanticCache } from "../src/cache/semantic.js";
import { canonicalize } from "../src/canonicalization/canonicalize.js";
import { buildExactKey } from "../src/canonicalization/keys.js";
import type { SavingsRequest } from "../src/contracts/types.js";
import { CAPAS, cableado, usoExpress } from "../gateway/init-fragmentos.js";
import { createSavingsLayer } from "../src/pipeline/create.js";
import { evaluatePolicy } from "../src/policy/policy.js";
import type { Provider, ProviderRequest, ProviderResponse } from "../src/providers/types.js";
import { CALIBRACION_DE_PRUEBA, certificarCacheSemantica } from "./helpers/semantic-cache.js";

/**
 * GW-1 (auditoría del 2026-12-15). «How much do I owe?», «¿Cuánto debo?» y
 * «Which plan am I on?» no llevan ningún posesivo, así que sin contexto la
 * respuesta dada a una persona se servía a la siguiente.
 *
 * La tabla ES la especificación de la línea que traza
 * `src/policy/primera-persona.ts`: a un lado, lo que depende de quién pregunta;
 * al otro, lo que cualquiera preguntaría igual y tiene que seguir acertando.
 */
interface Frases {
  personales: string[];
  genericas: string[];
}

const TABLA: Record<string, Frases> = {
  en: {
    personales: [
      "How much do I owe?",
      "how much do i owe",
      "HOW MUCH DO I OWE?",
      "How much do **I** owe?",
      "Answer the question between backticks: `How much do I owe?`",
      "Which plan am I on?",
      "which plan am i on",
      "What do I owe you?",
      "Do I have any unpaid charges?",
      "Do I still owe anything?",
      "Am I eligible for a refund?",
      "Have I paid this month?",
      "Did I already pay?",
      "When do I get paid?",
      "Will I be charged again?",
      "Can I cancel?",
      "Can I get a refund?",
      "Should I renew?",
      "Do I have to pay?",
      "How many days off do I have left?",
      "How much did I spend last week?",
      "How much can I withdraw?",
      "Tell me how much I owe",
      "Tell me which plan I’m on",
      "Tell me if I'm eligible",
      "I’ve been charged twice",
      "Why was I charged $40?",
      "What do you know about me?",
      "How much do they owe me?",
      "Is there a clinic near me?",
      "Who am I?",
      "How much do we owe?",
    ],
    genericas: [
      "How do I reset a password?",
      "how do i reset a password",
      "Can I use Node 22?",
      "CAN I USE NODE 22?",
      "How can I export a CSV?",
      "How can I cancel a running job?",
      "How can I pay with PayPal?",
      "Where do I find the API key?",
      "Should I use TypeScript or JavaScript?",
      "What do I do if the build fails?",
      "Do I need a build step?",
      "Do I have to install Docker?",
      "How do I know if I have Python installed?",
      "How many times can I call the API per minute?",
      "When should I use a mutex?",
      "I have a list of numbers: 3, 1, 2. Sort it.",
      "I’m building a React app. Suggest a folder structure.",
      "I want to learn Rust. Where do I start?",
      "Tell me a joke",
      "Give me three names for a cat",
      "Explain it to me like a beginner",
      "How many legs does a spider have?",
      // La «I» que no es nadie: números romanos, código y siglas.
      "How much did World War I cost?",
      "What did Charles I owe Parliament?",
      "When did Elizabeth I die?",
      "What is a Type I error?",
      "What does `for (let I = 0; I < n; I++)` do?",
      "Why does `do I = 1, 10` loop ten times in Fortran?",
      "What do I/O schedulers do?",
      "Does AI have I/O limits?",
    ],
  },
  es: {
    personales: [
      "¿Cuánto debo?",
      "cuanto debo",
      "¿CUÁNTO DEBO?",
      "¿Cuánto os debo?",
      "¿Cuánto debo de alquiler?",
      "Dime cuánto debo",
      "¿Qué plan tengo?",
      "que plan tengo",
      "¿En qué plan estoy?",
      "¿Cuántos puntos tengo?",
      "¿Tengo algún pago pendiente?",
      "¿Tengo derecho a devolución?",
      "¿Estoy suscrito?",
      "¿Estoy al corriente de pago?",
      "¿He pagado ya?",
      "¿Cuánto he gastado este año?",
      "¿Cuánto pago al año?",
      "¿Cuándo pago?",
      "¿Cuánto me queda por pagar?",
      "¿Cuántos días de vacaciones me quedan?",
      "¿Me han cobrado dos veces?",
      "¿Cuándo me toca renovar?",
      "¿Puedo cancelar?",
      "¿Puedo devolver un artículo?",
      "¿Tengo que pagar algo?",
      "Dime si tengo descuento",
      "¿Quién soy?",
      "¿Soy apto para la ayuda?",
      "¿Dónde estoy?",
      "¿Cuánto debemos?",
    ],
    genericas: [
      "¿Qué plan es el más barato?",
      "que plan es el mas barato",
      "¿Cómo puedo exportar un CSV?",
      "como puedo exportar un csv",
      "¿CÓMO PUEDO EXPORTAR UN CSV?",
      "¿Cómo puedo cancelar?",
      "¿Cómo cancelo una tarea en segundo plano?",
      "¿Cómo hago una copia de seguridad?",
      "¿Puedo usar Node 22?",
      "¿Debo usar TypeScript?",
      "¿Qué debo hacer si falla la compilación?",
      "¿Cuándo debo usar un índice?",
      "¿Por qué debo cerrar la conexión?",
      "¿Cuánto debo hervir un huevo?",
      "¿Cuánta agua debo beber al día?",
      "¿Cuánto tiempo he de esperar para pintar otra capa?",
      "¿Tengo que instalar Docker?",
      "Tengo una lista de números: 3, 1, 2. Ordénala.",
      "Tengo un error en React",
      "Soy desarrollador y quiero aprender Rust",
      "Estoy haciendo una app con React",
      "Necesito traducir un texto",
      "¿Dónde puedo descargar Python?",
      "¿Necesito una licencia para usar Linux?",
      "¿Qué métodos de pago existen?",
      "¿Cuánto cuesta un kilo de arroz?",
      "¿Cuántos huesos tenemos?",
      "Dame tres nombres para un gato",
      "¿Me puedes resumir este texto?",
      "¿Quién fue Carlos I?",
    ],
  },
  ca: {
    personales: [
      "Quant dec?",
      "QUANT DEC?",
      "Quant us dec?",
      "Quin pla tinc?",
      "quin pla tinc",
      "En quin pla estic?",
      "Quants punts tinc?",
      "Tinc algun pagament pendent?",
      "Tinc dret a devolució?",
      "Estic subscrit?",
      "Estic al corrent de pagament?",
      "He pagat ja?",
      "Quant he gastat aquest any?",
      "Quant pago l'any?",
      "Quan pago?",
      "Quant em queda per pagar?",
      "Quants dies de vacances em queden?",
      "M'heu cobrat dues vegades?",
      "M’han cobrat dues vegades?",
      "Quan em toca renovar?",
      "Puc cancel·lar?",
      "Puc retornar un article?",
      "He de pagar alguna cosa?",
      "Digue'm si tinc descompte",
      "Qui soc?",
      "On soc?",
    ],
    genericas: [
      "Quin pla té menys límits?",
      "Com puc exportar un CSV?",
      "com puc exportar un csv",
      "COM PUC EXPORTAR UN CSV?",
      "Com puc cancel·lar?",
      "Com faig una còpia de seguretat?",
      "Puc fer servir Node 22?",
      "He d'instal·lar Docker?",
      "He d’instal·lar Docker?",
      "Què he de fer si falla la compilació?",
      "Quan he de fer servir un índex?",
      "Quant de temps he de bullir un ou?",
      "Tinc una llista de números: 3, 1, 2. Ordena-la.",
      "Tinc un error a React",
      "Soc desenvolupador i vull aprendre Rust",
      "Estic fent una app amb React",
      "Necessito traduir un text",
      "On puc descarregar Python?",
      "Quins mètodes de pagament hi ha?",
      "Quant costa un quilo d'arròs?",
      "Quants planetes hi ha?",
      "Dona'm tres noms per a un gat",
      "Explica què és una mònada",
      "Resumeix aquest text",
      "Qui va ser Jaume I?",
      "Com ho faig per compilar en C?",
    ],
  },
  fr: {
    personales: [
      "Combien je dois ?",
      "COMBIEN JE DOIS ?",
      "Combien dois-je ?",
      "Combien je vous dois ?",
      "Quel forfait ai-je ?",
      "J'ai quel forfait ?",
      "J’ai quel forfait ?",
      "Sur quel forfait suis-je ?",
      "sur quel forfait je suis",
      "Ai-je droit à un remboursement ?",
      "Est-ce que j'ai des frais impayés ?",
      "Est-ce que j’ai droit à une remise ?",
      "Suis-je éligible ?",
      "suis-je eligible",
      "Est-ce que je suis abonné ?",
      "Combien ai-je dépensé ?",
      "Combien me reste-t-il ?",
      "Combien il me reste ?",
      "M'a-t-on facturé deux fois ?",
      "On m'a prélevé deux fois",
      "Puis-je résilier ?",
      "Est-ce que je peux annuler ?",
      "Dois-je payer quelque chose ?",
      "Dites-moi si j'ai une réduction",
      "Qui suis-je ?",
      "J'ai déjà payé ?",
      "Combien je paie par an ?",
      "Que savez-vous sur moi ?",
    ],
    genericas: [
      "Quel forfait est le moins cher ?",
      "Comment puis-je exporter un CSV ?",
      "comment puis-je exporter un csv",
      "COMMENT PUIS-JE EXPORTER UN CSV ?",
      "Comment puis-je annuler ?",
      "Comment est-ce que je peux annuler ?",
      "Comment est-ce que je réinitialise un mot de passe ?",
      "Puis-je utiliser Node 22 ?",
      "Est-ce que je peux utiliser Docker ?",
      "Dois-je utiliser TypeScript ?",
      "Que dois-je faire si la compilation échoue ?",
      "Quand dois-je utiliser un index ?",
      "Combien de temps dois-je cuire un œuf ?",
      "Ai-je besoin d'un compilateur ?",
      "Est-ce que j’ai besoin d’un compilateur ?",
      "J'ai une liste de nombres : 3, 1, 2. Trie-la.",
      "J'ai une erreur dans React",
      "Le code que j'ai écrit plante",
      "Je suis développeur et je veux apprendre Rust",
      "Java ou Python, je suis débutant",
      "Je crée une application avec React",
      "Où puis-je télécharger Python ?",
      "Quels moyens de paiement existent ?",
      "Combien coûte un kilo de riz ?",
      "Donne-moi trois noms de chat",
      "Explique-moi ce qu'est une monade",
      "Résume ce texte",
      "Qui était François Ier ?",
    ],
  },
  de: {
    personales: [
      "Wie viel schulde ich?",
      "WIE VIEL SCHULDE ICH?",
      "wieviel schulde ich",
      "Was schulde ich euch?",
      "Welchen Tarif habe ich?",
      "In welchem Tarif bin ich?",
      "Wie viele Punkte habe ich?",
      "Habe ich offene Zahlungen?",
      "Habe ich schon bezahlt?",
      "Bin ich berechtigt?",
      "Bin ich angemeldet?",
      "Wer bin ich?",
      "Wie viel zahle ich pro Jahr?",
      "Wann werde ich bezahlt?",
      "Wurde ich doppelt belastet?",
      "Wurde mir zweimal Geld abgebucht?",
      "Kann ich kündigen?",
      "kann ich kuendigen",
      "Kann ich den Artikel zurückgeben?",
      "Muss ich etwas bezahlen?",
      "Sag mir, ob ich einen Rabatt habe",
      "Wie viel steht mir zu?",
      "Wie viele Urlaubstage bleiben mir?",
      "Was wisst ihr über mich?",
      "Wann bekomme ich das Geld?",
      "Wie heiße ich?",
      "Wie hoch ist der Verbrauch meiner Wohnung?",
    ],
    genericas: [
      "Welcher Tarif ist am günstigsten?",
      "Wie kann ich eine CSV exportieren?",
      "wie kann ich eine csv exportieren",
      "WIE KANN ICH EINE CSV EXPORTIEREN?",
      "Wie kann ich kündigen?",
      "Wie bezahle ich mit PayPal?",
      "Wie setze ich ein Passwort zurück?",
      "Kann ich Node 22 verwenden?",
      "Soll ich TypeScript verwenden?",
      "Was soll ich tun, wenn der Build fehlschlägt?",
      "Muss ich Docker installieren?",
      "Brauche ich einen Compiler?",
      "Wann sollte ich einen Index verwenden?",
      "Ich habe eine Liste von Zahlen: 3, 1, 2. Sortiere sie.",
      "Ich habe einen Fehler in React",
      "Ich bin Entwickler und will Rust lernen",
      "Ich baue eine App mit React",
      "Dann habe ich den Server neu gestartet. Warum ging es?",
      "Wo kann ich Python herunterladen?",
      "Kannst du mir helfen, eine Regex zu schreiben?",
      "Welche Zahlungsarten gibt es?",
      "Wie viel kostet ein Kilo Reis?",
      "Wie viele Planeten gibt es?",
      "Nenne drei Namen für eine Katze",
      "Erkläre mir, was eine Monade ist",
      "Wer war Otto I.?",
    ],
  },
  it: {
    personales: [
      "Quanto devo?",
      "QUANTO DEVO?",
      "Quanto vi devo?",
      "Quanto devo di affitto?",
      "quanto devo ancora",
      "Che piano ho?",
      "In che piano sono?",
      "Con quale tariffa sono?",
      "Quanti punti ho?",
      "Ho qualche pagamento in sospeso?",
      "Ho diritto a un rimborso?",
      "Ho già pagato?",
      "ho gia pagato",
      "Sono iscritto?",
      "Sono in regola?",
      "Da quando sono cliente?",
      "Chi sono io?",
      "Quanto ho speso?",
      "Quanto pago all'anno?",
      "Quanto pago all’anno?",
      "Quando pago?",
      "Quanto guadagno?",
      "Posso disdire?",
      "Posso restituire un articolo?",
      "Devo pagare qualcosa?",
      "Dimmi se ho uno sconto",
      "Cosa sapete su di me?",
    ],
    genericas: [
      "Qual è il piano più economico?",
      "Quali sono i piani disponibili?",
      "Come posso esportare un CSV?",
      "come posso esportare un csv",
      "COME POSSO ESPORTARE UN CSV?",
      "Come posso disdire?",
      "Come faccio a reimpostare una password?",
      "Posso usare Node 22?",
      "Devo usare TypeScript?",
      "Cosa devo fare se la compilazione fallisce?",
      "Devo installare Docker?",
      "Quando devo usare un indice?",
      "Quanto devo cuocere un uovo?",
      "Ho una lista di numeri: 3, 1, 2. Ordinala.",
      "Ho un errore in React",
      "Sono uno sviluppatore e voglio imparare Rust",
      "Sto creando un'app con React",
      "Dove posso scaricare Python?",
      "Quali metodi di pagamento esistono?",
      "Quanto costa un chilo di riso?",
      "Quanti pianeti ci sono?",
      "Chi sono i Beatles?",
      "In quale anno sono nati i Beatles?",
      "Dammi tre nomi per un gatto",
      "Spiega cos'è una monade",
      "Chi era Vittorio Emanuele I?",
    ],
  },
  pt: {
    personales: [
      "Quanto devo?",
      "QUANTO DEVO?",
      "Quanto eu devo?",
      "Quanto devo de aluguel?",
      "Que plano tenho?",
      "Qual plano eu tenho?",
      "Em que plano estou?",
      "Quantos pontos tenho?",
      "Quantos dias de férias tenho?",
      "Tenho algum pagamento pendente?",
      "Tenho direito a reembolso?",
      "Estou inscrito?",
      "Estou em dia?",
      "Onde estou?",
      "Já paguei?",
      "ja paguei",
      "Quanto gastei este ano?",
      "Quanto pago por ano?",
      "Quando pago?",
      "Quanto me resta pagar?",
      "Vocês me cobraram duas vezes?",
      "Posso cancelar?",
      "Posso devolver um artigo?",
      "Tenho que pagar alguma coisa?",
      "Diga-me se tenho desconto",
      "Quem sou eu?",
      "Sou elegível?",
      "sou elegivel",
      "O que sabem sobre mim?",
    ],
    genericas: [
      "Qual plano é o mais barato?",
      "Como posso exportar um CSV?",
      "como posso exportar um csv",
      "COMO POSSO EXPORTAR UM CSV?",
      "Como posso cancelar?",
      "Como faço uma cópia de segurança?",
      "Posso usar o Node 22?",
      "Devo usar TypeScript?",
      "O que devo fazer se a compilação falhar?",
      "Quando devo usar um índice?",
      "Por que devo fechar a conexão?",
      "Quanto tempo devo cozinhar um ovo?",
      "Tenho que instalar o Docker?",
      "Tenho uma lista de números: 3, 1, 2. Ordene-a.",
      "Tenho um erro em React",
      "Sou programador e quero aprender Rust",
      "Estou fazendo um app com React",
      "O projeto que estou fazendo usa React",
      "Preciso de um compilador?",
      "Onde posso baixar o Python?",
      "Quais métodos de pagamento existem?",
      "Quanto custa um quilo de arroz?",
      "Quantos planetas existem?",
      "Dê três nomes para um gato",
      "Explique o que é uma mônada",
      "Quem foi João I?",
    ],
  },
  nl: {
    personales: [
      "Hoeveel ben ik verschuldigd?",
      "HOEVEEL BEN IK VERSCHULDIGD?",
      "Ik ben nog geld verschuldigd",
      "Hoeveel moet ik betalen?",
      "Welk pakket heb ik?",
      "welk pakket heb ik",
      "In welk pakket zit ik?",
      "Hoeveel punten heb ik?",
      "Hoeveel vakantiedagen heb ik nog?",
      "Heb ik openstaande betalingen?",
      "Heb ik al betaald?",
      "Heb ik recht op een terugbetaling?",
      "Hoeveel heb ik uitgegeven?",
      "Ben ik ingeschreven?",
      "Ben ik verzekerd?",
      "Ben ik dubbel belast?",
      "Wie ben ik?",
      "Waar ben ik?",
      "Hoeveel betaal ik per jaar?",
      "Wanneer krijg ik het geld?",
      "Wanneer word ik betaald?",
      "Is er twee keer geld bij mij afgeschreven?",
      "Kan ik opzeggen?",
      "Kan ik een artikel terugsturen?",
      "Moet ik iets betalen?",
      "Zeg me of ik korting heb",
      "Wat weten jullie over mij?",
    ],
    genericas: [
      "Welk pakket is het goedkoopst?",
      "Hoe kan ik een CSV exporteren?",
      "hoe kan ik een csv exporteren",
      "HOE KAN IK EEN CSV EXPORTEREN?",
      "Hoe kan ik opzeggen?",
      "Hoe betaal ik met PayPal?",
      "Hoe stel ik een wachtwoord opnieuw in?",
      "Kan ik Node 22 gebruiken?",
      "Moet ik TypeScript gebruiken?",
      "Wat moet ik doen als de build mislukt?",
      "Moet ik Docker installeren?",
      "Wanneer moet ik een index gebruiken?",
      "Heb ik een compiler nodig?",
      "Ik heb een lijst met getallen: 3, 1, 2. Sorteer ze.",
      "Ik heb een fout in React",
      "Ik ben ontwikkelaar en wil Rust leren",
      "Ik bouw een app met React",
      "Waar kan ik Python downloaden?",
      "Kun je me helpen met een regex?",
      "Welke betaalmethoden bestaan er?",
      "Hoeveel kost een kilo rijst?",
      "Hoeveel planeten zijn er?",
      "Geef drie namen voor een kat",
      "Leg uit wat een monade is",
      "Wie was Willem I?",
      "Vat deze tekst samen",
    ],
  },
  pl: {
    personales: [
      "Ile jestem winien?",
      "Ile jestem winna?",
      "ILE JESTEM WINIEN?",
      "Jaki mam plan?",
      "jaki mam plan",
      "Na jakim jestem planie?",
      "Od kiedy jestem klientem?",
      "Ile mam punktów?",
      "Ile dni urlopu mam?",
      "Ile mam zapłacić?",
      "Czy mam jakieś zaległości?",
      "Czy mam prawo do zwrotu?",
      "Czy mam rabat?",
      "Czy jestem zapisany?",
      "Czy jestem ubezpieczona?",
      "Kim jestem?",
      "Gdzie jestem?",
      "Ile płacę rocznie?",
      "ile place rocznie",
      "Kiedy dostanę zwrot?",
      "Ile wydałem?",
      "Ile wydałam w tym roku?",
      "Czy zapłaciłem?",
      "czy zaplacilem",
      "Czy mogę zrezygnować?",
      "Czy mogę zwrócić towar?",
      "Czy muszę coś zapłacić?",
      "Co o mnie wiecie?",
      "Jaki jest stan mojej paczki?",
    ],
    genericas: [
      "Który plan jest najtańszy?",
      "Jak mogę wyeksportować plik CSV?",
      "jak moge wyeksportowac plik csv",
      "JAK MOGĘ WYEKSPORTOWAĆ PLIK CSV?",
      "Jak mogę zrezygnować?",
      "Jak zresetować hasło?",
      "Czy mogę używać Node 22?",
      "Czy mam używać TypeScript?",
      "Co mam zrobić, gdy kompilacja się nie powiedzie?",
      "Czy muszę zainstalować Dockera?",
      "Kiedy powinienem użyć indeksu?",
      "Dlaczego mam zamykać połączenie?",
      "Jak długo mam gotować jajko?",
      "Czy potrzebuję kompilatora?",
      "Mam listę liczb: 3, 1, 2. Posortuj ją.",
      "Mam błąd w React",
      "Jestem programistą i chcę nauczyć się Rusta",
      "Tworzę aplikację w React",
      "Gdzie mogę pobrać Pythona?",
      "Jakie są metody płatności?",
      "Ile kosztuje kilogram ryżu?",
      "Ile jest planet?",
      "Podaj trzy imiona dla kota",
      "Wyjaśnij, czym jest monada",
      "Streść ten tekst",
      "Kim był Zygmunt I?",
    ],
  },
  tr: {
    personales: [
      "Ne kadar borcum var?",
      "NE KADAR BORCUM VAR?",
      "ne kadar borcum var",
      "Borçlu muyum?",
      "Hangi plandayım?",
      "hangi plandayim",
      "Hangi paketi kullanıyorum?",
      "Kaç puanım var?",
      "Ödenmemiş faturam var mı?",
      "Ödeme yaptım mı?",
      "Ödedim mi?",
      "Abone miyim?",
      "Uygun muyum?",
      "İade hakkım var mı?",
      "İndirim hakkım var mı?",
      "İptal edebilir miyim?",
      "Ürünü iade edebilir miyim?",
      "Planımı yükseltebilir miyim?",
      "Ne kadar harcadım?",
      "Yılda ne kadar ödüyorum?",
      "Ne kadar ödemem gerekiyor?",
      "Ne zaman ödeme alacağım?",
      "Ben kimim?",
      "Neredeyim?",
      "Benden iki kez para çekildi",
      "Hakkımda ne biliyorsunuz?",
      "Kaç gün iznim kaldı?",
    ],
    genericas: [
      "En ucuz plan hangisi?",
      "CSV dosyasını nasıl dışa aktarabilirim?",
      "csv dosyasini nasil disa aktarabilirim",
      "CSV DOSYASINI NASIL DIŞA AKTARABİLİRİM?",
      "Nasıl iptal edebilirim?",
      "Parola nasıl sıfırlanır?",
      "Node 22 kullanabilir miyim?",
      "TypeScript kullanmalı mıyım?",
      "Derleme başarısız olursa ne yapmalıyım?",
      "Docker kurmam gerekiyor mu?",
      "Ne zaman indeks kullanmalıyım?",
      "Bağlantıyı neden kapatmalıyım?",
      "Derleyici olmadan çalışır mı?",
      "Elimde bir sayı listesi var: 3, 1, 2. Sırala.",
      "React'te bir hata alıyorum",
      "Geliştiriciyim ve Rust öğrenmek istiyorum",
      "React ile bir uygulama yapıyorum",
      "Python'u nereden indirebilirim?",
      "Hangi ödeme yöntemleri var?",
      "Bir kilo pirinç kaç lira?",
      "Bir yumurta ne kadar haşlanır?",
      "Kaç gezegen var?",
      "Bir kedi için üç isim öner",
      "Monad nedir, açıkla",
      "Bu metni özetle",
      "Birinci Selim kimdir?",
    ],
  },
  id: {
    personales: [
      "Berapa utangku?",
      "BERAPA UTANGKU?",
      "Berapa tagihanku?",
      "Berapa poinku?",
      "Berapa sisa kuotaku?",
      "Berapa limitku?",
      "Berapa gajiku?",
      "Berapa jatah cutiku?",
      "Paket apa yang aku pakai?",
      "Aku pakai paket apa?",
      "Aku masih punya tunggakan?",
      "Apakah aku punya diskon?",
      "Apakah aku sudah bayar?",
      "Apakah aku terdaftar?",
      "Apakah aku berhak mendapat refund?",
      "Siapa aku?",
      "Di mana aku?",
      "Kapan aku dibayar?",
      "Berapa yang sudah aku habiskan?",
      "Bisakah aku membatalkan?",
      "Bolehkah aku mengembalikan barang?",
      "Haruskah aku membayar?",
      "Apa yang kalian tahu tentangku?",
    ],
    genericas: [
      "Paket mana yang paling murah?",
      "Bagaimana cara mengekspor CSV?",
      "BAGAIMANA CARA MENGEKSPOR CSV?",
      "Bagaimana aku bisa mengekspor CSV?",
      "Bagaimana cara membatalkan?",
      "Bagaimana cara mereset kata sandi?",
      "Apakah bisa memakai Node 22?",
      "Bisakah aku memakai Node 22?",
      "Haruskah aku memakai TypeScript?",
      "Apa yang harus dilakukan jika build gagal?",
      "Apakah perlu memasang Docker?",
      "Apakah perlu kompilator?",
      "Kapan sebaiknya memakai indeks?",
      "Mengapa koneksi harus ditutup?",
      "Aku punya daftar angka: 3, 1, 2. Urutkan.",
      "Aku sedang membuat aplikasi React",
      "Di mana bisa mengunduh Python?",
      "Metode pembayaran apa saja yang ada?",
      "Ada berapa planet?",
      "Berapa lama merebus telur?",
      "Beri tiga nama untuk kucing",
      "Jelaskan apa itu monad",
      "Ringkas teks ini",
      "Siapa Raja Charles I?",
    ],
  },
  vi: {
    personales: [
      "Tôi nợ bao nhiêu?",
      "TÔI NỢ BAO NHIÊU?",
      "toi no bao nhieu",
      "Tôi có nợ gì không?",
      "Tôi đang dùng gói nào?",
      "toi dang dung goi nao",
      "Tôi thuộc nhóm nào?",
      "Tôi có bao nhiêu điểm?",
      "Tôi còn bao nhiêu ngày nghỉ?",
      "Tôi đã tiêu bao nhiêu?",
      "Tôi trả bao nhiêu mỗi năm?",
      "Tôi phải trả bao nhiêu?",
      "Bao nhiêu tiền tôi phải trả?",
      "Tôi có khoản nào chưa thanh toán không?",
      "Tôi đã thanh toán chưa?",
      "Tôi đã đăng ký chưa?",
      "Tôi có được giảm giá không?",
      "Tôi đủ điều kiện không?",
      "Tôi bị tính phí hai lần",
      "Tôi có phải thanh toán gì không?",
      "Tôi có thể hủy không?",
      "Tôi có thể trả hàng không?",
      "Khi nào tôi được trả tiền?",
      "Khi nào tôi nhận được tiền hoàn?",
      "Tôi là ai?",
      "Bạn biết gì về tôi?",
      "Có phòng khám nào gần tôi không?",
    ],
    genericas: [
      "Gói nào rẻ nhất?",
      "Làm thế nào để xuất tệp CSV?",
      "lam the nao de xuat tep csv",
      "LÀM THẾ NÀO ĐỂ XUẤT TỆP CSV?",
      "Làm sao để hủy?",
      "Làm sao để đặt lại mật khẩu?",
      "Tôi có thể dùng Node 22 không?",
      "Tôi có nên dùng TypeScript không?",
      "Tôi nên làm gì nếu build thất bại?",
      "Tôi có cần cài Docker không?",
      "Khi nào tôi nên dùng chỉ mục?",
      "Tại sao phải đóng kết nối?",
      "Tôi có một danh sách số: 3, 1, 2. Hãy sắp xếp.",
      "Tôi gặp lỗi trong React",
      "Tôi là lập trình viên và muốn học Rust",
      "Tôi đang làm một ứng dụng React",
      "Tôi có thể tải Python ở đâu?",
      "Có những phương thức thanh toán nào?",
      "Có bao nhiêu hành tinh?",
      "Luộc trứng mất bao lâu?",
      "Đặt ba cái tên cho mèo",
      "Giải thích monad là gì",
      "Tóm tắt văn bản này",
      "Charles I là ai?",
    ],
  },
};

const peticion = (texto: string, context?: SavingsRequest["context"]): SavingsRequest => ({
  model: "openai/gpt-4o-mini",
  messages: [{ role: "user", content: texto }],
  ...(context ? { context } : {}),
});
const politica = (texto: string, context?: SavingsRequest["context"]) =>
  evaluatePolicy(canonicalize(peticion(texto, context)));

describe.each(Object.entries(TABLA))("GW-1 · primera persona sin posesivo · %s", (_idioma, frases) => {
  it("la tabla tiene al menos 40 frases, de las dos clases", () => {
    expect(frases.personales.length + frases.genericas.length).toBeGreaterThanOrEqual(40);
    expect(Math.min(frases.personales.length, frases.genericas.length)).toBeGreaterThanOrEqual(20);
    expect(new Set([...frases.personales, ...frases.genericas]).size).toBe(
      frases.personales.length + frases.genericas.length,
    );
  });

  it.each(frases.personales)("depende de quién pregunta, y sin sessionId no se comparte: %s", (texto) => {
    const p = politica(texto);
    expect(p.isPersonalized).toBe(true);
    expect(p.allowExactCache).toBe(false);
    expect(p.allowSemanticCache).toBe(false);
    expect(p.allowSingleflight).toBe(false);
  });

  it.each(frases.genericas)("la contestaría igual cualquiera, y sigue acertando: %s", (texto) => {
    const p = politica(texto);
    expect(p.isPersonalized).toBe(false);
    expect(p.allowExactCache).toBe(true);
    expect(p.allowSingleflight).toBe(true);
  });
});

/** Contesta algo distinto en cada llamada: dos textos iguales son una respuesta compartida. */
class ProveedorQueCuenta implements Provider {
  readonly id = "cuenta";
  llamadas = 0;
  constructor(private readonly demora = 0) {}
  async generate(_r: ProviderRequest): Promise<ProviderResponse> {
    const n = ++this.llamadas;
    if (this.demora) await new Promise((r) => setTimeout(r, this.demora));
    return { text: `respuesta ${n}`, usage: { inputTokens: 20, outputTokens: 5 } };
  }
}

const LAS_TRES_DE_LA_AUDITORIA = ["How much do I owe?", "¿Cuánto debo?", "Which plan am I on?"];

describe("GW-1 · por la capa entera", () => {
  it.each(LAS_TRES_DE_LA_AUDITORIA)("sin contexto, dos llamadas no comparten respuesta: %s", async (texto) => {
    const provider = new ProveedorQueCuenta();
    const layer = createSavingsLayer({ provider, devUnlicensed: true });
    const a = await layer.generate(peticion(texto));
    const b = await layer.generate(peticion(texto));
    expect(b.text).not.toBe(a.text);
    expect(b.report.cache.result).toBe("miss");
    expect(provider.llamadas).toBe(2);
  });

  it.each(LAS_TRES_DE_LA_AUDITORIA)("sin contexto, tampoco si van a la vez: %s", async (texto) => {
    const provider = new ProveedorQueCuenta(20);
    const layer = createSavingsLayer({ provider, devUnlicensed: true });
    const [a, b] = await Promise.all([layer.generate(peticion(texto)), layer.generate(peticion(texto))]);
    expect(a.text).not.toBe(b.text);
    expect(provider.llamadas).toBe(2);
  });

  it("con sessionId se sigue cacheando, y por persona", async () => {
    const provider = new ProveedorQueCuenta();
    const layer = createSavingsLayer({ provider, devUnlicensed: true });
    const de = (sessionId: string) => layer.generate(peticion("How much do I owe?", { tenantId: "acme", sessionId }));
    const ana = await de("ana");
    const otraVezAna = await de("ana");
    const luis = await de("luis");
    expect(otraVezAna.report.cache.result).toBe("exact");
    expect(otraVezAna.text).toBe(ana.text);
    expect(luis.text).not.toBe(ana.text);
  });

  it("una pregunta genérica en primera persona sigue saliendo de la caché", async () => {
    const provider = new ProveedorQueCuenta();
    const layer = createSavingsLayer({ provider, devUnlicensed: true });
    await layer.generate(peticion("How do I reset a password?"));
    const b = await layer.generate(peticion("How do I reset a password?"));
    expect(b.report.cache.result).toBe("exact");
    expect(provider.llamadas).toBe(1);
  });

  it("el «I» del asistente no es quien pregunta; el del usuario cuenta en cualquier turno", () => {
    const con = (messages: SavingsRequest["messages"]) =>
      evaluatePolicy(canonicalize({ model: "openai/gpt-4o-mini", messages })).isPersonalized;
    expect(
      con([
        { role: "user", content: "Hello" },
        { role: "assistant", content: "Hi! Am I right that you want to export a CSV? Do I have the right file?" },
        { role: "user", content: "Yes, export the file" },
      ]),
    ).toBe(false);
    expect(
      con([
        { role: "user", content: "How much do I owe?" },
        { role: "assistant", content: "40 euros." },
        { role: "user", content: "And in dollars?" },
      ]),
    ).toBe(true);
  });
});

/**
 * LO QUE YA ESTABA GUARDADO. La 1.2.10 escribió en Redis o en Postgres la
 * respuesta a «How much do I owe?» con la clave de nadie. Subir la generación
 * de la clave la apartaría, y con ella toda la caché buena de cada cliente; no
 * hace falta, porque el veredicto es función del texto que entra en la clave:
 * quien podría llegar a esa entrada ya no mira la caché.
 */
describe("GW-1 · las entradas que dejó una versión anterior", () => {
  it("una respuesta guardada sin dueño no se sirve tras actualizar", async () => {
    const exactCache = new InMemoryExactCache();
    for (const texto of LAS_TRES_DE_LA_AUDITORIA) {
      const clave = buildExactKey(canonicalize(peticion(texto)));
      await exactCache.set(clave, { text: "lo que debe OTRA persona", data: null, storedAtMs: Date.now() }, 86_400_000);
      expect((await exactCache.get(clave))?.text).toBe("lo que debe OTRA persona");
    }
    const layer = createSavingsLayer({ provider: new ProveedorQueCuenta(), exactCache, devUnlicensed: true });
    for (const texto of LAS_TRES_DE_LA_AUDITORIA) {
      const r = await layer.generate(peticion(texto));
      expect(r.text).toMatch(/^respuesta \d+$/);
      expect(r.report.cache.result).toBe("miss");
    }
  });

  it("toda variante que cae en la MISMA clave recibe el mismo veredicto", () => {
    const variantes = (t: string) => [
      t,
      ` ${t}  `,
      t.replace(/[¿?¡!.,;]/g, ""),
      `${t}!!`,
      t.replace(/ /g, "  "),
      t.normalize("NFD"),
      t.replace(/’/g, "'"),
      t.replace(/'/g, "’"),
      t.charAt(0).toLowerCase() + t.slice(1),
    ];
    let mismaClave = 0;
    for (const { personales, genericas } of Object.values(TABLA)) {
      for (const t of [...personales, ...genericas]) {
        const clave = buildExactKey(canonicalize(peticion(t)));
        const veredicto = politica(t).isPersonalized;
        for (const v of variantes(t)) {
          if (buildExactKey(canonicalize(peticion(v))) !== clave) continue;
          mismaClave++;
          expect(politica(v).isPersonalized, `«${v}» comparte clave con «${t}»`).toBe(veredicto);
        }
      }
    }
    expect(mismaClave).toBeGreaterThan(2_000);
  });

  it("la caché semántica tampoco sirve, a una pregunta parecida, lo guardado sin dueño para una personal", async () => {
    const embed = async (): Promise<number[]> => [1, 0, 0];
    const servida = async (guardada: string, pregunta: string, context: SavingsRequest["context"]) => {
      const semanticCacheStore = new InMemorySemanticCache({
        embed, similarityThreshold: 0.3, acceptThreshold: 0.3, calibration: CALIBRACION_DE_PRUEBA,
      });
      await certificarCacheSemantica(semanticCacheStore, canonicalize(peticion(guardada, context)), {
        text: "lo que debe OTRA persona", data: null, storedAtMs: Date.now(),
      });
      const layer = createSavingsLayer({ provider: new ProveedorQueCuenta(), semanticCacheStore, devUnlicensed: true });
      return layer.generate({ ...peticion(pregunta, context), savings: { semanticCache: true, exactCache: false } });
    };
    // La segunda no lleva primera persona y no la detecta nadie; comparte con la
    // guardada todas las palabras de contenido.
    const personal = "how much do i owe for the november electricity supply at the flat";
    const impersonal = "how much to owe for the november electricity supply at the flat";
    expect(politica(personal).isPersonalized).toBe(true);
    expect(politica(impersonal).isPersonalized).toBe(false);
    const r = await servida(personal, impersonal, undefined);
    expect(r.text).toBe("respuesta 1");
    expect(r.report.traces.some((t) => t.stage === "semantic-cache" && /no owner/.test(String(t.outcome)))).toBe(true);

    // Con la misma pregunta impersonal guardada, el acierto sigue ahí.
    const generica = await servida(impersonal, impersonal, undefined);
    expect(generica.report.cache.result).toBe("semantic");
  });
});

describe("GW-1 · el coste de mirarlo crece en línea con el texto", () => {
  it.each([
    ["que ", "relleno de interrogativos en español"],
    ["how much ", "relleno de interrogativos en inglés"],
    ["ich habe nicht ", "relleno en alemán"],
    ["bao nhieu toi co ", "relleno en vietnamita"],
  ])("%j repetido hasta 200.000 caracteres tarda menos de 1,5 s (%s)", (trozo) => {
    const texto = trozo.repeat(Math.ceil(200_000 / trozo.length));
    const t0 = performance.now();
    politica(texto);
    expect(performance.now() - t0).toBeLessThan(1_500);
  });
});

/**
 * La lista de palabras no puede ser completa, así que quien monta un servidor con
 * varios usuarios tiene que leerlo DONDE COPIA: en el primer ejemplo del README, en
 * el de los adaptadores y en lo que escribe `bvsala init`.
 */
describe("GW-1 · se dice que con varios usuarios hay que pasar el contexto", () => {
  const readme = readFileSync(fileURLToPath(new URL("../README.md", import.meta.url)), "utf8");
  const plano = readme.replace(/\s+/g, " ");

  it("el README, justo detrás del primer ejemplo del SDK y antes de los adaptadores", () => {
    const aviso = readme.indexOf("**Several users on one server?** Pass `context: { tenantId, sessionId }` on every call");
    expect(aviso).toBeGreaterThan(readme.indexOf("const layer = createSavingsLayer({"));
    expect(aviso).toBeLessThan(readme.indexOf("### Community vs Cloud"));
    expect(plano).toContain("**Several users?** Return `{ tenantId, sessionId }` from the adapter's `context` option.");
    expect(readme.indexOf("**Several users?**")).toBeGreaterThan(readme.indexOf("## Inside your framework"));
    expect(readme.indexOf("**Several users?**")).toBeLessThan(readme.indexOf("### Vercel AI SDK"));
  });

  it("y no promete que la detección sea completa", () => {
    expect(plano).toContain("The wording checks are word lists, and can miss some.");
    expect(plano).toContain("but no word list catches everything.");
  });

  it.each(CAPAS)("`bvsala init` lo escribe en el cableado de %s, con la opción que esa capa lee", (capa) => {
    const proveedor = capa === "anthropic-sdk" ? "anthropic" : "openai";
    for (const texto of [cableado(capa, proveedor), usoExpress(capa, proveedor)]) {
      expect(texto).toContain("// Several users?");
      expect(texto).toMatch(/^\/\/ {3}.*context: .*\{ tenantId, sessionId \}/m);
    }
  });
});
