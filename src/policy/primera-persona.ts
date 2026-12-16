/**
 * PREGUNTAS PERSONALES SIN POSESIVO (auditoría del 2026-12-15, GW-1).
 *
 * `PERSONAL_MARKERS` (policy.ts) reconoce «my balance» o «mi factura», pero no
 * «How much do I owe?», «¿Cuánto debo?» ni «Which plan am I on?»: sin
 * `sessionId`, la respuesta dada a una persona se le servía a la siguiente que
 * preguntase lo mismo. Esto las reconoce en los mismos doce idiomas, y la
 * política las trata exactamente igual que a un posesivo.
 *
 * DÓNDE ESTÁ LA LÍNEA. La primera persona sola no decide: la usan tanto quien
 * pregunta por lo suyo como quien pide un manual. Decide de qué depende la
 * respuesta.
 *
 *   PERSONAL: la respuesta cambia según QUIÉN pregunta.
 *     1. Su estado: lo que es, tiene, debe, gasta, ha hecho o le va a pasar
 *        («do I owe», «am I on», «¿qué plan tengo?», «ai-je droit», «bin ich»).
 *     2. Un permiso o un deber sobre SU cuenta: cancelar, pagar, renovar,
 *        devolver («Can I cancel?», «¿tengo que pagar?»).
 *     3. Lo que otros le deben o le cobran («owe me», «me han cobrado»), lo que
 *        se sabe de ella («about me») o lo que tiene cerca («near me»).
 *   GENÉRICA: la contestaría igual cualquiera.
 *     1. Detrás de «cómo» o «dónde» como manual: «How do I reset a password?»,
 *        «¿Cómo puedo exportar un CSV?», «How can I cancel?».
 *     2. Poder, deber o necesitar con cualquier OTRO verbo: «Can I use Node
 *        22?», «¿Debo usar TypeScript?», «Do I need a build step?».
 *     3. Contar algo en primera persona: «I have a list of numbers…», «Tengo un
 *        array…». Lo contado viaja en la petición, y por tanto en la clave.
 *     4. La política de la casa, igual para todos: con qué se paga («Can I pay
 *        with PayPal?») o si se puede en cualquier momento («¿Puedo cancelar
 *        cuando quiera?»). Y el fallo técnico: «Why am I getting a 404?».
 *
 * EN LA DUDA, PERSONAL. Un falso positivo cuesta un acierto de caché: la
 * petición va al proveedor y se mide como siempre. Un falso negativo puede darle
 * a alguien la respuesta de otro. Por eso, donde la pregunta y la afirmación se
 * escriben igual («¿he pagado ya?», «he pagado ya»), cuentan las dos.
 *
 * LO QUE NO ES: una garantía. Son palabras, y siempre habrá formas de preguntar
 * por lo propio que no estén aquí («any refunds pending?», «is the parcel
 * late?»). El aislamiento de verdad es `context.tenantId` + `context.sessionId`,
 * que entran en la clave; esto reduce el daño de quien no los pasa.
 *
 * SOLO LOS TURNOS DE USUARIO: el «I» de un turno del asistente («I can help») es
 * el asistente, no quien pregunta.
 *
 * EL VEREDICTO ES FUNCIÓN DEL TEXTO DE LA CLAVE. Se mira `normalizeText`, nunca
 * el texto crudo: dos peticiones con la misma clave exacta reciben siempre el
 * mismo veredicto. De ahí que una entrada que una versión anterior guardó para
 * una pregunta así no se vuelva a leer nunca, sin subir la generación de la
 * clave (ver `GENERACION` en canonicalization/keys.ts). Es también la razón de
 * no usar los signos: «¿Tengo descuento?» y «Tengo descuento» son la misma clave.
 */

import { normalizar } from "../canonicalization/marcas.js";

/** Una palabra cualquiera, con sus apóstrofos y guiones («j'ai», «est-ce»). */
const P = "[\\p{L}\\p{N}'-]+";
/** Fin de la palabra, sin que siga un operador: «do I/O» y «i-95» no son «do I» ni «I». */
const FIN = "(?![\\p{L}\\p{N}_/=+-])";
/** Hasta `n` palabras intermedias, ninguna de ellas en `salvo`. */
const hasta = (n: number, salvo = ""): string => `(?: ${salvo ? `(?!(?:${salvo}) )` : ""}${P}){0,${n}}`;

// ─── Lo que cualquiera preguntaría igual, en los doce idiomas ───────────────
/** Medios de pago que no son de nadie. «Con los puntos» no está: hay que tenerlos. */
const MEDIO =
  "(?:paypal|(?:apple|google) pay|bizum|klarna|stripe|pix|sepa|ideal|blik|bitcoins?|[ck]r[iy]pto|visa|mastercard|amex|" +
  "cards?|creditcard|tar[jg]eta|cart(?:e|a|ao)|kart[au]|\\p{L}*karte|transfer\\p{L}*|virement|bonifico|ue?berweisung|lastschrift|overschrijving|chuyen khoan|" +
  "cash|efectivo|metalico|efectiu|especes|contanti|dinheiro|bar|tunai|tien mat|che(?:ck|que)|boleto)";
/**
 * Detrás de «puedo cancelar» o «puedo pagar»: la respuesta es la política de la
 * casa, no la cuenta de quien pregunta, salvo que otra cosa lo diga en las
 * veinticinco palabras siguientes. Con tope, y no «hasta el final»: aquí ya no
 * quedan puntos, y mirar hasta el final en cada «can I cancel» cuesta el cuadrado
 * del texto. Palabra es lo que va entre espacios, con sus signos: «crédito/débito»,
 * «(Visa)», «29,90€».
 */
const COMUN =
  `(?!(?!(?: [^ ]+){0,25} (?:lo que (?:me|nos|falta|queda|debo|debemos)|lo pendiente|el que (?:em|falta|queda)|quello che (?:mi|manca|resta)|o que (?:me|falta|resta)|ce qui reste|what's left|what i|el resto|la resta|il resto|o resto|o restante|le reste|(?:den|de) rest|reszte|the (?:rest|remaining|outstanding|balance|amount)|la deuda|el deute|il debito|a divida|(?:die|de) schuld|la dette|permanencia|fidelidade|permanenza|vincolo)\\b)(?:(?: ${P}){0,3} (?:at any (?:time|moment|point)|any ?time|whenever|en cualquier momento|cuando quiera|en qualsevol moment|quan vulgui|` +
  "a tout moment|n'importe quand|quand je (?:veux|voudrai)|jederzeit|in qualsiasi momento|quando voglio|(?:a|em) qualquer (?:momento|altura|hora)|quando (?:eu )?quiser|" +
  "op (?:elk|ieder)(?: gewenst)? moment|altijd(?= (?:opzeggen|annuleren))|w (?:dowolnym momencie|kazdej chwili)|kiedy chce|kapan (?:saja|pun)|bat (?:cu|ky|ki) (?:luc|khi) nao)(?![\\p{L}\\p{N}_])" +
  `| (?:bar|cash|contant|karta|gotowka|przelewem|blikiem|paypalem|tunai|bang the)\\b` +
  `| (?:${P} )?(?:with|by|via|using|in|con|por|mediante|en|amb|avec|par|mit|per|com|em|met|przez|dengan|pakai|lewat|bang|qua) (?:${P} ){0,2}${MEDIO}\\b))`;
/** Un fallo del programa: « a 404», « un error de red». No lo son «charged in error», «un cobro erróneo» ni «a payment error». */
const AVERIA =
  `(?: (?!(?:in|by|por|per|par|durch|door|charged|billed|paid|payment|billing|refund|invoice|pago|cobro|factura) )${P}){0,2} ` +
  "(?:(?:\\p{L}*error(?:e?s|[ei])?|erreurs?|erros?)(?![\\p{L}\\p{N}_]| (?:de|di|del|nel|no|en|dans)(?: (?:la|el|le|il|mon|mi))? ?(?:cobr|cargo|factur|fattur|fatur|pag(?!in|es?(?![\\p{L}]))|prelev|addebit|paiement))|[\\p{N}-]*\\p{L}*fehler(?!haft|\\p{L}* (?:in|bei|auf) (?:der|einer|meiner|die|dem) (?:abrechnung|rechnung|abbuchung|zahlung))\\p{L}*|[\\p{N}-]*fout(?!ie)\\p{L}*|b[lł](?:ad|ed(?!n))\\p{L}*|(?:excepti|excepc|excec|eccez)(?!\\p{L}*n[ae]l)\\p{L}+|timeouts?|fault|undefined|null|nan|cors|" +
  "(?<= (?:an?|un|une|um|ein\\p{L}*|een) )[45]\\p{N}\\p{N}(?! ?(?:eur|dol|usd|pound|[€$£]|(?:\\p{L}*charge|fee|fine|bill|payment|penalty|deduction|refund|tax|invoice)s?\\b)))";
/** «Why am I getting a 404?» es de cualquiera; «did I get an error in the exam?», sin el porqué, no. */
const fallo = (por: string, verbo = ""): string => `(?!(?<=${por})${verbo}${AVERIA})`;

// ─── en ─────────────────────────────────────────────────────────────────────
const EN_ADV = "(?: (?:still|currently|already|actually|really|even|also|just|now|ever|not|personally|usually))?";
const EN_FALLO = fallo("why \\p{L}+ i", `${EN_ADV}(?: keep)? (?:get(?:ting)?|got|gotten|see(?:ing)?|receiv(?:e|ing))`);
/** Lo que se hace con la cuenta propia: detrás de «can I», «should I», «do I have to»… */
const EN_CUENTA =
  "(?:cancel|unsubscribe|upgrade|downgrade|renew|withdraw|redeem|claim|pay|repay|afford|borrow|spend|retire|qualify|enrol|enroll|" +
  "opt out|reschedule|switch (?:to (?:the |a )?)?(?:plans?|tiers?|pro|premium|annual|yearly|monthly)|change plans?|" +
  "return (?:it|this|these|them|the|an? (?:item|order|product|purchase))|" +
  "get (?:an? |the |any |some |more )?(?:refund|discount|credit|credits|invoice|upgrade|reimburse|reimbursed|paid|compensation|loan|raise|bonus)|" +
  "be (?:charged|billed|refunded|reimbursed|paid|eligible|covered)|expect (?:the |a )?(?:delivery|refund|payment|package|parcel))";
/** Lo que se encarga, se paga o se abre a nombre de uno. */
const EN_COSAS =
  "(?:invoice|receipt|bill|payment|order|purchase|ticket|booking|reservation|refund|claim|charge|transaction|appointment|instal?lment|fee)s?";
/** «World War I», «Charles I»: ahí la I es un número, no quien pregunta. */
const EN_NO_ROMANO =
  "(?<!\\b(?:war|charles|henry|james|elizabeth|george|william|francis|frederick|napoleon|nicholas|alexander|peter|leopold|part|phase|type|chapter|volume|title|class|level|stage|schedule|division|act|book|section|grade) )";
const EN = [
  // 1. El verbo delante: «am I», «have I», «did I», «will I». «What am I doing wrong?» habla de lo que trae el mensaje.
  `(?:am|was|aren't|wasn't) i(?! (?:doing wrong|missing)\\b)${EN_FALLO}${FIN}`,
  `(?:have|had|did|haven't|hadn't|didn't) i(?= \\p{L})${EN_FALLO}`,
  `(?<!\\bhow )(?:will|won't) i(?= \\p{L})(?! (?:need|know|learn|have to|want|find|use)\\b)`,
  // «do I», salvo el manual («how/where do I») y los verbos con que se piden instrucciones.
  `(?<!\\b(?:how|where) )(?:do|don't) i(?= \\p{L})(?!${EN_ADV} (?:need|have to|got to|want|use|do|wait|put|write|add|install|run|call|import|declare|define|enter|type|click|create|make|build|set|configure|choose|select|pick|say|wear|cook|bake|boil|apply|convert|calculate|solve|fix|handle|tell|ask|know|learn|look for|start with|go about|begin)\\b)${EN_FALLO}`,
  "where do i (?:live|work|sit|stand|belong|report|rank)\\b",
  // 2. Poder o deber, solo sobre la cuenta.
  `(?<!\\b(?:how|where) )(?:can|can't|could|should|shouldn't|may|must|might|would) i${EN_ADV} ${EN_CUENTA}\\b${COMUN}`,
  `(?<!\\b(?:how|where) )do i${EN_ADV} (?:need|have) to ${EN_CUENTA}\\b${COMUN}`,
  "(?<!\\b(?:how|where) )(?:can|could|may) i withdraw (?:\\p{N}|all|some|money|cash|funds|the)",
  `(?<!\\b(?:how|where) )(?:can|could|may) i${EN_ADV} (?:see|view|check|access|download|get|have)(?: (?:the|all|any|those|past|last|previous|old|paid|unpaid)){0,3} ${EN_COSAS}\\b`,
  `(?:anything|what|whether|how much) i (?:need|have) to ${EN_CUENTA}\\b`,
  // 1 bis. La pregunta metida en otra frase: «tell me how much I owe», «the plan I'm on».
  `${EN_NO_ROMANO}i(?: still| already| currently)? (?:owe|owed)\\b`,
  `how (?:much|many)${hasta(3, "to|do|does|did|is|are|was|were|will|would|can|could|should|has|had|if|when|that")} i(?:'ve|'m|'ll)?(?= \\p{L})(?! (?:can|could|should|need|want|use|add|put|must|would|might|may|have to)\\b)`,
  `(?:plan|tier|package|subscription|team|group|shift|seat|role|policy|coverage|bracket|card|rate|rent|premium|(?:fee|bill|invoice|payment|instal?lment)s?)(?: that| which)? i(?:'m| am| have|'ve| pay)\\b`,
  "i(?:'m| am)(?: \\p{L}+)? (?:on|in|at) (?:which|what)\\b|i(?:'m| am)? (?:paying|pay|owe|have|spend|earn) (?:\\p{L}+ )?(?:how (?:much|many)|which|what (?:plan|tier|rate))\\b",
  // El relativo: «the package I ordered», «the invoices I haven't paid», «the ticket I opened». «The store I bought 3 apples at» es un acertijo.
  `(?:the|any|all|every|these|those|some)${hasta(4, "if|when|whenever|after|before|and|but|because|so|then|once|while|as|unless|since|how|should|can|could|would|will|must|may|might")} i(?:'ve|'d| have| had| haven't| hadn't| didn't)?(?: (?:not|never|just|already|recently|still))? (?:order(?:ed)?|bought|buy|purchased?|booked|paid|pay|rented|subscribed|signed up|applied)\\b(?! (?:an?|the|some|one|two|three|four|five|six|ten|\\p{N}+)\\b)`,
  `(?:${EN_COSAS}|parcel|package|request|case|application|complaint|deposit|transfer|shipment|delivery|dispute|return|loan|quote)s?(?: that| which)? i(?:'ve|'d| have| had| haven't| didn't)?(?: (?:not|never|just|already|recently))? (?:open(?:ed)?|sent|made|filed|raised|submitted|received?|requested|reserved|returned|cancell?ed|placed|got|scheduled|reported|missed)\\b`,
  "(?:owed|due|paid|ordered|booked|opened|purchased|requested) (?:by|from) me\\b",
  `(?<!\\bhow (?:to|do i|can i|could i|would i|should i) )(?:whether|(?:tell me|check|know|see|say|confirm|verify|find out|sure) if|confirm that|verify that) i(?:'m|'ve| am| was| have(?! to)| had| owe| qualify| paid| still| get| got)\\b`,
  "(?:who i am|who i'm|where i (?:live|work)|what i (?:owe|owed|earn|spend|spent|paid|pay|ordered|bought|have left))\\b",
  "i(?: was| got|'ve been| have been| am being|'m being) (?:over)?(?:charged|billed|invoiced|refunded|debited|reimbursed)\\b",
  "i(?:'m| am)(?: still| currently| not)? (?:eligible|entitled|enrolled|subscribed|insured|covered|owed)\\b",
  // 3. Lo que le deben o le cobran, lo que se sabe de ella, lo que tiene cerca.
  "(?:owes?|owed|owing|charges?|charged|charging|bills?|billed|billing|invoiced?|refund|refunded|reimbursed?|pays?|paid|debited) me\\b",
  "(?:about|near|around|close to|closest to|nearest to|assigned to|belongs? to|registered to|addressed to|shared with) me\\b",
  "(?:best|right|better|suitable|available|left|waiting|scheduled|anything|any \\p{L}+) for me\\b",
  // El plural, solo con dinero: «our» ya cuenta, y «why do we sneeze?» no es de nadie.
  "(?:do we|we) (?:still )?owe\\b",
  `do we(?: still)? have(?: ${P}){0,2} ${EN_COSAS}\\b`,
  "(?:have|did|are) we(?: already| still)? (?:paid|pay|spent|spend|ordered?|paying|subscribed|eligible|behind on|over (?:the |budget|quota))\\b",
  "how (?:much|many) (?:\\p{L}+ )?(?:do|did|have|are) we (?:pay|paying|paid|spend|spent|owe|get charged)\\b",
];

// ─── es ─────────────────────────────────────────────────────────────────────
/** Infinitivo, con o sin pronombre detrás: «debo usar», «debo instalarlo». Excluye los nombres que acaban igual. */
const ES_INF =
  "(?!(?:alquiler|ayer|taller|dolar|celular|hogar|lugar|mujer|par|mar|bar|azucar|militar|familiar)\\b)\\p{L}+(?:ar|er|ir)(?:me|te|se|nos|l[eoa]s?|sel[oa]s?)?\\b";
const ES_CUENTA =
  "(?:(?:cancelar|pagar|abonar|renovar|devolver|retirar|sacar|reclamar|canjear|gastar|aplazar|financiar|contratar|jubilar|deducir|desgravar|desistir|cobrar|ingresar|permitir)(?:me|se|l[eoa]s?|nos)?|" +
  "dar(?:me|nos)? de baja|cambiar(?:me)? (?:de|el|la) (?:plan|tarifa|tarifas|cita|reserva)|pedir (?:un |una |el |la )?(?:reembolso|devolucion|prestamo|aplazamiento|descuento|hipoteca|cita|dia|dias|baja|excedencia)|" +
  "solicitar (?:un |una |el |la )?(?:reembolso|devolucion|prestamo|ayuda|beca|subsidio|paro)|optar a|presentar la)";
const ES_PARTICIPIO =
  "(?:pagado|abonado|gastado|consumido|comprado|pedido|contratado|cobrado|recibido|reservado|devuelto|cancelado|renovado|ganado|ahorrado|ingresado|facturado|acumulado|trabajado|cotizado|agotado|superado|excedido)";
const ES_RELATIVO = "si|cuando|cuanto|como|porque|pero|y|aunque|entonces|donde|yo|no|ya|te|le|les|lo|se|me|solo|aqui";
const ES = [
  // 1. «Debo» de deuda; seguido de infinitivo es «tener que», y solo cuenta sobre la cuenta.
  `(?<!\\b(?:como|donde) )debo(?! (?:de )?(?:${P} )?${ES_INF})${FIN}`,
  `cuanto(?:s|a|as)? (?:os |te |le |les )?(?:debo|debemos)(?! (?:de )?${ES_INF})`,
  // «que tengo» suelto es un relativo («el código que tengo»): hace falta algo en medio.
  `(?:cuantos?|cuantas?|que|cual|cuales|cuando|desde cuando|hasta cuando|donde) (?!(?:${ES_RELATIVO}) )${P}${hasta(3, ES_RELATIVO)} tengo(?! que )${FIN}`,
  `(?:cuant[oa]s?|desde cuando|hasta cuando)(?: ya| aun| todavia)? tengo(?! que )${FIN}`,
  "tengo (?:seguro|garantia|abono|bono|plaza|turno|derecho|descuentos?|deudas?|saldo|credito|cobertura|permiso|acceso|vacaciones|puntos|contratad[oa]s?|pendientes?|(?:algo|alguna cosa|nada|todo) (?:pendiente|contratado|reservado|pagado|por pagar)|algun(?:a|os|as)? (?:deuda|descuento|credito|beneficio|cupon|contrato|cosa pendiente))\\b",
  `algo que (?:deba|tenga que) ${ES_CUENTA}\\b`,
  "(?<!\\bcomo (?:puedo )?)(?:dime|saber|comprobar|comprueba|mirar?|ver|confirma(?:r|me)?|verifica(?:r)?) si (?:ya |aun |todavia )?(?:tengo(?! que )|estoy|soy|debo(?! ))\\b",
  "(?:que|cual|en que|con que) (?:plan|tarifa|contrato|cuota|seguro|saldo)(?: \\p{L}+)? tenemos\\b",
  "(?:quien|de que \\p{L}+|a que \\p{L}+|desde cuando|que \\p{L}+) soy\\b",
  "soy (?:apt[oa]|elegible|beneficiari[oa]|moros[oa]|premium|client[ea]|soci[oa]|miembro|titular)\\b",
  `(?:en que|en cual|que|desde cuando|hasta cuando|por que) (?!(?:${ES_RELATIVO}) )${P}${hasta(2, ES_RELATIVO)} estoy\\b`,
  `(?:donde|por que|desde cuando|hasta cuando) estoy(?! (?:recibiendo|obteniendo|viendo|teniendo)${AVERIA})\\b`,
  "estoy (?:aun |todavia |ya |bien )?(?:suscrit|inscrit|apuntad|cubiert|asegurad|registrad|matriculad|autorizad|empadronad|al dia|al corriente|a tiempo|dad[oa] de alta|de alta|de baja|pagando|en (?:el |la )?(?:plan|lista|tarifa|periodo))\\p{L}*",
  `(?:cuant[oa]s?|cada cuanto|cuando|por que)(?: \\p{L}+)?(?<! (?:de|del|el|un|al|es|tu|su)) (?:pago|gasto|gano|cobro|consumo|ahorro|cotizo|tributo|renuevo|recibo(?!${AVERIA})|llevo|salgo|empiezo)(?! (?:tiene|hay|supone|genera|es|necesita|medio|de un|de una)\\b)${FIN}`,
  "(?:cuant[oa]s?|cuando)(?: \\p{L}+)?(?: ya)? (?:pague|gaste|compre|pedi|consumi|gane|ahorre|debia|tenia|recibi|cobre|contrate|renove)\\b",
  // «Que compre» también es subjuntivo («para que compre el cliente»): solo abriendo la frase, o detrás de aquello que se compró.
  "(?<!para )que (?:\\p{L}+ )?(?:pedi|consumi|elegi)\\b|(?:^|(?:dime|saber|sabes|recuerdame) )que (?:contrate|compre|pague|gaste|reserve|renove|devolvi)\\b",
  `(?:el|la|los|las|lo)(?: (?!(?:(?:client|usuari|person|empresa|gente|comprador|public|famili)\\p{L}*|para) )${P}){0,3} que (?:no |ya |os |te |le )?(?:compre|contrate|reserve|encargue|alquile|pague|renove)\\b`,
  `(?:he|hemos)(?: ya| aun| todavia)? ${ES_PARTICIPIO}\\b`,
  "cuant[oa]s?(?: \\p{L}+){0,3} (?:he|hemos) (?!de )\\p{L}+",
  "(?:a que|en que) \\p{L}+ pertenezco\\b|cumplo (?:los|las|con)\\b|a que hora (?:entro|salgo|empiezo|acabo|trabajo)\\b|en que (?:puesto|posicion|nivel|curso) voy\\b|donde (?:vivo|trabajo)\\b|como me llamo\\b|sigo (?:suscrit|pagando|teniendo|en el plan)\\p{L}*",
  // 2. Poder o deber, solo sobre la cuenta.
  `(?<!\\b(?:como|donde) )(?:puedo|podria|debo|deberia|debemos|podemos|tengo que|tenemos que|necesito)(?: ya| aun| todavia)? ${ES_CUENTA}\\b${COMUN}`,
  `(?:cuant[oa]s?|cuando)(?: \\p{L}+)? (?:(?:voy|vamos) a ${ES_CUENTA}|cobrare|pagare|recibire|ganare)\\b`,
  // 3. Lo que le cobran, le queda o le toca.
  "(?:me|nos) (?:han |habeis |has |ha |van a |vais a |vas a |va a )?(?:(?:cobr|pag|factur|reembols|devolv|devuel|abon|descont|descuent|renov|renuev|deneg|aprob|aprueb|caducad|expirad|agotad|bloquead)\\p{L}+|correspond(?:e|en|ia|ian|io|era)|concedid[oa]|concedieron)",
  "(?:me|nos) (?:debe|debes|deben|debeis|toca|tocan|quedan|faltan|falta por|caduca|vence|llega|llegara|queda(?! (?:claro|clara|una duda|la duda)\\b))\\b",
  "cuanto (?:me|nos) \\p{L}+",
  "cerca de (?:mi|aqui)\\b",
  "(?:mia|mios|mias|nuestros|nuestras)\\b",
];

// ─── ca ─────────────────────────────────────────────────────────────────────
const CA_CUENTA =
  "(?:cancellar|pagar|renovar|tornar|retornar|reclamar|bescanviar|gastar|jubilar-me|donar-me de baixa|canviar de (?:pla|tarifa)|demanar (?:un |el |una |la )?(?:reemborsament|devolucio|prestec|descompte|cita))";
const CA_RELATIVO = "si|quan|quant|com|perque|pero|i|on|jo|no|ja|hi|en|et|us|li|el|la|ho|nomes";
const CA = [
  `quant(?:s|a|es)?(?: ${P}){0,2} (?:dec|devem)\\b`,
  "dec (?:diners|res|alguna cosa|alguna factura)\\b",
  `(?:quants?|quantes|quanta|quins?|quina|quines|que|des de quan|fins quan|quan) (?!(?:${CA_RELATIVO}) )${P}${hasta(3, CA_RELATIVO)} tinc(?! que )${FIN}`,
  `quant(?: encara)? tinc${FIN}`,
  "tinc (?:asseguranca|garantia|abonament|placa|torn|dret|descomptes?|deutes?|saldo|credit|cobertura|acces|permis|vacances|punts|contracta\\p{L}+|pendents?|algun(?:a|s|es)? (?:deute|descompte|contracte|cosa pendent)|(?:res|alguna cosa) (?:pendent|contractat))\\b",
  // El passat perifràstic: «el paquet que vaig demanar», «què vaig contractar?».
  `(?:que|quant|quan|on|quin\\p{L}*)(?: ${P}){0,2} vaig (?:demanar|comprar|contractar|reservar|pagar|gastar|encarregar|llogar)\\b`,
  "(?:digue'm|saber|comprova(?:r)?|mirar?|veure|confirma(?:r|'m)?) si (?:ja |encara )?(?:tinc(?! que )|estic|soc|dec)\\b",
  "(?:qui|de quin \\p{L}+|a quina? \\p{L}+|des de quan|on) soc\\b",
  "soc (?:apte|apta|elegible|beneficiari|beneficiaria|client|clienta|soci|socia|membre|titular|moros|premium)\\b",
  `(?:en quina?|quina?|des de quan|fins quan|per que) (?!(?:${CA_RELATIVO}) )${P}${hasta(2, CA_RELATIVO)} estic\\b`,
  `(?:on|per que|des de quan) estic(?! (?:rebent|obtenint|veient|tenint)${AVERIA})\\b`,
  "estic (?:encara |ja )?(?:subscri|inscri|apunta|cobert|assegura|registra|matricula|al corrent|al dia|a temps|donada? d'alta|pagant|en el pla)\\p{L}*",
  `(?:quant|quants|quantes|cada quant|quan|per que)(?: \\p{L}+)?(?<! (?:de|del|el|un|al)) (?:pago|gasto|guanyo|cobro|consumeixo|estalvio|renovo|rebo(?!${AVERIA})|porto|cotitzo)${FIN}`,
  "(?:he|hem)(?: ja| encara)? (?:pagat|gastat|consumit|comprat|demanat|contractat|cobrat|rebut|reservat|retornat|cancellat|renovat|guanyat|estalviat|facturat|superat|exhaurit)\\b",
  "quant(?:s|a|es)?(?: \\p{L}+){0,3} (?:he|hem) (?!de |d')\\p{L}+",
  "segueixo (?:subscri|pagant|en el pla)\\p{L}*|(?:quant|quan) (?:cobrare|pagare|rebre)\\b|com em dic\\b|on (?:visc|treballo)\\b|compleixo (?:els|les|amb)\\b",
  `(?<!\\b(?:com|on) )(?:puc|podria|hauria de|he de|haig de|podem|hem de)(?: ja| encara)? ${CA_CUENTA}${COMUN}`,
  "(?:em|ens|m'|ens )(?: )?(?:heu |han |has |ha |hau )(?:cobrat|facturat|reemborsat|tornat|abonat|descomptat|renovat|denegat|aprovat|concedit)",
  "(?:em|ens) (?:cobr|factur|reembors|correspon|deu|toca|tocar|caduc|venc|queden|falten|queda(?! clar))\\p{L}*",
  "quant em \\p{L}+",
  "(?:meus|meves|nostra|nostres)\\b",
];

// ─── fr ─────────────────────────────────────────────────────────────────────
const FR_INF = "(?:pas |encore |bien |toujours )?\\p{L}+(?:er|ir|re|oir)\\b";
const FR_CUENTA =
  "(?:payer|regler|rembourser|resilier|annuler|renouveler|retourner|rendre|restituer|reclamer|deduire|toucher|depenser|me desabonner|me faire rembourser|partir (?:a la|en) retraite|changer (?:de |d')(?:forfait|formule|offre|plan|abonnement)|" +
  "(?:demander|obtenir|avoir) (?:un |une |le |la )?(?:remboursement|remise|reduction|rendez-vous|credit|pret|avance|facture)|beneficier)";
const FR_COSAS =
  "(?:facture|commande|paiement|echeance|mensualite|recu|dette|livraison|colis|reservation|remboursement|abonnement|amende|cotisation|notification|impot|prelevement|reclamation|ticket|" +
  "tarif|forfait|prix|montant|formule|offre|loyer|prime|assurance|frais)s?";
const FR = [
  `combien(?: ${P}){0,4} (?:dois-je|je (?:vous |te |leur |lui )?dois)(?! ${FR_INF})`,
  "(?:ce que |est-ce que )?je (?:vous|te|leur|lui) dois\\b",
  "(?:dois-je|est-ce que je dois|je dois) (?:encore |toujours )?(?:quelque chose|de l'argent)\\b",
  `(?<!\\b(?:comment|ou) )dois-je (?:encore |vraiment )?${FR_CUENTA}\\b${COMUN}`,
  `(?:n')?ai-je(?! (?:pas )?besoin\\b)${fallo("pourquoi ai-je")}${FIN}`,
  "suis-je\\b|paie-je\\b|paye-je\\b|etais-je\\b|serai-je\\b|aurai-je\\b|recevrai-je\\b",
  `(?:combien|est-ce que|quels?|quelles?|depuis quand|jusqu'a quand)(?: ${P}){0,4} j'ai(?! besoin\\b)${fallo("pourquoi est-ce que j'ai")}${FIN}`,
  "(?:dis-moi|dites-moi|savoir|verifier|verifie|verifiez|voir|confirmer) si (?:j'ai(?! besoin)|je suis|je dois)\\b",
  "j'ai (?:deja |encore |bien )?(?:droit|paye|regle|souscrit|resilie|un credit|des credits|un avoir|une dette|des dettes|un abonnement)\\b",
  `(?:est-ce que|quels?|quelles?|depuis quand)(?: ${P}){0,3} je suis\\b|(?:qui|ou) je suis\\b`,
  "j'ai (?:quels?|quelles?|combien)\\b",
  `(?:j'ai|nous avons|avons-nous) (?:(?:encore|toujours|deja) )?(?:des|une?|d'autres|quelques|plusieurs) ${FR_COSAS}\\b`,
  // «J'ai des échéances en retard», pero no «j'ai une liste de tâches en attente : …».
  `j'ai(?! (?:une?|le|la|les|deux|trois) )(?: ${P}){1,4} (?:impayee?s?|en attente|en retard|en suspens|non (?:lu|paye|regle)\\p{L}*|a (?:payer|regler|rendre))\\b`,
  "j'ai (?:le |la |l')(?:forfait|plan|abonnement|formule|offre|contrat)(?! d)\\b|j'ai ete (?:\\p{L}+ )?(?:debite|facture|preleve|rembourse)\\p{L}*",
  `quel(?:le)?s? ${FR_COSAS}(?: \\p{L}+)? (?:est-ce que )?je (?:paie|paye|regle)\\b|${FR_COSAS} que je (?:ne )?(?:paie|paye|regle)\\b|ce que je (?:paie|paye|gagne|depense)\\b`,
  "je (?:vous |te |leur |lui )?(?:dois|paie|paye|gagne|depense|touche) (?:\\p{L}+ )?combien\\b|je suis (?:\\p{L}+ )?(?:sur|a|dans|en) quel(?:le)?\\b",
  // El relativo: «le colis que j'ai commandé», «les factures que je n'ai pas payées».
  "qu(?:e |')(?:j'ai|je n'ai (?:pas|jamais))(?: (?:deja|encore))? (?:commande|achete|reserve|paye|regle|loue|souscrit|resilie)e?s?\\b",
  `(?:${FR_COSAS}|demande|dossier|plainte|virement|candidature|retour) que j'ai (?:\\p{L}+ )?(?:ouvert|envoye|fait|depose|cree|passe|soumis|annule|signale|recu)e?s?\\b`,
  "je suis (?:toujours |encore |bien |deja )?(?:abonnee?|inscrite?|eligible|cliente?|couverte?|assuree?|affiliee?|a jour|membre|adherente?)\\b",
  "combien(?: \\p{L}+){0,3} (?:est-ce que )?je (?!(?:peux|pourrais|veux|voudrais|dois|devrais|mets|met|ajoute|utilise)\\b)\\p{L}+",
  "(?:est-ce que|quand|quand est-ce que|pourquoi) je (?:paie|paye|recois(?!" + AVERIA + ")|touche|gagne|renouvelle|serai|vais etre|beneficie)\\b",
  "comment je m'appelle\\b|ou (?:j'habite|je travaille|je vis)\\b",
  `(?<!\\b(?:comment|ou)(?: est-ce que)? )(?:puis-je|je peux|pourrais-je|je pourrais)(?: encore| toujours| deja)? ${FR_CUENTA}\\b${COMUN}`,
  `(?<!\\b(?:comment|ou)(?: est-ce que)? )(?:puis-je|je peux|pourrais-je|je pourrais) (?:voir|consulter|telecharger)(?: (?:les|la|le|des|toutes|tous)){0,2} ${FR_COSAS}\\b`,
  "(?:m'a|m'ont|m'avez|m'as|m'aurait)(?:-t-on|-t-il|-vous)?(?: ete)? (?:factur|prelev|debit|rembours|accord|refus|attribu|comptabilis)\\p{L}*",
  "me (?:reste(?:nt)?|reste-t-il|reste-il|restera|doit|doivent|devez|dois-tu|facture|facturez|prelev\\p{L}*|rembours\\p{L}*|revient)\\b",
  "(?:sur|pres de|autour de|a propos de|au sujet de|concernant) moi\\b|pres d'ici\\b|chez moi\\b",
  "(?:le mien|la mienne|les miens|les miennes|le notre|la notre|les notres)\\b",
];

// ─── de ─────────────────────────────────────────────────────────────────────
/** Con el verbo delante también se AFIRMA: «jetzt habe ich…», «hier bin ich». Eso no pregunta. */
const DE_AFIRMA = "(?<!\\b(?:wie|jetzt|dann|hier|da|nun|also|leider|danach|dabei|dazu|dafur|bisher|gestern|deshalb|daher|aktuell) )";
const DE_CUENTA =
  "(?:ku(?:e)?ndigen|stornieren|zuru(?:e)?ck(?:geben|senden|schicken|zahlen|treten)|umtauschen|verla(?:e)?ngern|bezahlen|zahlen|nachzahlen|widerrufen|upgraden|downgraden|abheben|einlo(?:e)?sen|erstattet bekommen|leisten|in rente gehen|(?:den |das )?(?:tarif|vertrag|plan|abo) wechseln)";
const DE_FALLO = fallo("(?:warum|wieso|weshalb) \\p{L}+ ich");
const DE_COSAS = "(?:rechnung|zahlung|bestellung|beleg|quittung|buchung|abrechnung|lastschrift|mahnung|ticket|vertrag)(?:en|e|s)?";
const DE = [
  "(?:schulde|schulden|schuldete) (?:ich|wir)\\b|ich(?: \\p{L}+){0,3} schulde\\b",
  `${DE_AFIRMA}(?:habe|hab|hatte|bin|war|wurde|werde) ich${FIN}(?! (?:eine frage|ein problem)\\b)${DE_FALLO}`,
  `(?<!\\b(?:wie|wo) )(?:zahle|bezahle|verdiene|verbrauche|bekomme|erhalte|kriege|spare|besitze) ich${DE_FALLO}\\b`,
  `(?:ob|wie ?viele?|welche[nrsm]?|seit wann|wann|in welche[mrn])(?: ${P}){0,3} ich(?: ${P}){0,4} (?:habe|bin|zahle|bezahle|bekomme|verdiene)\\b`,
  "ich bin (?:noch |schon |bereits )?(?:kunde|kundin|mitglied|versichert|berechtigt|angemeldet|registriert|abonniert|abonnent)\\b",
  "ich habe (?:noch |schon |bereits )?(?:anspruch|bezahlt|gezahlt|geku(?:e)?ndigt|(?:offene|unbezahlte|uberfallige|ungelesene) \\p{L}+|etwas zu (?:be)?zahlen|schulden)\\b",
  `haben wir(?: ${P}){0,2} ${DE_COSAS}\\b`,
  "ich (?:zahle|bezahle|verdiene|bekomme|schulde|habe|bin)(?: \\p{L}+){0,2} (?:wie ?viele?|welche[nrsm]?)\\b",
  // El relativo: «das Paket, das ich bestellt habe», «das Ticket, das ich eröffnet habe».
  `(?:das|die|den|der|dem|was) ich(?: ${P}){0,3} (?:bestellt|gekauft|gebucht|bezahlt|gezahlt|gemietet|abonniert) (?:habe|hatte)\\b`,
  `(?:${DE_COSAS}|paket|anfrage|antrag|fall|beschwerde|reklamation|rue?ckgabe|lieferung|termin|bewerbung|ue?berweisung) (?:das|die|den|der) ich(?: ${P}){0,3} (?:eroe?ffnet|gesendet|geschickt|gestellt|eingereicht|beantragt|erstellt|gemacht|storniert|erhalten) (?:habe|hatte)\\b`,
  `(?<!\\b(?:wie|wo) )(?:kann|darf|koe?nnte) ich(?: ${P}){0,3} ${DE_COSAS}(?: \\p{L}+)? (?:(?:an|ein)?sehen|herunterladen|abrufen)\\b`,
  "(?:vertrag|tarif|plan|paket|abo|gebue?hr|beitrag|preis|betrag|miete|prae?mie)(?: \\p{L}+){1,2} ich (?:habe|nutze|zahle)\\b|hei(?:ß|ss)e ich\\b|(?:wohne|arbeite) ich\\b",
  `(?<!\\b(?:wie|wo) )(?:kann|darf|muss|soll|ko(?:e)?nnte|sollte|mu(?:e)?sste|ko(?:e)?nnen|mu(?:e)?ssen) (?:ich|wir)${COMUN}(?: ${P}){0,6} ${DE_CUENTA}\\b`,
  "(?:mir|uns)(?: \\p{L}+){0,3} (?:berechnet|abgebucht|abgezogen|erstattet|belastet|zugewiesen|zugeteilt|genehmigt|abgelehnt|zusteht|zustehen|bleibt|bleiben)\\b",
  "(?:steht|stehen|bleibt|bleiben|fehlt|fehlen|schuldet|schulden|schuldest|erstattet) (?:ihr |sie |man )?(?:mir|uns)\\b",
  "(?:u(?:e)?ber|bei|von|neben|um) mich\\b|in der na(?:e)?he von mir\\b",
  "(?:meiner|meines|meinen|unserer|unseres|unserem|unseren)\\b",
];

// ─── it ─────────────────────────────────────────────────────────────────────
/** «Devo» es a la vez italiano y portugués: detrás se aceptan los infinitivos de los dos («devo usare», «devo usar»). */
const DEVO_INF =
  "(?!(?:aluguer|celular|dolar|ontem|lugar|lar)\\b)\\p{L}+(?:(?:are|ere|ire|rre|arl[oaie]|erl[oaie]|irl[oaie]|arsi|ersi|irsi|armi|ermi|irmi)|(?:ar|er|ir|or)(?:-(?:me|se|lhe|l[oa]s?))?)\\b";
const IT_CUENTA =
  "(?:pagare|saldare|rinnovare|restituire|rendere|disdire|annullare|recedere|riscattare|spendere|prelevare|detrarre|permettermi|rateizzare|cambiare (?:piano|tariffa|abbonamento|offerta)|andare in pensione|" +
  "(?:chiedere|ottenere|avere) (?:un |uno |il |lo |la )?(?:rimborso|sconto|prestito|mutuo|anticipo|fattura))";
const IT_RELATIVO = "se|quando|quanto|come|perche|ma|e|io|non|gia|ne|lo|la|li|le|ci|vi|ti|si|dove";
const IT = [
  `(?<!\\b(?:come|dove) )devo(?! (?:${P} )?${DEVO_INF})${FIN}`,
  `quant[oaie] (?:vi |ti |le |gli )?(?:devo|dobbiamo)(?! ${DEVO_INF})`,
  `(?:quant[oaie]|che|quale|quali|da quando|fino a quando) (?!(?:${IT_RELATIVO}) )${P}${hasta(3, IT_RELATIVO)} ho${FIN}`,
  `quant[oaie](?: ne| ancora| gia)? ho${FIN}`,
  "ho (?:gia |ancora |mai )?(?:pagato|speso|ordinato|acquistato|sottoscritto|prenotato|guadagnato|consumato|superato|esaurito|disdetto|rinnovato|versato|risparmiato|maturato)\\b",
  "ho (?:ancora |gia )?(?:un'assicurazione|l'assicurazione|diritto|accesso|debiti|crediti|sconti|punti|arretrati|ferie|(?:qualche|un|uno|dei|degli|delle) (?:debit|credit|scont)[oi])\\b",
  "(?:che|cosa|quando|dove)(?: non)? ho (?:(?:gia|ancora|mai) )?(?:comprat|noleggiat|affittat|richiest)[oaie]\\b",
  "(?<!\\bcome (?:faccio a |posso )?)(?:dimmi|sapere|verifica(?:re)?|controlla(?:re)?|vedere|confermare) se (?:ho|sono|devo(?! ))\\b",
  `(?:in|su|con|a) (?:che|quale) (?:piano|tariffa|offerta|pacchetto|fascia|livello|categoria|lista|gruppo|turno|posizione|squadra) sono\\b`,
  "(?:quanto|quando) (?:paghero|ricevero|guadagnero|vengo (?:pagat|rimborsat)[oa])\\b|da quando sono\\b|chi sono io\\b|dove mi trovo\\b|come mi chiamo\\b|dove (?:abito|vivo|lavoro)\\b",
  "sono (?:ancora |gia )?(?:abbonat[oa]|iscritt[oa]|idone[oa]|cliente|copert[oa]|registrat[oa]|assicurat[oa]|in regola|soci[oa]|titolare)\\b",
  `(?:quant[oaie]|quando|ogni quanto|perche)(?: \\p{L}+)?(?<! (?:di|del|il|un|al)) (?:pago|spendo|guadagno|consumo|risparmio|prendo|ricevo(?!${AVERIA})|rinnovo|verso)(?! (?:di un|di una|ha|hanno)\\b)${FIN}`,
  `(?<!\\b(?:come|dove) )(?:posso|potrei|devo|dovrei|possiamo|dobbiamo)(?: ancora| gia)? ${IT_CUENTA}\\b${COMUN}`,
  "(?:su di|vicino a|intorno a|riguardo a) me\\b|qui vicino\\b",
  "(?:mie|nostri|nostre)\\b",
];

// ─── pt ─────────────────────────────────────────────────────────────────────
const PT_CUENTA =
  "(?:(?:cancelar|pagar|renovar|devolver|sacar|resgatar|trocar|parcelar|gastar|quitar|antecipar|deduzir|contratar)(?:-l[oa])?|me aposentar|aposentar-me|(?:mudar|trocar) de (?:plano|tarifa|pacote)|fazer (?:o |um )?upgrade|" +
  "(?:pedir|solicitar|receber|ter) (?:o |a |um |uma )?(?:reembolso|devolucao|estorno|desconto|emprestimo|adiantamento|ferias))";
const PT_RELATIVO = "se|quando|quanto|como|porque|mas|e|eu|nao|ja|lhe|te|me|o|a|os|as|onde|so";
const PT = [
  `(?<!\\b(?:como|onde) )devo(?! (?:${P} )?${DEVO_INF})${FIN}`,
  `quant[oa]s?(?: eu)?(?: ainda)?(?: lhes?| te| vos)? (?:devo|devemos)(?! ${DEVO_INF})`,
  `(?:quant[oa]s?|que|qual|quais|desde quando|ate quando|quando) (?!(?:${PT_RELATIVO}) )${P}${hasta(3, "se|quando|quanto|como|porque|mas|e|nao|onde")} tenho(?! (?:que|de) )${FIN}`,
  `quant[oa]s?(?: eu)?(?: ainda| ja)? tenho(?! (?:que|de) )${FIN}`,
  "tenho (?:ainda )?(?:seguro|garantia|direito|descontos?|dividas?|debitos?|saldo|creditos?|cobertura|acesso|permissao|consultas?|ferias|pontos|pendencias?|algum(?:a|as)? (?:divida|debito|pendencia|desconto|credito|consulta)|alguns (?:debitos|descontos|creditos)|algo contratado)\\b",
  "(?:fui|fomos|serei|estou sendo) (?:\\p{L}+ )?(?:cobrad|debitad|faturad|tarifad|reembolsad)[oa]s?\\b",
  // En portugués el pretérito no se confunde con el subjuntivo: «o pacote que comprei».
  `que (?:eu )?(?:(?:nao|ja|ainda nao) )?(?:comprei|encomendei|contratei|reservei|paguei|aluguei|assinei|adquiri)\\b`,
  "(?<!\\bcomo (?:posso |eu )?)(?:diga-me|diz-me|me diga|me diz|saber|verificar?|verifique|ver|confirmar?|confirme|checar) se (?:eu )?(?:ja |ainda )?(?:tenho(?! que)|estou|sou|devo(?! ))\\b",
  "(?:quem|desde quando|de que \\p{L}+|de qual \\p{L}+)(?: eu)? sou\\b",
  "sou (?:cliente|elegivel|assinante|socio|socia|membro|titular|beneficiari[oa]|inadimplente)\\b",
  `(?:em que|em qual|que|qual|desde quando|ate quando|por que) (?!(?:${PT_RELATIVO}) )${P}${hasta(2, "se|quando|quanto|como|porque|mas|e|nao|onde")} estou\\b`,
  `(?:onde|por que|porque|desde quando)(?: eu| e que)? estou(?! (?:recebendo|a receber|obtendo|vendo|tendo)${AVERIA})\\b`,
  "estou (?:ainda |ja )?(?:inscrit|cadastrad|cobert|segurad|matriculad|registad|registrad|autorizad|em dia|pagando|a pagar|devendo|no plano|no prazo|com o plano)\\p{L}*",
  `(?:quant[oa]s?|quando|por que)(?: \\p{L}+)?(?: eu)?(?<! (?:de|do|o|um|ao)) (?:pago|gasto|ganho|consumo|economizo|recebo(?!${AVERIA})|renovo|poupo)(?! (?:tem|de um|de uma)\\b)${FIN}`,
  "(?:ja |eu |quanto |quando |quanto eu )?(?:paguei|gastei)\\b|(?:quant[oa]s?|quando|o que)(?: \\p{L}+)?(?: eu)?(?: ja)? (?:comprei|pedi|consumi|recebi|ganhei|economizei|usei|contratei|devia|tinha)\\b",
  "como (?:eu )?me chamo\\b|onde (?:eu )?(?:moro|vivo|trabalho)\\b|cumpro (?:os|as|com)\\b",
  `(?<!\\b(?:como|onde) )(?:eu )?(?:posso|poderia|devo|deveria|tenho (?:que|de)|preciso(?: de)?|podemos|temos (?:que|de))(?: ja| ainda)? ${PT_CUENTA}\\b${COMUN}`,
  "(?:me|nos) (?:cobrou|cobraram|cobraste|cobram|cobrarao|reembols\\p{L}+|devem|deve|devolver\\p{L}+|restam?|faltam|resta|cabe|pertence|foi cobrad[oa]|foram cobrad[oa]s)\\b",
  "(?:resta|restam|falta|faltam|cobraram|cobrou|devem|deve|foi|foram)-me\\b",
  "(?:sobre|perto de|para|ao redor de) mim\\b",
  "(?:minhas|nossos|nossas)\\b",
];

// ─── es · ca · it · pt ──────────────────────────────────────────────────────
// Lo que las cuatro dicen con las mismas piezas: «¿tengo facturas pendientes?»,
// «tinc factures pendents?», «ho fatture da pagare?», «tenho faturas em aberto?».
/** Lo que se encarga, se paga o se abre a nombre de uno. */
const ROM_COSAS =
  "(?:(?:fa[ct]{1,2}ur|pedid|comand|encomend|ordin|[cq]uot|parcel|mensalidad|recib|rebut|bolet|bollett|pagament|carg|carrec|addebit|cobranc|acquist|reserv|cit|appuntament|entregu?|consegn|" +
  "envi|enviament|reembols|reemborsament|rimbors|abbonament|assinatur|incidenci|chamad|ti(?:ck|qu)et|mult|(?:em)?prest(?:am|ec|it|im)|plaz|scadenz|imp(?:ue|o)st|tass?|tax)(?:[oaie]s?|s)?|" +
  "ricevut[ae]|pag[oi]s?|compr[ae]s?|rat[ae]|contas|terminis?|letras|(?:devoluc|prestac|su[bs]?scripc|notific|prenotaz|segnalaz|spediz)\\p{L}+)";
const ROM_CONTRATO =
  "(?:pla(?:n|no)?|piano|seguro|(?:tarif|[cq]uot|contrat|contract|abon|abbonament|su[bs]?scripc|assinatur|asseguran|assicuraz|licen|offert)\\p{L}*)";
/** Lo que tiene un importe para cada cual. */
const ROM_TARIFA =
  `(?:${ROM_CONTRATO}|planes|plans|planos|piani|(?:cot|mensual|mensalidad|segur|servic|servei|serviz|prec|preu|prezz|import|com+is+i|alquiler|lloguer|affitt|alugue|imp(?:ue|o)st|inter[ei]s|prim|prem|tas|tax|paquet|pacot|pacchett|anuidad|jur|valor|canon)\\p{L}*)`;
const ROM_PAGO = "(?:pago|pagamos|paguem|paghiamo|(?:estoy|estic|estou|sto) paga\\p{L}+)";
/** «Com ho faig»: en catalán «ho» es un pronombre. */
const ROM_TENGO = "(?:tengo|tenemos|tinc|tenim|tenho|temos|(?<!\\b(?:com|on|qui) )ho|abbiamo)";
const ROMANCES = [
  `${ROM_TENGO} (?:(?:aun|todavia|ya|encara|ja|ainda|ancora|gia|mas|mes|mais|un[ao]?|uma?|qualche|dei|degli|delle|i|gli|l[aeo]s?|[ao]s|algu[nm]\\p{L}*|altr\\p{L}+|otr[oa]s?|outr[oa]s?) ){0,2}(?:${ROM_COSAS}|perm[ie]ss?(?:i|os|oes)|(?:mensajes|missatges|messaggi|mensagens|correos|tareas) (?:nuev|nou|nuov|nov)\\p{L}+)\\b`,
  // «Tengo tareas pendientes», pero no «tengo una lista de tareas pendientes: …».
  `${ROM_TENGO}(?! (?:un\\p{L}{0,2}|uma?s?|el|la|los|las|els|les|il|lo|i|gli|le|os?|as?) )(?: ${P}){1,3} (?:pendi?ent\\p{L}*|en (?:abierto|obert)|em (?:aberto|atraso)|in (?:sospeso|arretrato|scadenza)|(?:sin|sense|non|nao) (?:pag\\p{L}+|abonar|leer|llegir|lett[oaie]|lid[oa]s?|recoger|recollir|saldat[oaie])|` +
    "(?:que|por|para|per|a|da) (?:pagare?|abonar|saldare|versare|entregar|consegnare|recoger|recollir|ritirare|firmare?|signar|devolver|renovar|receber|vencer)|impag\\p{L}+|atrasad[oa]s?|endarreri\\p{L}+|arretrat[oaie]|vencid[oa]s?|vencu\\p{L}+|scadut[oaie])\\b",
  `${ROM_TENGO} (?:el |la |il |l'|o |a )${ROM_CONTRATO}(?! d[aeio]l? )\\b`,
  // «¿Tengo una deuda?», «¿tengo contrato?», «¿tengo permanencia?»; no «tengo un plan de pruebas» ni «una deuda técnica».
  `${ROM_TENGO} (?:(?:un[ao]?|uma?|algu[nm]\\p{L}*) )?(?:(?:deudas?|deutes?|debit[oi]|dividas?)(?! t[ei]cni)|permanencia|fidelidade|permanenza|penali[tz]\\p{L}+)\\b`,
  `${ROM_TENGO} (?:contrato|contracte|contratto|un contra\\p{L}+ (?:acti[vu]|attiv|ativ|vig|en vig)\\p{L}*|contra(?:to|cte|tto) d[ei] (?:perman|fidel)\\p{L}+|un (?:contracte|contratto|vincolo)$|(?:plan|pla|piano|plano|tarifa|tariffa) (?:premium|pro|basic\\p{L}*|gratuit\\p{L}*|plana|team))(?! d[aeio]l? )\\b`,
  // «¿Qué tarifa pago?», «la tarifa que pago»; no «qué servicios de pago hay».
  `(?:que|cual(?:es)?|quin(?:a|s|es)?|che|qua(?:l|le|li|is))(?: (?:es|son|e|sono|sao))? ${ROM_TARIFA}(?: (?!(?:de|del|di|do|da|al|a|con|amb|com|por|per|sin|un|es|e|tiene|te|tem|ha) )${P})? ${ROM_PAGO}\\b`,
  `${ROM_TARIFA} (?:que|che)(?: (?:ya|ja|no|non|nao|eu)){0,2} ${ROM_PAGO}\\b|${ROM_CONTRATO} (?:que|che) (?:eu )?${ROM_TENGO}\\b|(?:lo|el|quello|o) (?:que|che) (?:eu )?(?:pago|gasto|gano|guanyo|cobro|spendo|guadagno|ganho)\\b`,
  `(?:pago|gasto|gano|guanyo|cobro|spendo|guadagno|ganho|dec|devo|${ROM_TENGO}) (?:[cq]uant[oaie]?s?|(?:que|quina?|qual[ei]?|che) ${ROM_CONTRATO})\\b|(?:estoy|estic|estou|sono) (?:en|em|in|su|con) (?:que|cual|quina?|quale?|che)\\b`,
  `(?<!\\b(?:como|donde|com|on|come|dove|onde) )(?:puedo|podria|puc|posso|potrei|poderia) (?:ver|veure|vedere|consultare?|descargar|descarregar|scaricare|baixar|mirar|revisar|controllare)(?: (?!(?:sin|sense|senza|sem|de|di) )${P}){0,2} ${ROM_COSAS}\\b`,
  // El relativo: «la incidencia que abrí», «il ticket che ho aperto», «o chamado que abri».
  `(?:${ROM_COSAS}|paquete?|pacote|pacco|sol+icitud|solicitacao|richiesta|reclam\\p{L}+|queja|queixa|caso?|pratica|consulta|transferencia|bonifico|ingreso?|deposito|encargo|encarrec|articulo|producto)(?: ${P})? (?:que|che)(?: (?:os|us|te|le|ya|ja|no|nao|eu))? ` +
    "(?:abri|hice|puse|envie|mande|solicite|presente|cancele|devolvi|recibi|vaig (?:obrir|enviar|fer|presentar|cancellar|tornar|rebre|posar)|ho (?:\\p{L}+ )?(?:apert|inviat|spedit|fatt|presentat|annullat|ricevut|mandat)[oaie]|fiz|recebi|(?:envi|solicit|cancel|cri|mand)ei)\\b",
  // Con el francés y el polaco. «Soy administrador de sistemas y quiero…» cuenta un oficio y sigue.
  `(?:soy|soc|sou|sono|je suis|jestem) (?:(?:el|la|o|a|il|le) |l')?(?:admin|amminist|propr?ietari|proprietaire|moderador|duen|don[oa]|w[lł]asciciel)\\p{L}*(?: ${P}){0,3}$`,
];

// ─── nl ─────────────────────────────────────────────────────────────────────
const NL_AFIRMA = "(?<!\\b(?:hoe|dan|hier|daar|toen|daarom|helaas|momenteel|gisteren|dus|vervolgens) )";
const NL_CUENTA =
  "(?:opzeggen|annuleren|retourneren|terugsturen|terugbetalen|terugkrijgen|verlengen|betalen|bijbetalen|omruilen|inwisselen|aftrekken|opnemen|upgraden|downgraden|overstappen|met pensioen)";
const NL_FALLO = fallo("waarom \\p{L}+ ik");
const NL_COSAS = "(?:facturen|factuur|betaling(?:en)?|bestelling(?:en)?|bon(?:nen|netjes?)?|afschrijving(?:en)?|boeking(?:en)?|rekeningen|contracten|tickets?)";
const NL = [
  `${NL_AFIRMA}(?:heb|had|ben|was|word|werd|zit) ik${FIN}(?!(?: ${P}){0,4} nodig\\b)(?! (?:een vraag|een probleem)\\b)${NL_FALLO}`,
  `(?<!\\b(?:hoe|waar) )(?:betaal|krijg|verdien|verbruik|ontvang|bezit) ik${NL_FALLO}\\b`,
  "ik(?: \\p{L}+){0,3} (?:verschuldigd|schuldig)\\b|(?:ben|zijn) (?:ik|we|wij)(?: \\p{L}+){0,3} (?:verschuldigd|schuldig)\\b",
  `(?:of|hoeveel|welke?|sinds wanneer|wanneer|in welke?)(?: ${P}){0,3} ik(?: ${P}){0,4} (?:heb|ben|betaal|krijg|verdien|zit)\\b(?! nodig)`,
  "ik ben (?:nog |al )?(?:klant|lid|verzekerd|ingeschreven|geabonneerd|aangemeld|geregistreerd)\\b",
  "ik heb (?:nog |al |reeds )?(?:recht op|betaald|opgezegd|schulden|openstaande|onbetaalde|ongelezen|achterstallige)\\b",
  `hebben (?:we|wij)(?: ${P}){0,2} ${NL_COSAS}\\b`,
  "ik (?:betaal|verdien|krijg|heb|ben|zit)(?: \\p{L}+){0,2} (?:hoeveel|welke?)\\b",
  // El relativo, con el verbo delante o detrás: «dat ik heb besteld», «dat ik besteld heb».
  `(?:dat|die|wat) ik(?: ${P}){0,3} (?:besteld|gekocht|geboekt|betaald|gehuurd)\\b|(?:tarief|premie|bedrag|prijs|huur|contributie|pakket|abonnement) (?:dat|die) ik (?:\\p{L}+ )?(?:betaal|heb)\\b`,
  `(?:${NL_COSAS}|pakket|aanvraag|verzoek|zaak|klacht|melding|levering|overboeking) (?:dat|die) ik(?: ${P}){0,3} (?:geopend|verstuurd|gestuurd|ingediend|gedaan|aangevraagd|gemaakt|ontvangen|geannuleerd)\\b`,
  `(?<!\\b(?:hoe|waar) )(?:kan|mag|kon) ik(?: ${P}){0,3} ${NL_COSAS}(?: \\p{L}+)? (?:zien|bekijken|inzien|downloaden)\\b`,
  "heet ik\\b|(?:woon|werk) ik\\b",
  `(?<!\\b(?:hoe|waar) )(?:kan|mag|moet|kon|zou|moeten|kunnen) (?:ik|we|wij)${COMUN}(?: ${P}){0,6} ${NL_CUENTA}\\b`,
  "(?:mij|me|ons)(?: \\p{L}+){0,3} (?:in rekening|afgeschreven|aangerekend|berekend|terugbetaald|toegewezen|verschuldigd)\\b",
  "(?:over|bij|rond|van) mij\\b|bij mij in de buurt\\b",
  "(?:m'n|mijne|onzer)\\b",
];

// ─── pl ─────────────────────────────────────────────────────────────────────
// La «ł» no es una l con marca: NFD no la separa, y hay quien la escribe como l.
const PL_INF = "\\p{L}+(?:ac|ec|ic|yc|uc|sc|zc|oc)\\b";
const PL_CUENTA =
  "(?:za)?(?:p[lł]acic|z?rezygnowac|anulowac|zwrocic|oddac|odnowic|przed[lł]uzyc|odstapic|wyp[lł]acic|wydac|odliczyc|wymienic|(?:zmienic|podniesc) (?:plan|taryfe|abonament|pakiet)|przejsc na emeryture|(?:dostac|otrzymac|wziac) (?:zwrot|rabat|znizke|kredyt|pozyczke|urlop))";
const PL_PREGUNTA = "ile|jaki|jaka|jakie|jakim|jakiej|jakiego|ktory|ktora|ktore|ktorym|ktorej|czy|kiedy|gdzie|od kiedy|do kiedy|co|dlaczego";
const PL_COSAS =
  "(?:faktur[yea]?|rachun(?:ek|ki|kow)|zamowieni[ae]|p[lł]atnosci|paragony?|rat[yae]|przesy[lł]k[ia]|rezerwacj[ea]|subskrypcj[ea]|mandaty?|zg[lł]oszeni[ae]|wiadomosci|powiadomieni[ae])";
const PL = [
  `(?:${PL_PREGUNTA})(?: (?!(?:jak|jesli|kiedy|gdy|ze|ktory|ktora|ktore) )${P}){0,4} (?:mam|mamy)(?! (?:${P} )?${PL_INF})${fallo("dlaczego mam")}${FIN}`,
  `(?:${PL_PREGUNTA}|kim)(?: ${P}){0,4} (?:jestem|by[lł]em|by[lł]am|bede)${FIN}`,
  "jestem (?:ci |wam |panu |pani |jeszcze )?(?:winien|winna|klientem|klientka|uprawnion[ya]|zapisan[ya]|ubezpieczon[ya]|zarejestrowan[ya]|cz[lł]onkiem)\\b",
  `(?:${PL_PREGUNTA})(?: ${P}){0,3} (?:(?:za)?p[lł]ace|zarabiam|zalegam|dostane|otrzymam|wydaje|zuzywam|odnawiam)${FIN}`,
  "(?:zap[lł]aci|wyda|kupi|zamowi|zuzy|zarobi|otrzyma|dosta|op[lł]aci|przekroczy|wykorzysta|odnowi|zwroci)[lł](?:e|a)m\\b",
  "mam (?:jeszcze )?(?:prawo do|zaleg[lł]\\p{L}+|d[lł]ug\\p{L}*|rabat|znizke|nadp[lł]ate|niedop[lł]ate|jakies (?:zaleg[lł]\\p{L}+|d[lł]ugi|rabaty|p[lł]atnosci))\\b",
  `mam (?:(?:jeszcze|jakies|jakas|jakis) )?(?:${P} )?${PL_COSAS}\\b|mam (?:jeszcze )?(?:cos|nic) do (?:za|o)?p[lł]\\p{L}+`,
  "mam jak(?:i|a|ie)\\b|(?:p[lł]ace|zarabiam|wydaje) (?:\\p{L}+ )?ile\\b|jestem (?:\\p{L}+ )?(?:na|w) jaki\\p{L}*",
  `(?:${PL_COSAS}|paczk\\p{L}*|wnios\\p{L}+|reklamacj\\p{L}+)(?: ${P}){0,2} (?:otworzy|z[lł]ozy|wys[lł]a|zg[lł]osi|nada|zrobi|anulowa)[lł](?:e|a)m\\b`,
  `(?<!\\b(?:jak|gdzie) )(?:moge|mozemy) (?:zobaczyc|sprawdzic|pobrac|przejrzec)(?: ${P})? ${PL_COSAS}\\b`,
  "(?:mam|musze|musimy|powinienem|powinnam|moge|mozemy)(?<!\\b(?:jak|gdzie) (?:mam|moge|mozemy))(?: (?:jeszcze|juz|cos|za cos))? " + PL_CUENTA + COMUN,
  "jak sie nazywam\\b|gdzie (?:mieszkam|pracuje)\\b|co o mnie\\b",
  "(?:o|obok|ko[lł]o|ode|blisko) mnie\\b|w poblizu\\b|mnie (?:obciaz|pobran|kosztuj)\\p{L}*",
  "(?:moje|mojego|mojej|mojemu|moim|moimi|moich|naszego|naszej|nasze|naszym|naszych|naszemu|naszymi)\\b",
];

// ─── tr ─────────────────────────────────────────────────────────────────────
// La persona va en la terminación del verbo o del nombre, y la «ı» sin punto no
// la separa NFD: se aceptan las dos íes.
const I = "[ıi]";
const TR_CUENTA = "(?:iptal ed|iade ed|yenileye?|odeye?|yukselt|taksitlendir|emekli ol|iade al|indirim al|para cek)";
const TR = [
  `bor[cç](?:um|lar${I}m|luyum|lu muyum|umuz|luyuz)\\p{L}*`,
  `(?:plan|paket|tarife|uyeli[gk]|aboneli[gk]|fatura|siparis|hesa[bp]|bakiye|kredi|puan|odeme|limit|kota|sigorta|randevu|rezervasyon|maas|sozlesme|iade|izn|iznin|mesaj|taksit|kargo|makbuz|bildirim|talep|taleb)(?:l[ae]r)?${I}?m(?:${I}z|uz)?(?:${I}|a|e|da|de|dan|den|la|le|${I}n|u|un)?\\b`,
  `(?:odedi|harcad${I}|oduyoru|harc${I}yoru|kazand${I}|kazan${I}yoru|odeyecegi|odemeliyi|sat${I}n ald${I}|abone oldu)m\\b`,
  // El relativo: «sipariş ettiğim paket», «ödemediğim faturalar», «açtığım destek talebi».
  `(?:siparis ettig|sat${I}n ald${I}g|ode(?:me)?dig|kiralad${I}g|rezerve ettig)${I}m\\b`,
  `(?:act${I}g|gonderdig|yapt${I}g|verdig)${I}m(?: ${P}){0,2} (?:siparis|talep|taleb|destek|basvuru|odeme|kargo|rezervasyon|sikayet|iade)\\p{L}*`,
  `(?:fatura|makbuz|siparis|odeme)(?:l[ae]r)?${I}? (?:gor|indir|incele)\\p{L}*(?:abilir|ebilir) m${I}y${I}m\\b`,
  `\\p{L}{3,}(?:day|dey|tay|tey)${I}m\\b|neredeyim\\b|kimim\\b`,
  `(?:hangi|ne kadar|kac|ne zaman)(?: ${P}){0,4} \\p{L}+(?:${I}yorum|uyorum|d${I}m|dum|t${I}m|tum|m${I}s${I}m|acag${I}m|eceg${I}m)\\b`,
  `\\p{L}+(?:d${I}|du|t${I}|tu|m${I}s${I})m m[ıiu]\\b`,
  `(?<!(?:abilir|ebilir|mal${I}|meli) )(?:m${I}y${I}m|muyum)\\b`,
  `(?<!istedig${I}m zaman )(?<!her zaman (?=iptal))(?<!(?:paypal ile|pay ile|kart${I} ile|kart${I}yla|kartla|havaleyle|havale ile|nakit) )${TR_CUENTA}\\p{L}*(?:abilir|ebilir|mal${I}|meli) (?:m${I}y${I}m|miyiz)\\b`,
  `(?:hakk${I}mda|yak${I}n${I}mda|cevremde|benden|bana (?:ait|kesilen|ne kadar|borc\\p{L}*))\\b`,
  `ad${I}m ne\\b|(?:hakk${I}m|iznim) (?:var|kald${I})\\b`,
];

// ─── id ─────────────────────────────────────────────────────────────────────
// «saya» y «kami» ya están en `PERSONAL_MARKERS`, con todo lo que arrastran.
const ID = [
  "aku (?:masih |sudah |udah |juga )?(?:punya (?:\\p{L}+ )?(?:tunggakan|utang|hutang|tagihan|cicilan|pinjaman|diskon|akses|hak)|berutang|berhutang|utang|hutang|pakai paket|bayar|membayar|terdaftar|berlangganan|berhak|termasuk|habiskan|dapat (?:diskon|bonus|refund))\\b" + COMUN,
  "aku (?:masih |sudah |juga )?punya (?:\\p{L}+ )?(?:iuran|notifikasi|kiriman|pembayaran|izin|pesan (?:baru|yang belum))\\b|aku (?:\\p{L}+ )?(?:di |punya )?paket (?:apa|yang mana)\\b",
  // El relativo: «paket yang aku pesan», «barang yang kubeli», «tiket yang aku buka».
  "yang (?:(?:sudah|belum|pernah|baru|harus|perlu) )?(?:aku |ku)(?:pesan|beli|bayar|sewa|lunasi)\\b",
  "(?:tiket|permintaan|pengajuan|komplain|laporan|klaim|transfer) yang (?:\\p{L}+ )?(?:aku |ku)(?:buka|kirim|ajukan|buat)\\b",
  "(?:bisakah|bolehkah) aku (?:\\p{L}+ )?(?:melihat|lihat|mengunduh|unduh|cek) (?:\\p{L}+ )?(?:struk|kuitansi|pembayaran|transaksi|tiket|riwayat)\\b",
  `(?:berapa|kapan|apakah|di mana|sejak kapan|paket apa|apa)(?: ${P}){0,4} aku(?! (?:bisa|harus|perlu|boleh|pakai untuk|gunakan|tulis)\\b)${FIN}`,
  "(?:siapa aku|namaku)\\b",
  "(?:bisakah|apakah|haruskah|bolehkah) aku(?: \\p{L}+)? (?:membatalkan|batalkan|batal|bayar|membayar|perpanjang|memperpanjang|mengembalikan|kembalikan|upgrade|refund|berhenti berlangganan)\\b" + COMUN,
  "(?:akun|tagihan|pesanan|paket|saldo|langganan|kuota|utang|hutang|poin|pembayaran|kartu|rekening|profil|limit|jatah|cuti|gaji|asuransi|kontrak|pinjaman|cicilan|milik|tentang|dekat|sekitar)(?:ku|nya aku)\\b",
];

// ─── vi ─────────────────────────────────────────────────────────────────────
// «tôi có» es «tengo»; «tôi có thể», «puedo». La «đ» tampoco la separa NFD.
const VI_YO = "(?:toi|minh)";
const VI = [
  `${VI_YO} (?:con |van |[dđ]ang |hien |co |phai )*(?:no|no no)(?: (?:ban|cong ty|gi|bao nhieu|tien|khong)|$)`,
  `bao nhieu(?: ${P}){0,4} ${VI_YO}(?! (?:can|nen|co the|muon)\\b)${FIN}`,
  `${VI_YO} (?!(?:co the|co nen|co can|nen|can|muon|phai lam) )(?:${P} ){0,6}(?:bao nhieu|(?:goi|hang|nhom|goi cuoc|khoan|muc|muc phi|loai|bieu phi) nao|con lai|chua)\\b`,
  // El relativo: «gói hàng tôi đã đặt», «yêu cầu tôi đã mở».
  `(?:goi hang|don|don hang|mon|san pham|sach|ve|phong|khoan|hang|yeu cau|phieu|ho so) (?:ma )?${VI_YO} (?:(?:[dđ]a|chua|vua) )?(?:[dđ]at|mua|tra|gui|mo|thanh toan|thue|nop)\\b`,
  `${VI_YO} co the (?:xem|tai)(?: ${P}){0,2} (?:khoan|bien lai|giao dich|thanh toan|don)\\b`,
  `khi nao(?: thi)? ${VI_YO} (?!(?:co the|nen|can|muon) )`,
  `${VI_YO} (?:co|con|[dđ]a|bi|[dđ]uoc|thuoc|[dđ]ang|[dđ]u) (?!(?:the|nen|can) )(?:${P} ){0,6}khong$`,
  `${VI_YO} [dđ]a (?:mua|[dđ]at|tra|nhan) (?:(?:nhung )?gi|o [dđ]au)\\b`,
  `${VI_YO} bi (?:tinh phi|tru tien|tu choi)\\b|${VI_YO} la ai\\b|${VI_YO} ten (?:la )?gi\\b|${VI_YO} (?:song|lam viec) o [dđ]au\\b`,
  `${VI_YO} (?:co the|phai|co phai|nen) (?:huy|thanh toan|tra tien|tra no|gia han|hoan tien|tra hang|nang cap|[dđ]oi goi|rut tien)\\b${COMUN}`,
  `(?:ve|gan|quanh|tinh phi|tru tien|hoan tien cho|no) ${VI_YO}${FIN}`,
];

/**
 * Una expresión por idioma (y una que comparten cuatro), sobre texto plegado. Los límites son Unicode: la
 * `\b` de JavaScript solo conoce ASCII y parte «płacę» por la «ł», así que la
 * que CIERRA palabra se cambia por su equivalente. La que abre un lookbehind
 * («(?<!\bhow »)» va siempre ante una palabra ASCII y se queda.
 */
const FUENTES: readonly string[] = [EN, ES, CA, FR, DE, IT, PT, ROMANCES, NL, PL, TR, ID, VI].map(
  (formas) => `(?<![\\p{L}\\p{N}_])(?:${formas.join("|").replace(/(?<!\(\?<!)\\b/g, "(?![\\p{L}\\p{N}_])")})`,
);
/** Las letras no ASCII que alguna expresión nombra («ł», «đ»…): las únicas que hay que distinguir. */
const PROPIAS = [...new Set(FUENTES.join("").match(/[^\P{L}a-zA-Z]/gu))].join("");
const OTRA_LETRA = new RegExp(`(?![${PROPIAS}])[^\\P{L}a-z]`, "gu");
const OTRA_CIFRA = /[^\P{N}0-9]/gu;

/**
 * Cada `\p{L}` de las expresiones se compila como una tabla de cientos de
 * tramos, y hay más de ochocientos: las dos primeras peticiones de un proceso
 * gastaban 1 s de CPU. Aquí se cambian por «a-z, las propias y ª», y `plegar`
 * deja en «ª» cualquier otra letra y en «²» cualquier otra cifra, que son a su
 * vez letra y cifra: el veredicto es el mismo y el arranque gasta menos de la mitad.
 */
function sinTablasUnicode(fuente: string): string {
  const clases = { L: `a-z${PROPIAS}ª`, N: "0-9²" };
  let enClase = false;
  return fuente.replace(/\\p\{([LN])\}|\\.|[[\]]/g, (trozo, cual?: "L" | "N") => {
    if (cual) return enClase ? clases[cual] : `[${clases[cual]}]`;
    if (trozo === "[") enClase = true;
    else if (trozo === "]") enClase = false;
    return trozo;
  });
}

/**
 * Ninguna palabra de las expresiones pasa de sesenta letras, y casi todas miran
 * una entera («\p{L}*error»): sobre una sola palabra de medio mega, hecha a mala
 * fe, eso cuesta el cuadrado. Se corta aquí, una vez, y vale para las que vengan.
 */
const PALABRA_DESMEDIDA = new RegExp(`([a-z${PROPIAS}ª0-9²'-]{60})[a-z${PROPIAS}ª0-9²'-]+`, "g");

/** Se construyen al crear la primera capa (`prepararPolitica`) o, si no, con la primera petición; nunca al importar: `bvsala --version` no las usa. */
let idiomas: readonly RegExp[] | undefined;

/**
 * El pliegue de la comparación, sobre texto ya pasado por `normalizeText`: este
 * deja tal cual lo que va entre backticks y conserva la caja de las citas.
 */
function plegar(normalizado: string): string {
  const sinSignos = normalizado
    .toLowerCase()
    .replace(/[‘’‛′`]/g, "'")
    .replace(/[*~"]/g, "")
    // Una raya pegada a la pregunta no es parte de su primera palabra.
    .replace(/-{3,}/g, " ");
  return normalizar(sinSignos, "NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(OTRA_LETRA, "ª")
    .replace(OTRA_CIFRA, "²")
    .replace(PALABRA_DESMEDIDA, "$1");
}

/** ¿Están ya compiladas? Para las pruebas: crear una capa las compila, importar el paquete no. */
export function reglasCompiladas(): boolean {
  return idiomas !== undefined;
}

/** ¿Pregunta este texto, ya pasado por `normalizeText`, por lo propio de quien escribe? */
export function primeraPersonaEnNormalizado(normalizado: string): boolean {
  const texto = plegar(normalizado);
  idiomas ??= FUENTES.map((fuente) => new RegExp(sinTablasUnicode(fuente)));
  return idiomas.some((idioma) => idioma.test(texto));
}
