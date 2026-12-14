# Batería de pruebas con API de pago real

Prueba UnTwice (el gateway `bvsala`, el SDK de TypeScript y el cliente de Python)
contra Anthropic de verdad, con una clave de API de un espacio de trabajo de
pruebas. Hasta el 14-12-2026 todo se había probado con un proveedor falso o con
sesiones de suscripción, donde el ahorro acreditable es 0 por diseño.

## Cómo se lanza

```bash
pnpm bateria:api-real                          # enseña el plan y los costes estimados; no lee clave ni gasta
pnpm bateria:api-real --seco                   # ensayo completo contra un proveedor falso; no lee el llavero
pnpm bateria:api-real:fugas                    # el ensayo + la prueba de que la clave no se escapa
pnpm bateria:api-real --autorizo-gasto-real    # LA DE VERDAD: lee la clave y gasta (tope 30 $ por defecto)
```

Antes de la de verdad, una sola vez y por el dueño de la clave:

1. En la consola de Anthropic, un espacio de trabajo solo para pruebas, con un
   **límite de gasto**. Ese es el límite duro; el `--tope-usd` del arnés es un freno.
2. Guardar la clave en el llavero de macOS (la pide por teclado; no queda en el historial):
   `security add-generic-password -U -a "$USER" -s untwice-pruebas-anthropic -w`
3. Opcional, para reproducir el GSM8K publicado con gpt-4o-mini:
   `security add-generic-password -U -a "$USER" -s untwice-pruebas-openai -w`

Recomendado: un humo de céntimos antes de la batería entera,
`pnpm bateria:api-real --autorizo-gasto-real --solo a4,d1 --tope-usd 1`.

Banderas: `--tope-usd N`, `--gateway-bin RUTA` (prueba un build local en vez del
publicado, p. ej. la 1.2.9), `--largo` (añade la sesión de 60 min), `--sin-directo`,
`--directo-primero`, `--solo a1,b2`, `--grupos a,c`, `--dir-trabajo`, `--informe`, `--claude-bin`,
`--version-publicada`, `--puerto-base`. Están descritas al principio de `arnes.ts`.

## La clave

- Solo la lee `secretos.ts`, en tiempo de ejecución, con
  `security find-generic-password -s untwice-pruebas-anthropic -w`, y solo con
  `--autorizo-gasto-real`.
- Vive en memoria y sale únicamente hacia el **entorno** del proceso hijo que la
  usa (Claude Code, los clientes del SDK, el arnés de GSM8K, el cliente de Python).
  El gateway no la recibe: la credencial viaja en las cabeceras del cliente.
- Nunca va a argv, a un fichero ni a un log. Ningún hijo hereda la salida estándar:
  todo pasa por un filtro que borra el valor exacto de la clave y cualquier cosa con
  forma de `sk-…`, `Bearer …`, `x-api-key` o `authorization`.
- Lo que un hijo escribe él mismo en disco no pasa por ese filtro. Por eso, al
  acabar, el arnés **barre** la carpeta de trabajo, `benchmarks/out/gsm8k/` y el
  informe, y tacha la clave o cualquier trozo suyo de 16 caracteres o más. Si tacha
  algo lo dice en pantalla (solo la ruta): esa clave hay que darla por expuesta.
  No barre el `TMPDIR` del sistema.
- Antes de arrancar cada gateway comprueba que el puerto está libre y que quien
  contesta es su propio hijo: nunca manda la clave a un proceso ajeno que ya
  escuchara en ese puerto.
- Límite conocido: una variable de entorno la puede leer el mismo usuario del Mac
  (`ps -E`) mientras el hijo vive. Por eso la clave es de un espacio de pruebas con
  límite, y conviene revocarla al acabar.

## El tope de gasto

Antes de cada caso se comprueba que su coste estimado cabe en lo que queda; dentro
del caso manda su techo (`--max-budget-usd` de Claude Code, `--presupuesto` del
arnés de GSM8K o el freno del cliente), que nunca supera lo que queda. Tras cada
caso se suma el coste medido y se imprime el acumulado. Si un caso no deja un
contador fiable (la sesión de Claude Code no escribe su línea de resultado, la
corta el plazo, el cliente no devuelve nada), se apunta su techo entero y el
informe lo marca como «NO medido».

Además, cada sesión de Claude Code lleva un vigilante en vivo: el arnés suma el
`usage` de cada mensaje según sale y para la sesión si pasa del techo + 25 %
(`--max-budget-usd` solo se comprueba entre turnos, y varios subagentes gastan a
la vez). Es un suelo, no una garantía: una respuesta muy larga puede pasarse antes
de que su `usage` aparezca. El límite duro sigue siendo el de la consola.

Si un caso sale «NO VÁLIDO» (la sesión no usó la clave de API), la batería se para
ahí y no lanza nada más.

## Los casos

| Grupo | Qué prueba |
|---|---|
| a | Claude Code con clave de API por el gateway y en directo: Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5, 3 subagentes, la misma tarea dos veces y una respuesta larga de Fable. Sin cortes, recibo = factura, ahorro acreditado por defecto. |
| b | Las opciones del gateway para tráfico con clave, con y sin cada una: rebaja de TTL de caché (la única encendida por defecto), coalescencia, palancas apagadas, solo-observar, techo de esfuerzo y modelo hermano. |
| c | El SDK de TypeScript: el arnés publicado de GSM8K contra Anthropic y, con clave de OpenAI, contra gpt-4o-mini; y el paquete publicado como middleware del SDK oficial. |
| d | El cliente de Python contra el gateway. |
| e | Aguante: 60 minutos de peticiones periódicas (`--largo`). |

**Sesgo de orden.** En cada par (por el gateway / en directo, opción / control) el
segundo brazo puede leer de la caché de Anthropic lo que el primero pagó por
escribir. El informe lo avisa, enseña los tokens de caché de cada brazo y da la
misma comparación sin el efecto de la caché. `--directo-primero` invierte el orden
en el grupo a: con dos tiradas, una en cada orden, el sesgo se ve.

`pnpm bateria:api-real` imprime la matriz con el coste estimado de cada caso.

## Qué deja

- El informe, en español llano: `~/Documents/unTwice/incidencias/<fecha>-bateria-api-real.md`
  (en seco, dentro de la carpeta de trabajo y marcado como ensayo).
- La carpeta de trabajo (`benchmarks/out/bateria-api-real/…`, que git ignora): logs
  ya filtrados, `resultados.json`, `pids.txt`, los proyectos de las sesiones y un
  HOME aislado. No toca `~/.bvsala`, `~/.bvsala-f0` ni la configuración de Claude Code.

## Ficheros

- `arnes.ts` — el orquestador. `casos.ts` — la matriz y cada caso. `tareas.ts` — las tareas de Claude Code.
- `secretos.ts` — la clave y el filtro. `gasto.ts` — el tope. `precios.ts` — precios de lista para el contador.
- `procesos.ts` — hijos con entorno explícito y salida filtrada. `informe.ts` — el informe.
- `clientes/` — los clientes que hablan con el proveedor o el gateway.
- `seco/` — el proveedor falso, el Claude Code de mentira y el `security` de mentira.
- `prueba-de-fugas.ts` — la prueba de que la clave no aparece en ninguna salida, fichero ni `ps`.
- `test/bateria-api-real.test.ts` — pruebas del filtro, del tope y de la lectura de contadores.
