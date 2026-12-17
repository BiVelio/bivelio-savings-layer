# D12 · MCP gobernado (plan Caveman 2026-10-14)

**Estado:** opt-in, de solo lectura. Hasta esta PR el repositorio no tenía
ningún servidor MCP. «MCP» solo aparecía como catálogo de herramientas del
cliente (`src/router/schema-on-demand.ts`) y como tráfico que el gateway mide
(`gateway/tarifa.ts`). El SDK de MCP no es una dependencia, y esta PR no añade
ninguna: el marco JSON-RPC se hace a mano.

## Qué hace

```
bvsala mcp [--gateway http://127.0.0.1:<port> | --port <port>]     # por defecto 127.0.0.1:8402
```

Un servidor MCP por **stdio** (JSON-RPC 2.0, un mensaje por línea; stdout solo
lleva protocolo) que lee las rutas locales de un `bvsala gateway` que ya corre:

| Herramienta | Lee | Devuelve |
| --- | --- | --- |
| `gateway_status` | `GET /_bvsala/v1/status` | versión, origen del upstream, estado y plan de la licencia, si mide. Sin claves |
| `session_costs` | `GET /_bvsala/v1/summary` (nueva) | por sesión de Claude Code (`attribution.sessionId`): peticiones medidas, no medidas y por qué, pendientes; dinero **por base de coste**, nunca sumado entre bases |
| `compaction_opportunities` | `GET /_bvsala/v1/summary` | decisiones de `lossless-data` (D03) por código de motivo, con su significado, la cobertura y los tokens **estimados** antes → después |

### Sin gateway y sin red (fase 4 de agentes de código, 17-12-2026)

Tres herramientas más funcionan **sin gateway y sin red**, para que el primer
uso desde Claude Code, Codex, Cursor o VS Code ya sirva de algo. No llaman a
`fetch` ni leen las rutas del gateway; trabajan con lo que el paquete ya trae:

| Herramienta | Argumentos | Lee | Devuelve |
| --- | --- | --- | --- |
| `price_lookup` | `model` (1-200 caracteres, obligatorio), `date` (`AAAA-MM-DD`, UTC, por defecto hoy), `promptTokens` (0-10.000.000) | el catálogo de precios **empaquetado** (`src/pricing/catalogo.ts`); nunca `BVSALA_PRICES_FILE` | `priced` o `announced` con `catalogKey`, `lookupDay`, `usdPerMillionTokens`, `inForce` (las fechas del tramo, si las tiene) y `nextPrice` (el precio que el catálogo ya tiene detrás, con las suyas); `unknown_that_day`, sin precio para ese día y con los `recordedPrices` que tengan fecha; `no_price_that_day` con `since`; o `not_in_catalog` con hasta 10 `similar`. Donde toca, `snapshot`, `priceBasis`, `longPromptPrice` y `longPromptRate` (abajo). Siempre `catalogVersion` y una nota |
| `install_plan` | `dir` (absoluto; por defecto `CLAUDE_PROJECT_DIR` o el directorio de trabajo), `stack`, `provider`, `compaction` | lo mismo que `init --json`: `package.json` (el del proyecto y los de `node_modules/<paquete>`, de 1 MB como mucho, y solo si el fichero real se llama así) y la **existencia** de algunos ficheros; las claves, solo por existencia en el entorno del servidor | el mismo JSON que `init --json`, con los avisos en los términos de esta herramienta (en la raíz de un monorepo dice «pass its folder as `dir`», no `--cwd`), más `scope` y `apply` con la línea `npx -y @bivelio/savings-layer@<versión> init --write`, que ejecuta el usuario. Va solo como texto: con `--compaction measure` pasa de 18.000 caracteres. Por encima de 20.000, un error que dice cómo verlo en la terminal |
| `terminal_recipe` | `terminal` (uno de los 21 ids de `doctor`, obligatorio), `port` (1-65535, por defecto 8402) | nada: es la receta de `doctor` para ese terminal, función pura (`recetaDeTerminal`) | las líneas de la receta y la de comprobación, con las rutas como `~/…` |

**Qué precio es el de `price_lookup`.** El último precio de lista publicado que guarda
el catálogo, con la fecha del catálogo:

- **No promete que sea el de hoy ni que el proveedor siga sirviendo el modelo.** El catálogo solo anota dos retirados (gemini-3.5-flash y gemini-3.7-flash, que salen `no_price_that_day`). Los demás que su proveedor ya ha apagado siguen con su último precio, y lo dicen la descripción y la nota de cada precio: «The catalog does not track whether the provider still serves a model: some entries are retired models with their last published price.»
- **`priceBasis`**, donde la cifra no es sin más la tarifa en USD: DeepSeek, «peak-hour rate; off-peak is half»; GLM, «converted from CNY at 7.2 CNY/USD». El catálogo lo sabe en sus comentarios, y un test compara los dos.
- **Una instantánea sin fila propia** recibe el precio de su clave solo si lleva una fecha de calendario entera (`AAAA-MM-DD` o `AAAAMMDD`) que existe y no es futura, ni posterior al día que se pregunta. `snapshot` lo dice: «priced as `<clave>`; the snapshot itself is not verified».
- **No reciben precio**, aunque `precioDeLista` sí se lo dé para tarifar un informe, los alias (`-latest`, `-preview`), los ids con una fecha sin año (`gpt-4-0613`) y las instantáneas con precio propio publicado (`INSTANTANEAS_CON_PRECIO_PROPIO`, con su fuente: gpt-4o-2024-05-13, gpt-4-1106-vision-preview, gpt-4-0125-preview y gpt-3.5-turbo-0613). Salen `not_in_catalog`, con el motivo y la clave más cercana; también el alias de un modelo cuyo precio acabó (`gemini-3.5-flash-latest`), porque de un alias no consta nada.
- **`longPromptPrice`** lleva siempre el precio largo, se haya aplicado o no (`applied`): claude-haiku-5-5 cuesta cinco veces más por encima de 100.000 tokens, y quien no pasa `promptTokens` también tiene que saberlo. En una clave sin tramo largo en el catálogo, `promptTokens` no cambia el precio y `longPromptRate` lo dice.
- **`inForce` y `nextPrice`** enseñan las fechas que constan, con `null` donde no consta. gemini-3.8-flash dobla su precio el 2027-01-01, y la respuesta de diciembre ya lo dice.
- **`fromBasis`** acompaña a una fecha de inicio que el catálogo infiere y no cita. Hoy solo una: la de gpt-5.6-sol, 2026-12-01. Un test la compara con los comentarios del catálogo.

**El mismo contrato que el conector público.** El `price_lookup` de mcp.untwice.com
(`apps/web/lib/mcp`) da los mismos estados, campos y textos para el mismo id el mismo
día. Este añade `scope`, el final de la nota (el gateway y `BVSALA_PRICES_FILE`) y, con
`date`, `announced` y `unknown_that_day` con `recordedPrices`. La web no importa de
`gateway/`, así que cada uno lleva su copia y `test/mcp-paridad-web.test.ts` compara las
respuestas enteras. Cambiar un nombre después de publicar es incompatible: se cambia en
los dos o en ninguno.

**Cuándo da un precio para otro día.** Con `date`, solo si constan los dos lados del
día (`respaldoDelDia`):

- que el precio ya regía: el tramo tiene `vigenteDesde`, o el día no es anterior a la versión del catálogo;
- que seguía rigiendo: el tramo tiene `vigenteHasta`, o el día no pasa de hoy.

Si no constan, `unknown_that_day`, sin precio para ese día. La mayoría de las filas
no tienen fechas, y para ellas `precioDeLista` contesta la tarifa de hoy en cualquier
día: sirve para valorar una petición que existió, no para decirle a un agente lo que
costaba un modelo en 2020. La excepción es un día entre la versión del catálogo y
hoy: sale la última fila publicada, aunque no tenga fechas. Un día futuro de un tramo
con fecha de inicio es `announced`.

**Qué puede salir de un `package.json` por `install_plan`.** Versiones y rangos
semver (64 y 128 caracteres como mucho), y lo que se deduce de él (pila, gestor, si
hay TypeScript). Nada más:

- `install_plan` nunca escribe, instala, ejecuta ni abre un `.env`: su sonda resuelve los enlaces y solo lee un fichero que de verdad se llama `package.json`;
- un JSON roto da un error fijo, sin el mensaje de `JSON.parse`, que cita un trozo del fichero;
- un paquete declarado por URL, etiqueta, ruta o `workspace:` sale como «declared without a version range», porque la URL puede llevar credenciales;
- una ruta de red (`\\servidor\recurso`, `//servidor/recurso`) se rechaza: abrirla sacaría tráfico de la máquina.

Métodos que atiende:

- `initialize`, que negocia la versión entre `2025-06-18`, `2025-03-26` y `2024-11-05`;
- `ping`;
- `tools/list`, con las seis herramientas en una sola página, sin `nextCursor`, y las tres sin gateway primero. Hasta el 17-12-2026 iba de dos en dos: un cliente que no siguiera `nextCursor` (Cursor 3.10, de julio de 2026) solo veía `gateway_status` y `session_costs`, que necesitan un gateway. Ningún cursor vale, porque el servidor no da ninguno;
- `tools/call`.

Los errores siguen la spec:

| Caso | Código |
| --- | --- |
| JSON roto | −32700 |
| No es una petición, o llega un lote | −32600 |
| Método desconocido | −32601 |
| Herramienta desconocida, cursor inválido, `arguments` que no es un objeto, o cualquier argumento en las de gateway | −32602 |
| Un argumento que no vale en las sin gateway (falta, sobra, otro tipo, fuera de rango, un día que no existe, una ruta relativa) | error de herramienta: `isError: true`, con lo que se admite |

**Por qué `isError` y no −32602 (17-12-2026).** El modelo lee el resultado de una
herramienta y puede corregirse; un error de protocolo, el cliente puede no
enseñárselo. Las tres versiones que se negocian (2024-11-05, 2025-03-26 y 2025-06-18)
no lo resuelven, porque son ambiguas: ponen «Invalid input data» entre los errores de
herramienta y también «Invalid arguments» entre los de protocolo. Se elige `isError`
por la 2026-07-28, que sí lo aclara: «Input validation errors (e.g., date in wrong
format, value out of range)» es un error de herramienta, y en los de protocolo ya solo
quedan la herramienta desconocida, la petición mal formada y los fallos del servidor.
La forma del resultado (`content` e `isError`) es la misma en las cuatro.

Las notificaciones no reciben respuesta.

`GET /_bvsala/v1/summary` es una ruta local nueva del gateway, detrás de la
misma verja que las demás:

- solo GET;
- solo un `Host` de loopback;
- detrás de la licencia (402 sin ella).

Es una **suma**: no devuelve ni un `requestId` ni un `responseId`, así que no
sirve para pedir un informe, y la regla del buzón («sin el id no hay informe»)
sigue intacta.

## Gobierno

- **Solo lectura.** Las cuatro anotaciones van fijas en todas las herramientas: `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true` y `openWorldHint: false`. Las de gateway no aceptan argumentos; las sin gateway aceptan argumentos con esquema cerrado (`additionalProperties: false`, solo texto o entero, con sus enums sacados del código: `CAPAS`, `MODOS_DE_COMPACTACION`, `IDS_DE_TERMINAL`), validado a mano antes de hacer nada. Ninguna muta nada ni usa la red (las de gateway solo hablan, por loopback, con el gateway local). (Hasta la fase 4 ninguna aceptaba argumentos.)
- **Solo metadatos.** Las herramientas de gateway devuelven contadores, USD, modelos, ids opacos de sesión y códigos de motivo. Nunca devuelven el prompt, la respuesta, un tool output, ids de petición, de respuesta o de tool call, ni la ruta. Las sin gateway devuelven precios del catálogo, el plan de `init` (que incluye la ruta del proyecto que se pidió y si cada clave está puesta, nunca su valor) y recetas con rutas `~/…`.
- **Solo el gateway local.** `--gateway` tiene que ser `http` de loopback y sin credenciales. Nada habla con BiVelio ni con el proveedor.
- **Mutaciones aplazadas.** Proponer o lanzar experimentos (encender una palanca, un A/B) queda **diferido hasta que exista la API canónica** que los autorice y los audite. Hasta entonces, un agente no tiene por dónde tocar la configuración ni el gasto.

## Límites

- **`session_costs` es una ventana, no la factura**, y lo dice: las últimas peticiones del gateway y como mucho una hora (la nota de la herramienta da las cifras que declara el propio gateway). Desde la 1.2.9 el resumen (`GET /_bvsala/v1/summary`) cuenta **toda petición de inferencia**, pidiera informe o no. Hasta la 1.2.8 solo contaba las que llevaban `x-bvsala-report: 1`, y con Claude Code de fábrica, que no la manda, salía vacío (incidencia del 14-12-2026). El servidor MCP lee la versión del gateway (`/_bvsala/v1/status`) y, si es anterior a la 1.2.9, la nota explica por qué sale vacío y cómo arreglarlo: actualizar bvsala o lanzar Claude Code con `ANTHROPIC_CUSTOM_HEADERS="x-bvsala-report: 1"`. Los informes por petición (`/_bvsala/v1/reports/…`) siguen exigiendo la cabecera: eso no cambia.
- **El gateway no compacta tool outputs.** `lossless-data` corre en el SDK, así que en el gateway `compaction_opportunities` sale casi siempre a cero, con una nota que lo explica, nunca como un ahorro.
- **Una sola instancia.** La URL por defecto es la de `bvsala gateway` (8402). Un gateway arrancado como envoltorio (`bvsala claude`) usa un puerto efímero, y hay que pasarlo con `--port`.
- **La «sesión» es la de Claude Code** (`x-claude-code-session-id`). Sin esa cabecera, las peticiones van a `sessionId: null`.
- **`install_plan` lee el `package.json` de la ruta absoluta que pida el agente**, como `init --cwd`. Dice si cada clave existe en el entorno del servidor MCP (sí o no, nunca el valor; una clave que solo está en un `.env` sale como no puesta) y devuelve la ruta del proyecto.
- **Un enlace duro** a otro fichero que se llame `package.json` no se distingue de uno de verdad: se lee, pero de él solo pueden salir versiones semver.
- **La regla de las rutas de red mira la ruta que se pide**, no adónde llevan los enlaces ni las unidades montadas. No está probada en Windows.
- **`price_lookup` no tiene historia de precios.** El catálogo guarda fechas de muy pocas filas, y de un precio que acabó no guarda desde cuándo regía.
- **El directorio por defecto** de `install_plan` es `CLAUDE_PROJECT_DIR` o el de trabajo del proceso. En Codex, Cursor y VS Code el de trabajo no está comprobado: mejor pasar `dir`.

## Evidencia

`test/mcp-gobernado.test.ts`, 20 tests:

- el marco por stdio: troceado, CRLF, orden, una línea gigante;
- cada código de error;
- `tools/list` en una sola página;
- las anotaciones y que no haya herramientas que muten;
- el loopback;
- las sumas a mano;
- canarios sembrados en ids, ruta y texto libre, de los que no sale ninguno;
- que solo salgan GET a `status` y `summary`;
- una prueba de punta a punta: un gateway de verdad delante de un Anthropic falso, una petición con informe, y el binario `bvsala mcp` leyéndola por stdio.

`test/mcp-sin-gateway.test.ts`, las tres sin gateway, en ocho grupos:

- sin red: un `fetch` espía (el inyectado y el global) no se llama nunca;
- `price_lookup` frente a `listPrice`, fila a fila del catálogo y con el tramo por longitud; el aviso de retirados en cada precio; los ejemplos de la descripción, con modelos activos; `priceBasis` frente a los comentarios del catálogo; las instantáneas con fecha que no existe, futura, sin año o con precio propio, y los alias, sin precio; `longPromptRate`; `longPromptPrice` siempre con su precio; `nextPrice`, y `fromBasis` frente a los comentarios del catálogo; para toda clave y 17 días, del año 0 al 9999, un precio solo si las fechas lo respaldan; los nombres heredados de `Object`; y un `BVSALA_PRICES_FILE` que `listPrice` usa y `price_lookup` no;
- `install_plan` frente a `init --json`, los dos JSON enteros, con el canario `bvk_CANARIO_NO_SALE` en el entorno y en un `.env` sin salir, y la sonda leyendo solo `package.json`;
- canarios en `install_plan`: `package.json` enlazado a un `.env` o a otro fichero, JSON roto, URL con credenciales y versiones que no lo son, sin que salgan ni seis caracteres seguidos;
- `terminal_recipe` igual que `doctor()` para cada uno de los 21 ids y dos puertos;
- el tamaño: el texto de cualquier respuesta, menos de 20.000 caracteres, y el tope del plan impuesto;
- el gobierno: anotaciones, esquemas cerrados, enums desde el código, una sola página con las tres sin gateway primero, `__proto__`, y el error de argumento como `isError` en las tres versiones del protocolo;
- de punta a punta con `tsx gateway/bin.ts mcp` y el puerto del gateway cerrado.
