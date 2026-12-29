# Manual de alertas — qué hacer cuando llega un correo de BV-SALA

Solo llega correo de lo **crítico**, y crítico significa una de dos cosas: *alguien
está pagando y no tiene producto*, o *estamos perdiendo datos de facturación*.
Las cinco primeras son las que más veces han saltado y llevan procedimiento
largo; el resto (§ 6, añadido el 2026-09-13) van por familias, porque comparten
causa y arreglo. Cada una dice qué mirar primero, cómo arreglarlo y en cuánto
tiempo hay que hacerlo.

**Lo primero, siempre, en las tres primeras:** casi todas se reparan
**reenviando el evento en Stripe**. Los handlers son idempotentes —comprueban
antes de emitir— así que reenviar es seguro: no duplica licencias ni cobra dos
veces.

> ⚠️ **PERO REENVIAR NO BASTA SI EL EVENTO YA SE PROCESÓ UNA VEZ**, y esto no es
> evidente: la guardia de idempotencia del webhook (busca «Idempotency
> (at-least-once)» en `apps/web/app/api/stripe/webhook/route.ts`) corta ANTES del manejador cuando el evento
> ya está en `bvsala.stripe_events`, y responde `{duplicate:true}` con un 200. Si
> reenvías sin más, verás un 200 y el problema seguirá ahí — con la falsa
> sensación de haberlo arreglado. (Esta corrección sale de un incidente real: el
> manual decía lo contrario.)
>
> El procedimiento correcto es **borrar primero la marca** y después reenviar:
>
> ```sql
> delete from bvsala.stripe_events where id = 'evt_…';
> ```
>
> Y luego: Stripe → **Developers → Events** → el evento por su id (viene en el
> correo) → **Resend**.
>
> Un evento que NUNCA llegó a procesarse (503, o descartado por la verja de
> producto) no está registrado, así que ahí reenviar a secas sí funciona.

---

## 1 · «N organización(es) PAGANDO sin licencia viva»

**Qué significa.** El invariante del negocio ha fallado: hay una suscripción
cobrando y esa organización no tiene ninguna licencia válida. Es el peor estado
posible del producto: el cliente paga y el SDK le rechaza.

**Cuánto tiempo tienes.** Horas, no días. Si es un cliente nuevo, ahora mismo
está intentando instalar algo que no funciona.

**Qué mirar.** El correo trae, por cada org, el campo `caso`:

- **«nunca se le emitió ninguna»** → falló el camino de alta. Busca en Stripe los
  eventos de esa suscripción (`checkout.session.completed`,
  `customer.subscription.created`) y reenvíalos.
- **«tuvo licencias y las perdió»** → o se revocó cuando no tocaba, o una
  renovación no se entregó. Mira `bvsala.billing_audit` de esa org, en orden: un
  `sub_deleted` te dice que se canceló (¿de verdad?), y su ausencia apunta a una
  renovación que no re-emitió.

**Si el reenvío no arregla nada**, la suscripción probablemente no tiene
`metadata.org_id` — ve a la alerta 2, que es la misma causa.

---

## 2 · «Renovación cobrada SIN org_id: la licencia NO se ha re-emitido»

**Qué significa.** Llegó el cobro del ciclo nuevo, pero la suscripción no lleva
`metadata.org_id`, así que no se sabe a quién pertenece. La licencia conserva la
caducidad del ciclo **anterior**.

**Por qué es grave y silencioso a la vez.** El cliente no nota nada hoy: su token
sigue valiendo hasta `expires_at + 21 días` de gracia. Se le para **semanas
después**, ya pagado, y para entonces nadie relaciona una cosa con la otra.

**Qué hacer:**

1. Stripe → **Subscriptions** → la del correo (`subId`) → **Edit metadata**.
2. Añade `org_id` con el uuid de la organización. Si no lo sabes, sácalo del
   `stripe_customer_id`: `select id from bvsala.organizations where
   stripe_customer_id = 'cus_…'`.
3. **Reenvía el `invoice.paid`** del correo. Eso re-emite la licencia con el
   periodo bueno.
4. Comprueba: debe aparecer una licencia nueva con `expires_at` en el ciclo
   actual, y la anterior marcada `superseded_at` **sin** `revoked`.

---

## 3 · «Cambio de suscripción SIN org_id: ni asientos ni periodo se han aplicado»

**Misma causa que la 2**, distinto momento: el cliente cambió de asientos o de
plan y no se le aplicó. **Ya está pagando la cantidad nueva** y su licencia sigue
diciendo la vieja.

**Ojo:** se respondió `200`, así que **Stripe no lo va a reintentar solo**. Si no
lo tocas, el desajuste es permanente.

Mismo procedimiento: añade el `org_id` a la suscripción y reenvía el
`customer.subscription.updated`.

---

## 3 bis · «Evento de Stripe que no se ha podido atribuir: se procesa igual»

**Qué significa.** Llegó un evento y no se pudo decidir de qué producto es.
BV-SALA y BV-PRGA **comparten cuenta de Stripe**, así que este endpoint recibe
también los eventos del otro producto; los suyos se descartan en silencio con un
200, pero éste no se ha podido clasificar.

**No es urgente, pero no se ignora**: se ha procesado igual —a propósito, porque
descartar un cobro real es peor— y puede ser un evento NUESTRO con algo roto.

**Qué mirar**, por orden de probabilidad:

1. **El catálogo del entorno.** La verja necesita `STRIPE_PRICE_ID_MONTHLY` y
   `STRIPE_PRICE_ID_YEARLY` en Vercel; con uno solo no descarta nada y avisa de
   todo. Compruébalos.
2. **Un precio nuestro que el despliegue no conoce** (cortesía, socio, un nivel
   nuevo). Se añade a `STRIPE_PRICE_IDS_EXTRA`, separado por comas.
3. **Un fallo de red al resolver la suscripción en Stripe.** Ante la duda se
   procesa; si es esporádico, no hay nada que hacer.

## 4 · «Webhook de Stripe con firma inválida»

**Desde el 15-12-2026 llega UN correo cada seis horas, como mucho, por instancia**
(y ninguno si la petición no trae cabecera de firma: eso no es Stripe, es un
escaneo). Así que un correo suelto ya no se puede ignorar sin mirar: abre Stripe →
**Developers → Webhooks** → el endpoint, y mira las entregas recientes.

**Si no hay entregas fallidas con 400, ignóralo:** alguien de fuera mandó una firma
inventada.

**Si las hay, es una emergencia.** Significa que
`STRIPE_WEBHOOK_SECRET` no es el del endpoint —lo habitual es que se haya rotado
en Stripe y no se haya redesplegado— y entonces **la tubería entera está muerta**:
ningún checkout mina licencia, ninguna renovación re-emite, ninguna cancelación
revoca. Todos los clientes a la vez.

**Cuánto tiempo tienes: unos 3 días.** Stripe reintenta durante ese plazo, así que
lo que se acumula se recupera al arreglarlo. Pasado ese plazo **deshabilita el
endpoint** y los eventos se pierden para siempre.

**Qué hacer:**

1. Stripe → **Developers → Webhooks** → el endpoint de `savings.bivelio.com` →
   **Signing secret** → *Reveal*.
2. Compáralo con `STRIPE_WEBHOOK_SECRET` en Vercel (Production).
3. Si difieren: actualiza el de Vercel y **redespliega** (las variables se fijan al
   desplegar; cambiarla sin redesplegar no hace nada).
4. En el mismo panel, **Resend** los eventos fallidos que se hayan acumulado.

---

## 5 · «El ingest de uso está fallando: se pierden datos de facturación»

**Qué significa.** `ingest_usage_batch` está devolviendo error. De esa tabla salen
las cifras del panel y `billable_seats`, que decide los asientos cobrables.

**Qué se recupera y qué no.** El SDK reencola los `5xx`, así que parte del tráfico
vuelve solo — pero su búfer está acotado (1000 registros) y lo que se desborda no
se recupera. Cuanto antes, menos agujero.

**Qué mirar.** El campo `motivo` del correo trae el error de PostgreSQL:

- **Violación de un CHECK** (p. ej. `usage_daily_calls_add_up`) → un registro que
  el validador dejó pasar y la base rechaza. Es un fallo de código, no de
  operación: hay que mirar qué combinación lo produce.
- **Timeout o saturación** → mira el proyecto de Supabase.
- **`permission denied`** → alguien ha tocado los `grant`; la función es
  `security definer` y solo la puede ejecutar `service_role`.

---

## Y si la alerta no llega

Hay dos canales, a propósito, porque el fallo más traicionero es el del propio
avisador:

- **El correo** (este) sale de las funciones del servidor. Si el despliegue está
  caído entero, no sale.
- **El vigilante de GitHub** (`.github/workflows/vigilante.yml`) mira desde fuera
  cada 6 horas y falla —y GitHub te manda correo— si la landing no responde, si
  los candados se han abierto o si **la huella del par de claves ha cambiado**.

Esa última es la que ningún sistema puede vigilarse a sí mismo: si la privada del
despliegue deja de ser pareja de la pública que el SDK lleva dentro, la emisión
sigue funcionando con toda normalidad y son los SDK de **todos** los clientes los
que rechazan las licencias a la vez. La huella buena es **`74ff7ba0d84b`**.

---

## 6 · Las demás alertas, por familia (añadido 2026-09-13)

El 13-09 se conectaron a `alertar` doce puntos del camino del dinero que hasta
entonces solo escribían en el log (#281), más las alertas de los crons de
comisión (#278) y de la purga (#285). Van por familias: dentro de cada una la
causa y el arreglo son los mismos.

### 6.1 · «cron … no ha corrido: CRON_SECRET sin definir»

(`dunning`, `invariantes`, `cierre-extractos`, `facturar-extractos`, `retencion`)

**Qué significa.** La variable no está en el despliegue; el cron responde 501 y
no hace nada. Todos los crons fallan cerrados igual.

**Qué hacer.** Vercel → Settings → Environment Variables → `CRON_SECRET` en
Production (comprobar por existencia) → **redesplegar**. Después, relanzar a
mano el cron que no corrió:

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" "https://savings.bivelio.com/api/cron/<nombre>[?periodo=YYYY-MM]"
```

Los dos de comisión aceptan `?periodo=` (por defecto, el mes anterior) y son
idempotentes; `?seco=1` en cualquiera de los tres con período enseña qué harían
sin hacerlo.

### 6.2 · «… no pudo leer subscriptions / licenses / usage_daily / los extractos / el candado de cargos»

**Qué significa.** El cron arrancó y la base de datos no respondió a una
lectura: el trabajo de esa pasada **no se ha hecho** (el invariante no se
comprobó, el barrido de impago no corrió, el cierre o la facturación no se
ejecutaron). No hay datos rotos: hay trabajo sin hacer.

**Qué hacer.** Mirar el proyecto de Supabase (estado, saturación); cuando
responda, relanzar el cron con el mismo Bearer (§ 6.1). Para los mensuales,
con `?periodo=` del mes que tocaba.

### 6.3 · Cierre mensual (día 1, 05:00)

- **«aplazado: el FX del BCE no está disponible — relanzar a mano»**: el
  cierre no sella nada sin el cambio del día. Vercel no reintenta un cron
  mensual: relanzar `cierre-extractos?periodo=YYYY-MM` cuando el BCE responda
  (normalmente en minutos), y después `facturar-extractos?periodo=YYYY-MM`,
  que a las 07:00 no habrá encontrado extractos.
- **«aplazado: no se pudo leer la exención de comisión»**: igual que 6.2;
  el cierre se niega a sellar sin saber quién está exento, porque facturaría
  a probadores.
- **«El cierre mensual de extractos está fallando»**: la escritura en
  `bvsala.extractos` falló (el `motivo` trae el error de PostgreSQL). Un
  CHECK violado es un fallo de código; un timeout, de infraestructura. Relanzar
  cuando esté arreglado: el upsert ignora los ya sellados.

### 6.4 · Facturación de la comisión (día 1, 07:00)

- **«Cargo de comisión SIN cliente de Stripe: no se ha facturado»**: la
  organización tiene cargo y no tiene `stripe_customer_id`. Buscar en Stripe
  el cliente por el correo del dueño de la org, escribir su id en
  `bvsala.organizations.stripe_customer_id`, borrar la fila
  `omitido_sin_cliente` de `bvsala.cargos` (org, período) y relanzar
  `facturar-extractos?periodo=`.
- **«Factura de comisión SIN medio de pago: quedará abierta y el cobro automático fallará»**:
  la factura se emite igual. Stripe → Customers → el cliente → *Default
  payment method for invoices*; si la suscripción de asientos tampoco tiene,
  el cliente tiene que volver a pasar por el portal de facturación. Después,
  Stripe → Invoices → la factura → *Charge*.
- **«Factura de comisión emitida pero el cargo NO quedó registrado»**: la
  factura existe en Stripe (`invoiceId` en el correo) y la fila de
  `bvsala.cargos` no. Insertar la fila a mano con `estado='facturado'` y
  `stripe_invoice_id`; sin ella, una relanzada del cron **no** duplica (la
  clave de idempotencia de Stripe lo impide) pero el panel no enseña la
  factura.
- **«Extracto con cargo de comisión en una organización SIN la modalidad con comisión: no se factura, revisar»**:
  la tercera verja (1.2.4). El extracto trae cargo, pero la organización no
  tiene ninguna suscripción con un precio de la modalidad con comisión
  (`STRIPE_PRICE_ID_MONTHLY`, `_YEARLY` o `STRIPE_PRICE_IDS_EXTRA`) cuyo
  período llegue a ese mes: Pro en `unpaid`, Pro cancelado el día 1 de
  madrugada, Enterprise o piloto con licencia a mano, `price_id` nulo,
  ex-comisión que pasó por Pro… No se ha creado factura ni fila en
  `bvsala.cargos`. Revisarla a mano: si de verdad no lleva comisión (lo
  normal), marcar `comision_exenta` si es un contrato a mano y no hacer nada
  más; si es un precio de comisión que el despliegue no conoce, añadirlo a
  `STRIPE_PRICE_IDS_EXTRA` y relanzar `facturar-extractos?periodo=`.
  `?seco=1` lo enseña antes como «revisar».
  Una suscripción **cancelada de inmediato** termina el día de la baja
  (`last_event_at`), no en el fin de ciclo que tenía pagado: el mes siguiente
  ya no cuenta como de comisión. Límite conocido: `last_event_at` es el
  último evento aplicado, no el instante exacto de la baja; si llega otro
  evento después, el fin se alarga hasta el ciclo pagado y esa org vuelve a
  la regla de antes (puede caer aquí); el arreglo limpio (`ended_at`) pide
  migración. Y desde que el **cierre** sella a 0 a quien solo tiene filas de
  Pro o Equipo, con al menos un Pro o Equipo activado que llega al mes (vivo
  o impagado con su ciclo en el mes, o cancelado dentro de él), y de
  comisión ya terminadas que no llegan al mes, un Pro cancelado o impagado
  ese mes ya no llega aquí: su extracto sale «exento», con la comisión de
  referencia. Esta alerta queda para lo que deja duda: un precio sin listar
  o nulo, sin ninguna suscripción, solo un checkout de Pro abandonado o una
  comisión cancelada hace meses, un Pro o Equipo que terminó antes del mes,
  una comisión viva con fecha rancia o ilegible, o un extracto sellado antes.
- **«La facturación de la comisión está fallando»**: una org falló y el cron
  siguió con las demás. `motivo` trae el error de Stripe; arreglar y relanzar
  el período: las ya facturadas no se tocan.
- **«Cobro de la comisión FALLIDO»**: Stripe intentó cobrar la factura y no
  pudo. Stripe reintenta según *Smart Retries*; si el cliente no tiene medio
  de pago válido, escribirle con el enlace alojado de la factura (en
  `bvsala.cargos.detalle.hosted_invoice_url`).
- **«El estado del cargo de comisión no se pudo actualizar»** y **«Factura de
  comisión sin (org, período) en metadata»**: la primera es 6.2 aplicada al
  webhook (reenviar el evento cuando la base responda); la segunda significa
  que alguien creó una factura con nuestro `bvsala_tipo` a mano, sin
  metadata: revisarla en Stripe y, si es nuestra, añadir `bvsala_org_id` y
  `bvsala_periodo` y reenviar el evento.

### 6.5 · Webhook y checkout

- **«El webhook de Stripe falló al procesar <tipo>»**: el manejador lanzó;
  se respondió 503 y Stripe reintentará ~3 días. El correo trae `eventId`,
  `tipo` y `motivo`. Arreglar la causa (`motivo`) y, si Stripe ya se rindió,
  reenviar el evento (no está registrado como procesado, así que reenviar a
  secas vale).
- **«No se pudo crear la sesión de Checkout: un cliente no ha podido comprar»**:
  una venta perdida. `motivo` trae el error de Stripe: claves (`STRIPE_*` en
  Vercel), precio inexistente (`STRIPE_PRICE_ID_*`) o Stripe caído. El
  cliente vio «Could not start checkout.»: si se sabe quién es (`orgId`),
  avisarle cuando esté arreglado.
- **«checkout: Stripe tiene una suscripción viva que nuestra tabla no conoce»**:
  la guardia anti-doble-cobro encontró en Stripe una suscripción activa de
  ese cliente que `bvsala.subscriptions` no tiene. Reenviar
  `customer.subscription.created` de esa suscripción; si no existe el evento,
  es una suscripción creada a mano en Stripe: añadirle `metadata.org_id` y
  crear la fila con el mismo procedimiento que la alerta 2.
- **«Compra a 0 € sin poder leer el cupón / sin poder marcar la exención»**:
  un probador acaba de entrar y NO ha quedado exento: el día 1 se le
  facturaría. Marcarlo a mano (runbook de migraciones, § 0028, «Marcar una
  cortesía a mano») antes del día 1.
- **«Checkout sin poder identificar al comprador: no se ha creado la pertenencia»**
  (aviso): el cliente pagó y no tiene fila en `org_members`; verá el panel
  vacío. Insertar la pertenencia con `role='owner'` a partir del
  `user_id` del correo o de `auth.users` por el email.
- **«Cancelación SIN org_id» / «Cambio de suscripción SIN org_id»** (aviso):
  misma causa y procedimiento que las alertas 2 y 3.

### 6.6 · Licencias, ingest y panel

- **«No se pudo emitir una licencia a una organización que la pide»**: el
  cliente paga y el SDK no arranca. `motivo` suele apuntar a la clave de
  firma (`LICENSE_PRIVATE_KEY_B64` / `LICENSE_KEY_ID` en Vercel) o a la
  base. Comprobar por existencia, redesplegar, y que el cliente vuelva a
  pulsar «Obtener licencia».
- **«El panel de un cliente está VACÍO pero sus filas de uso existen (RLS)»**:
  las políticas de `usage_daily` no dejan leer a ese usuario sus filas.
  Comprobar `org_members` de la org y las políticas de la migración que las
  creó; no tocar datos.
- **«El ingest de uso está fallando»**: alerta 5.

### 6.7 · Correo y purga

- **«auth/correo sin RESEND_API_KEY» / «Resend devolvió 429»**: los correos
  de alta, confirmación y recuperación no salen (el 429 es el tope del plan
  de Resend). Sin ellos nadie nuevo puede entrar: revisar la clave en Vercel
  o el plan de Resend. Los envíos fallidos por red son `aviso` y se
  reintentan solos desde el cliente.
- **«auth/correo: Resend devolvió 401 / 403 / 422 / 5xx»** (crítica desde el
  15-12-2026; antes era `aviso` y no mandaba correo): 401 o 403, la
  `RESEND_API_KEY` está revocada o sin permiso; 422, Resend rechaza el
  remitente o el dominio; 5xx, Resend está caído. En los cuatro casos nadie de
  GPOS, Privacy ni Savings recibe su correo de acceso. **Ojo:** esta alerta
  sale TAMBIÉN por Resend, así que con la clave rota no llega por correo; queda
  el registro con la marca `[bv-sala:ALERTA]` en los logs de Vercel. Revisar la
  clave (por existencia) y el estado de Resend.
- **«La purga de usage_ingest_seen está fallando»**: la tabla de idempotencia
  del ingest vuelve a crecer sin tope. No hay urgencia de horas; mirar el
  `motivo` (permisos o timeout) y relanzar `cron/retencion` (`?seco=1`
  enseña cuántas filas borraría).

### 6.8 · Base caída y crons que no corren (añadido 2026-12-15)

supabase-js no lanza ante un fallo: devuelve `{ data: null, error }`. Donde el
código leía solo `data`, «la base no contesta» se convertía en «no hay fila».
Desde el 15-12-2026 esos sitios avisan, **con límite**: una alerta por clave y
por 15 minutos en cada instancia (el registro sale siempre, con «(repetida …)»
cuando no se manda). Si llegan varias a la vez, la causa es casi siempre la
misma: el proyecto de Supabase no responde.

Algunas tienen ventanas más largas: una hora las del uso, el checkout y el panel
vacío, y seis la de la firma de Stripe. Las que no llevan límite propio tienen un tope de
respaldo por instancia y hora: 10 con el mismo asunto y 30 en total. El último
correo de cada tope termina en **«se retienen»**: puede haber más casos, y están en
los registros de Vercel con la marca `[bv-sala:ALERTA]` y «(retenida …)».

- **«Webhook de Stripe: la base no contesta, los eventos NO se procesan»**: se
  respondió 503 y Stripe reintentará ~3 días. Cuando la base vuelva, no hay
  que hacer nada; si Stripe ya se rindió, reenviar los eventos (no están
  registrados como procesados).
- **«Webhook de Stripe SIN configurar»**: faltan `STRIPE_SECRET_KEY` o
  `STRIPE_WEBHOOK_SECRET` en Production (comprobar por existencia y
  redesplegar). No se procesa ningún evento.
- **«Webhook de Stripe: evento procesado pero sin apuntar en stripe_events»**
  (aviso): no hay nada roto; una reentrega lo reprocesaría (los manejadores
  son idempotentes).
- **«El webhook de Stripe falló al procesar invoice.payment_failed»** con
  `motivo` «lectura de subscriptions» o «escritura de past_due»: antes era un
  200 mudo y el impago no se sellaba. Stripe reintentará. Esta alerta lleva
  límite por tipo de evento: con la base fallando a medias llega una por tipo
  y ventana, no una por evento y reintento.
- **«cron <nombre> no ha corrido: no se pudo crear el cliente de la base»** y
  **«cron facturar-extractos / cobrar-asientos no ha corrido: STRIPE_SECRET_KEY
  sin definir»**: como la § 6.1, con la variable que dice el asunto.
- **«Portal de facturación: la base no contesta»**: la ruta responde 503 con
  `code: "reintentar"` y el panel enseña «Algo salió mal — inténtalo de
  nuevo.» en el idioma de la página, en vez del 409 «no hay suscripción».
- **«Panel: no se pudo leer el contexto de la organización»** (aviso): la
  Cuenta dice «no hemos podido leer tu plan» y no ofrece pagar.
- **«UnTwice for Startups: la Cuenta no pudo comprobar un vale»** y **«el
  formulario de solicitud no abre»**: la persona ve «ahora no se puede» (no un
  404); nadie puede activar ni pedir su año gratis mientras dure.
- **«Avisos de renovación de UnTwice for Startups APAGADOS con el programa
  aprovisionado»**: `BVSALA_STARTUPS_AVISOS` no es «1» y la app promete avisar
  30 y 7 días antes. Decidir si se encienden; mientras tanto, el vigilante
  también estará en rojo (abajo).

**La sonda `/api/health/base`** dice con qué base se construyó ese despliegue
(`vieja` o `nueva`) y si las escrituras están en pausa. Un 503 es que falta la
dirección o una clave de la base elegida. Con `pausa: true` el consumo, las altas
y los pagos responden 503 a propósito: si nadie está cambiando de base, quitar
`BVSALA_SOLO_LECTURA` y redesplegar.

**La sonda `/api/health/config`** (solo booleanos, las horas desde la última
pasada y un motivo; sin secretos) dice si los avisos de la renovación van a
salir: `avisos_apagados_con_el_programa`, `avisos_sin_registro` (no hay
ninguna pasada completa apuntada), `avisos_sin_pasada_reciente` (más de 26 h) o
`lectura_fallida`. Cada pasada completa de `/api/startups/avisos` apunta su
latido en `bvsala.billing_audit` (`kind = latido_startups_avisos`, `org_id`
nulo, solo el día y recuentos). El vigilante de GitHub la exige cada 6 h: su
correo NO depende de Resend. Para quitar el rojo tras arreglar la causa,
relanzar el cron de los avisos (Vercel → Cron Jobs → Run, o el `curl` con el
Bearer de la § 6.1 a `/api/startups/avisos`).

Hasta el 23-12-2026 (UTC, incluido), `avisos_sin_registro` es en el vigilante
un aviso amarillo y no un fallo: el primer latido lo escribe la primera pasada
del cron de las 09:00 UTC después de desplegar. Desde el 24-12 vuelve a ser
rojo solo, sin tocar nada. Los demás motivos son rojos siempre.

La alerta «cron … no ha corrido: CRON_SECRET sin definir» (§ 6.1) lleva límite
desde el 15-12-2026: va antes de la autenticación, y sin él cada GET anónimo
(el del vigilante incluido) mandaba su correo.
