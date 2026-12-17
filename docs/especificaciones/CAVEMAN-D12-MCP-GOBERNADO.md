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
| `price_lookup` | `model` (1-200 caracteres, obligatorio), `date` (`AAAA-MM-DD`, UTC, por defecto hoy), `promptTokens` (0-10.000.000) | el catálogo de precios **empaquetado** (`src/pricing/catalogo.ts`); nunca `BVSALA_PRICES_FILE` | `priced` con `catalogKey`, `day` y `usdPerMillionTokens`; `no_price_that_day` con `since`; o `not_in_catalog` con hasta 10 `similar`. Siempre `catalogVersion` y una nota: es un precio de lista, no la factura, y no suma primas |
| `install_plan` | `dir` (absoluto; por defecto `CLAUDE_PROJECT_DIR` o el directorio de trabajo), `stack`, `provider`, `compaction` | lo mismo que `init --json`: `package.json` (el del proyecto y los de `node_modules/<paquete>`, de 1 MB como mucho) y la **existencia** de algunos ficheros; las claves, solo por existencia | el JSON de `init --json`, campo a campo, más `apply` con la línea `npx -y @bivelio/savings-layer@<versión> init --write`, que ejecuta el usuario. Va solo como texto: con `--compaction measure` pasa de 18.000 caracteres |
| `terminal_recipe` | `terminal` (uno de los 21 ids de `doctor`, obligatorio), `port` (1-65535, por defecto 8402) | nada: es la receta de `doctor` para ese terminal, función pura (`recetaDeTerminal`) | las líneas de la receta y la de comprobación, con las rutas como `~/…` |

`install_plan` nunca escribe, instala, ejecuta ni abre un `.env`: su sonda del
disco solo lee ficheros que se llaman `package.json`.

Métodos que atiende:

- `initialize`, que negocia la versión entre `2025-06-18`, `2025-03-26` y `2024-11-05`;
- `ping`;
- `tools/list`, paginado de dos en dos con `nextCursor` (seis herramientas, tres páginas); el catálogo se sirve bajo demanda;
- `tools/call`.

Los errores siguen la spec:

| Caso | Código |
| --- | --- |
| JSON roto | −32700 |
| No es una petición, o llega un lote | −32600 |
| Método desconocido | −32601 |
| Herramienta desconocida, argumentos (en las de gateway, cualquiera; en las sin gateway, los que no casan con su esquema) o cursor inválido | −32602 |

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
- **`install_plan` lee el `package.json` de la ruta absoluta que pida el agente**, como `init --cwd`. Dice si cada clave existe (sí o no, nunca el valor) y devuelve la ruta del proyecto.
- **El directorio por defecto** de `install_plan` es `CLAUDE_PROJECT_DIR` o el de trabajo del proceso. En Codex, Cursor y VS Code el de trabajo no está comprobado: mejor pasar `dir`.

## Evidencia

`test/mcp-gobernado.test.ts`, 20 tests:

- el marco por stdio: troceado, CRLF, orden, una línea gigante;
- cada código de error;
- la paginación;
- las anotaciones y que no haya herramientas que muten;
- el loopback;
- las sumas a mano;
- canarios sembrados en ids, ruta y texto libre, de los que no sale ninguno;
- que solo salgan GET a `status` y `summary`;
- una prueba de punta a punta: un gateway de verdad delante de un Anthropic falso, una petición con informe, y el binario `bvsala mcp` leyéndola por stdio.

`test/mcp-sin-gateway.test.ts`, las tres sin gateway, en siete grupos:

- sin red: un `fetch` espía (el inyectado y el global) no se llama nunca;
- `price_lookup` frente a `listPrice`, fila a fila del catálogo, con instantáneas, otros días y el tramo por longitud; y un `BVSALA_PRICES_FILE` que `listPrice` usa y `price_lookup` no;
- `install_plan` campo a campo con `init --json`, con el canario `bvk_CANARIO_NO_SALE` en el entorno y en un `.env` sin salir, y la sonda leyendo solo `package.json`;
- `terminal_recipe` igual que `doctor()` para cada uno de los 21 ids y dos puertos;
- el tamaño: el texto de cualquier respuesta, menos de 20.000 caracteres;
- el gobierno: anotaciones, esquemas cerrados, enums desde el código, tres páginas, `__proto__`;
- de punta a punta con `tsx gateway/bin.ts mcp` y el puerto del gateway cerrado.
