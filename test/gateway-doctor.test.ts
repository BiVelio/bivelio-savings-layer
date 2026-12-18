import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { doctor } from "../gateway/doctor.js";
import { envoltorioDe } from "../gateway/envoltorios.js";

const HOME = "/casa/prueba";
const PUERTO = 8402;

/** Un doctor sin sistema debajo: nada en PATH, ninguna config. */
function vacio(extra: Parameters<typeof doctor>[1] = {}) {
  // `env: {}`: el entorno de quien lanza los tests (que puede tener
  // ANTHROPIC_BASE_URL puesta por `bvsala claude`) no entra en el informe.
  return doctor(PUERTO, { home: HOME, path: "", existe: () => false, enPath: () => false, env: {}, ...extra });
}

/** La sección del informe de un terminal (desde su cabecera `» id:` hasta la siguiente). */
function seccion(texto: string, id: string): string {
  const trozos = texto.split(/^» /m);
  const s = trozos.find((t) => t.startsWith(`${id}:`));
  if (!s) throw new Error(`sin sección para ${id}`);
  return s;
}

const IDS = [
  "claude",
  "codex",
  "opencode",
  "kilo",
  "copilot",
  "aider",
  "goose",
  "crush",
  "qwen",
  "droid",
  "cline",
  "continue",
  "vscode-copilot",
  "gemini",
  "cursor",
];
/** Los que el gateway mide y cuya línea de comprobación es la de /v1/messages. */
const IDS_MESSAGES = ["claude", "opencode", "kilo", "aider", "goose", "crush", "qwen", "droid", "cline", "continue", "vscode-copilot"];

describe("bvsala doctor — detección por existencia", () => {
  it("con nada instalado, nadie está detectado pero todos llevan receta", async () => {
    const { texto, detectados } = await vacio();
    expect(detectados).toEqual([]);
    for (const id of IDS) {
      const s = seccion(texto, id);
      expect(s).toMatch(
        /^(claude|codex|opencode|kilo|copilot|aider|goose|crush|qwen|droid|continue|gemini|cursor): not detected|^(cline|vscode-copilot): no automatic detection/,
      );
    }
  });

  it("detecta por binario en PATH", async () => {
    const { texto, detectados } = await vacio({ enPath: (bin) => bin === "opencode" || bin === "goose" });
    expect(detectados).toEqual(["opencode", "goose"]);
    expect(seccion(texto, "opencode")).toContain("detected — binary `opencode` on PATH");
    expect(seccion(texto, "goose")).toContain("detected — binary `goose` on PATH");
    expect(seccion(texto, "crush")).toContain("not detected");
  });

  it("detecta por config de usuario, y solo imprime la ruta", async () => {
    const rutaQwen = join(HOME, ".qwen", "settings.json");
    const { texto, detectados } = await vacio({ existe: (r) => r === rutaQwen });
    expect(detectados).toEqual(["qwen"]);
    expect(seccion(texto, "qwen")).toContain(`config present: ${rutaQwen}`);
  });

  it("~/.codex/auth.json cuenta como detección de Codex y se declara como «solo existencia»", async () => {
    const rutaAuth = join(HOME, ".codex", "auth.json");
    const { texto, detectados } = await vacio({ existe: (r) => r === rutaAuth });
    expect(detectados).toEqual(["codex"]);
    const s = seccion(texto, "codex");
    expect(s).toContain(`config present: ${rutaAuth}`);
    expect(s).toContain(`${rutaAuth}: bvsala doctor only checks whether it exists; nothing ever reads it.`);
  });

  it("el buscador por defecto recorre el PATH con `existe`, directorio a directorio, sin spawn", async () => {
    const sondeadas: string[] = [];
    const { detectados } = await doctor(PUERTO, {
      home: HOME,
      path: ["/usr/local/bin", "/opt/herramientas/bin"].join(process.platform === "win32" ? ";" : ":"),
      existe: (r) => {
        sondeadas.push(r);
        return r === join("/opt/herramientas/bin", "crush");
      },
    });
    expect(detectados).toEqual(["crush"]);
    expect(sondeadas).toContain(join("/usr/local/bin", "claude"));
    expect(sondeadas).toContain(join("/opt/herramientas/bin", "droid"));
    // Las extensiones de editor no tienen binario que buscar.
    expect(sondeadas.some((r) => r.endsWith("cline") || r.endsWith("vscode-copilot"))).toBe(false);
  });

  it("rechaza un puerto imposible", async () => {
    await expect(doctor(0, { home: HOME })).rejects.toThrow(RangeError);
    await expect(doctor(70000, { home: HOME })).rejects.toThrow(RangeError);
  });
});

describe("bvsala doctor — la forma exacta del base URL por terminal", () => {
  it("opencode, Kilo, Crush, Cline y Continue llevan /v1", async () => {
    const { texto } = await vacio();
    for (const id of ["opencode", "kilo", "crush", "cline", "continue"]) {
      expect(seccion(texto, id), id).toContain("http://127.0.0.1:8402/v1");
    }
  });

  it("Goose, Qwen Code y Droid van SIN /v1", async () => {
    const { texto } = await vacio();
    for (const id of ["goose", "qwen", "droid"]) {
      const s = seccion(texto, id);
      expect(s, id).toContain("http://127.0.0.1:8402");
      expect(s, id).not.toContain("8402/v1");
    }
  });

  it("cada terminal apunta al puerto que le pasan", async () => {
    const { texto } = await doctor(51234, { home: HOME, path: "", existe: () => false, enPath: () => false });
    expect(seccion(texto, "opencode")).toContain('"baseURL": "http://127.0.0.1:51234/v1"');
    expect(seccion(texto, "crush")).toContain("--base-url http://127.0.0.1:51234/v1 ");
    expect(seccion(texto, "goose")).toContain("ANTHROPIC_HOST=http://127.0.0.1:51234 ");
    expect(seccion(texto, "qwen")).toContain("ANTHROPIC_BASE_URL=http://127.0.0.1:51234 ");
    expect(seccion(texto, "droid")).toContain('"baseUrl": "http://127.0.0.1:51234"');
    expect(texto).not.toContain("8402");
  });

  it("ninguna URL del informe termina en barra ni encadena /v1/v1", async () => {
    const { texto } = await vacio();
    const urls = texto.match(/http:\/\/127\.0\.0\.1:8402[^\s"]*/g) ?? [];
    expect(urls.length).toBeGreaterThan(0);
    // Solo estas formas legales, y ninguna acaba en barra. La ruta completa
    // `/v1/messages` es solo del BYOK de VS Code, que la usa tal cual. e2e
    // 1.2.4 · más los prefijos propios de los upstream OpenAI-compatibles (el
    // gateway reenvía la ruta tal cual: test/recetas-openai-por-upstream.test.ts).
    const legales = new Set([
      "http://127.0.0.1:8402",
      "http://127.0.0.1:8402/v1",
      "http://127.0.0.1:8402/backend-api/codex",
      "http://127.0.0.1:8402/v1/messages",
      "http://127.0.0.1:8402/compatible-mode/v1",
      "http://127.0.0.1:8402/api/paas/v4",
      "http://127.0.0.1:8402/v1beta/openai",
      "http://127.0.0.1:8402/api/v1",
    ]);
    for (const u of urls) {
      expect(legales.has(u), u).toBe(true);
      expect(u.endsWith("/"), u).toBe(false);
    }
    expect(texto).not.toContain("http://127.0.0.1:8402/v1/v1");
  });

  it("Claude Code y Codex remiten a sus envoltorios", async () => {
    const { texto } = await vacio();
    expect(seccion(texto, "claude")).toContain("use `bvsala claude`");
    // La forma manual, como docs/terminales/claude-code.md (la variable solo cambia algo antes de Claude Code v2.1.304).
    expect(seccion(texto, "claude")).toMatch(/by hand: ENABLE_TOOL_SEARCH=true ANTHROPIC_BASE_URL=http:\/\/127\.0\.0\.1:\d+ claude/);
    expect(readFileSync(new URL("../docs/terminales/claude-code.md", import.meta.url), "utf8")).toContain(
      "ENABLE_TOOL_SEARCH=true ANTHROPIC_BASE_URL=http://127.0.0.1:8402 claude",
    );
    expect(seccion(texto, "codex")).toContain("use `bvsala codex`");
  });

  it("todas las secciones del dialecto Messages llevan su línea de comprobación contra el log del gateway", async () => {
    const { texto } = await vacio();
    for (const id of IDS_MESSAGES) {
      const s = seccion(texto, id);
      expect(s, id).toContain("check: the gateway log must show `[gateway] POST /v1/messages …`");
      expect(s, id).toContain("if you see `/v1/v1/messages`, there is one /v1 too many");
    }
  });

  it("cierra con la regla BYOK y el puntero a docs/terminales/", async () => {
    const { texto } = await vacio();
    expect(texto).toContain("BYOK rule");
    expect(texto).toContain("API key");
    expect(texto).toMatch(/OAuth of a Claude Pro\/Max subscription/);
    // paquete-H1 · la URL entera, no la ruta relativa que nadie podía abrir.
    expect(texto).toContain("Per-terminal guides: https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md#index");
    expect(texto).not.toMatch(/(?<!https:\/\/github\.com\/BiVelio\/bivelio-savings-layer\/blob\/main\/)docs\/terminales/);
  });

  it("dice que el gateway arranca sin claves (modo Community) y que a la suscripción no se le acredita ahorro", async () => {
    // Open core: el doctor imprime recetas que acaban en `bvsala gateway`, y
    // quien las siga arranca sin ninguna clave, con todas las palancas locales.
    // A2-14 · la comisión es un plan cerrado y no hay licencia por asiento que
    // pagar para usar el gateway: el doctor ya no habla de ninguna de las dos.
    const { texto } = await vacio();
    expect(texto).toContain("COMMUNITY");
    expect(texto).toContain("no saving is credited on that traffic");
    expect(texto).not.toMatch(/commission|per-seat license/);
    expect(texto).not.toContain("but not billed");
  });
});

describe("bvsala doctor — Python, o cualquier lenguaje, por el base URL del SDK", () => {
  it("OpenAI: arranca su propio gateway, base_url CON /v1, y pide include_usage para medir el stream", async () => {
    const { texto } = await vacio();
    const s = seccion(texto, "python-openai");
    expect(s).toContain('OpenAI(base_url="http://127.0.0.1:8402/v1")');
    expect(s).toContain('new OpenAI({ baseURL: "http://127.0.0.1:8402/v1" })');
    expect(s).toContain("--upstream openai");
    expect(s).toContain('stream_options={"include_usage": True}');
    // Su comprobación mira la ruta de Chat Completions, no la de Messages.
    expect(s).toContain("check: the gateway log must show `[gateway] POST /v1/chat/completions …`");
    expect(s).toContain("`/v1/v1/chat/completions`, there is one /v1 too many");
  });

  it("Anthropic: el upstream por defecto, base_url SIN /v1", async () => {
    const { texto } = await vacio();
    const s = seccion(texto, "python-anthropic");
    expect(s).toContain('Anthropic(base_url="http://127.0.0.1:8402")');
    expect(s).not.toContain("8402/v1");
    expect(s).toContain("check: the gateway log must show `[gateway] POST /v1/messages …`");
  });

  it("los dos dicen que no se detectan (cualquier lenguaje) y jamás cuentan como detectados", async () => {
    const { texto, detectados } = await doctor(PUERTO, { home: HOME, path: "/bin", existe: () => true });
    for (const id of ["python-openai", "python-anthropic"]) {
      expect(seccion(texto, id), id).toMatch(new RegExp(`^${id}: no detection: any language`));
      expect(detectados).not.toContain(id);
    }
  });

  it("cierra diciendo qué mide el gateway en cualquier lenguaje, y qué no", async () => {
    const { texto } = await vacio();
    expect(texto).toContain("Any language through the gateway");
    expect(texto).toContain("its log line says when one is not metered");
  });

  it("el puerto que le pasan llega también al arranque de las recetas", async () => {
    const { texto } = await doctor(51234, { home: HOME, path: "", existe: () => false, enPath: () => false });
    expect(seccion(texto, "python-openai")).toContain("bvsala gateway --upstream openai --port 51234");
    expect(seccion(texto, "python-anthropic")).toContain("bvsala gateway --port 51234");
  });
});

describe("bvsala doctor — los agentes de 2026 (docs/investigacion/2026-09-27/agentes-de-codigo.md)", () => {
  it("opencode y Kilo remiten a sus envoltorios por config inline, sin escribir en disco", async () => {
    const { texto } = await vacio();
    expect(seccion(texto, "opencode")).toContain("use `bvsala opencode`");
    expect(seccion(texto, "opencode")).toContain("OPENCODE_CONFIG_CONTENT");
    const kilo = seccion(texto, "kilo");
    expect(kilo).toContain("use `bvsala kilo`");
    expect(kilo).toContain("KILO_CONFIG_CONTENT");
    expect(kilo).toContain('"baseURL": "http://127.0.0.1:8402/v1"');
    // El proveedor por defecto de Kilo es su propia pasarela: no pasa por aquí, y se dice.
    expect(kilo).toContain("Kilo Gateway");
    expect(kilo).not.toContain("[inferred");
  });

  it("Copilot CLI: solo BYOK; anthropic SIN /v1 con envoltorio, openai CON /v1 a mano y marcado sin validar", async () => {
    const s = seccion((await vacio()).texto, "copilot");
    expect(s).toContain("only with your own provider key (BYOK)");
    expect(s).toContain("anthropic type: use `bvsala copilot`");
    expect(s).toContain("COPILOT_PROVIDER_TYPE=anthropic COPILOT_PROVIDER_BASE_URL=http://127.0.0.1:8402 ");
    expect(s).toContain("openai type [not validated]: COPILOT_PROVIDER_BASE_URL=http://127.0.0.1:8402/v1 ");
    expect(s).toContain("--upstream openai");
    expect(s).toContain("426");
  });

  it("Aider: ANTHROPIC_API_BASE sin /v1, OpenAI por BVSALA_GATEWAY_UPSTREAM y el aviso del usage en stream", async () => {
    const s = seccion((await vacio()).texto, "aider");
    expect(s).toContain("use `bvsala aider`");
    expect(s).toContain("ANTHROPIC_API_BASE=http://127.0.0.1:8402 aider");
    expect(s).toContain("BVSALA_GATEWAY_UPSTREAM=openai bvsala aider");
    expect(s).toContain("OPENAI_API_BASE=http://127.0.0.1:8402/v1");
    expect(s).toContain("BVSALA_GATEWAY_USAGE_INJECT=1");
  });

  it("Continue: apiBase CON /v1 en ~/.continue/config.yaml", async () => {
    const s = seccion((await vacio()).texto, "continue");
    expect(s).toContain(join(HOME, ".continue", "config.yaml"));
    expect(s).toContain("apiBase: http://127.0.0.1:8402/v1");
    expect(s).toContain("provider: anthropic");
  });

  it("Copilot en VS Code: Custom Endpoint con la ruta completa, y lo que el BYOK no cubre", async () => {
    const s = seccion((await vacio()).texto, "vscode-copilot");
    expect(s).toContain('"url": "http://127.0.0.1:8402/v1/messages"');
    expect(s).toContain("inline suggestions and embeddings stay on GitHub");
  });

  it("Gemini CLI y Cursor: recetas con su base URL propio, y lo que no puede medirse se dice", async () => {
    const { texto } = await vacio();
    const gemini = seccion(texto, "gemini");
    expect(gemini).toContain("bvsala gemini");
    expect(gemini).toContain("GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:8402");
    expect(gemini).toContain("--upstream gemini");
    const cursor = seccion(texto, "cursor");
    expect(cursor).toContain("OpenAI API Base URL");
    expect(cursor).toContain("http://127.0.0.1:8402/v1");
    expect(cursor).toContain("through Cursor's servers");
  });

  it("Codex se comprueba con su propia ruta (Responses), no con la de Messages", async () => {
    const s = seccion((await vacio()).texto, "codex");
    expect(s).toContain("POST /v1/responses");
    expect(s).toContain("POST /backend-api/codex/responses");
    expect(s).not.toContain("POST /v1/messages");
  });
});

describe("bvsala doctor — cada comprobación es la de su terminal, y todo el informe va en inglés", () => {
  /** La línea `check:` de una sección, o null si no lleva. */
  function comprobacion(texto: string, id: string): string | null {
    return seccion(texto, id).split("\n").find((l) => l.trimStart().startsWith("check:")) ?? null;
  }

  it("⛔ el informe no mezcla español: ni tildes ni palabras sueltas (auditoría de medios, m30)", async () => {
    // «Claude Desktop (MCP: estado y coste de la sesión)» salía así en un
    // informe que es inglés de la primera línea a la última.
    const { texto } = await doctor(PUERTO, { home: HOME, path: "/bin", existe: () => true });
    expect(texto).not.toMatch(/[áéíóúñÁÉÍÓÚÑ¿¡]/);
    expect(texto).not.toMatch(/\b(estado|coste|sesión|sesion|terminales? instalad|comprobar|receta|clave|medid[oa]s?)\b/i);
    expect(seccion(texto, "claude-desktop")).toContain("Claude Desktop (MCP: session status and cost)");
  });

  it("⛔ Claude Desktop (solo MCP) no lleva línea de comprobación: no manda inferencia por el gateway", async () => {
    const { texto } = await vacio();
    expect(comprobacion(texto, "claude-desktop")).toBeNull();
    expect(seccion(texto, "claude-desktop")).not.toContain("POST /v1/messages");
  });

  it("⛔ los que hablan Chat Completions se comprueban con /v1/chat/completions, nunca con /v1/messages", async () => {
    const { texto } = await vacio();
    for (const id of ["ollama-local", "openai-compat-cn", "python-openai", "cursor"]) {
      const c = comprobacion(texto, id);
      expect(c, id).not.toBeNull();
      expect(c, id).toContain("POST /v1/chat/completions");
      expect(c, id).not.toContain("/v1/messages");
    }
    // Un modelo local no tiene precio de lista: la línea que hay que buscar es
    // la que el gateway escribe de verdad, con su motivo.
    expect(comprobacion(texto, "ollama-local")).toContain('not metered: model "…" has no list price in the catalog');
  });

  it("Gemini CLI se comprueba con la ruta de su protocolo", async () => {
    const c = comprobacion((await vacio()).texto, "gemini");
    expect(c).toContain("/v1beta/models/<model>:streamGenerateContent");
    expect(c).not.toContain("/v1/messages");
  });

  it("Aider nombra las dos rutas (Anthropic por defecto, OpenAI con su upstream) y Claude Code con DeepSeek la de Messages", async () => {
    const { texto } = await vacio();
    expect(comprobacion(texto, "aider")).toContain("POST /v1/chat/completions");
    expect(comprobacion(texto, "claude-via-deepseek")).toContain("`[gateway] POST /v1/messages …`");
  });

  it("ninguna sección lleva más de una línea de comprobación, y solo Claude Desktop va sin ella", async () => {
    const { texto } = await vacio();
    const ids = texto.split(/^» /m).slice(1).map((t) => t.slice(0, t.indexOf(":")));
    expect(ids.length).toBeGreaterThanOrEqual(20);
    const sin: string[] = [];
    for (const id of ids) {
      const n = seccion(texto, id).split("\n").filter((l) => l.trimStart().startsWith("check:")).length;
      expect(n, id).toBeLessThanOrEqual(1);
      if (n === 0) sin.push(id);
    }
    expect(sin).toEqual(["claude-desktop"]);
  });
});

describe("bvsala doctor — jamás contenido, solo rutas", () => {
  it("aunque todo exista, el informe no lleva nada que no sea una ruta", async () => {
    // `existe` responde que sí a todo: el doctor debe listar rutas y nada más.
    const { texto, detectados } = await doctor(PUERTO, {
      home: HOME,
      path: "/bin",
      existe: () => true,
    });
    expect(detectados).toEqual([
      "claude",
      "codex",
      "opencode",
      "kilo",
      "copilot",
      "aider",
      "goose",
      "crush",
      "qwen",
      "droid",
      "continue",
      "gemini",
      "cursor",
    ]);
    for (const ruta of [
      join(HOME, ".config", "opencode", "opencode.json"),
      join(HOME, ".config", "goose", "config.yaml"),
      join(HOME, ".config", "crush", "crushrc"),
      join(HOME, ".qwen", "settings.json"),
      join(HOME, ".factory", "settings.json"),
      join(HOME, ".codex", "config.toml"),
      join(HOME, ".codex", "auth.json"),
      join(HOME, ".config", "kilo", "kilo.json"),
      join(HOME, ".copilot", "config.json"),
      join(HOME, ".aider.conf.yml"),
      join(HOME, ".continue", "config.yaml"),
      join(HOME, ".gemini", "settings.json"),
      join(HOME, ".cursor"),
    ]) {
      expect(texto).toContain(ruta);
    }
    // Nada con pinta de credencial: ni prefijos de clave seguidos de material, ni un Bearer con token.
    expect(texto).not.toMatch(/sk-ant-[A-Za-z0-9_-]+|bvk_[A-Za-z0-9_-]+|Bearer\s+[A-Za-z0-9._-]{20,}/);
  });

  it("el módulo solo importa `existsSync` de node:fs, y nada de procesos", () => {
    const fuente = readFileSync(
      fileURLToPath(new URL("../gateway/doctor.ts", import.meta.url)),
      "utf8",
    );
    const imports = [...fuente.matchAll(/^import\s+(.+?)\s+from\s+"([^"]+)";$/gm)].map((m) => [m[1], m[2]]);
    expect(imports).toEqual([
      ["{ existsSync }", "node:fs"],
      ["{ homedir }", "node:os"],
      ["{ delimiter, join }", "node:path"],
      // 1.2.9 · el fichero de precios puestos a mano (BVSALA_PRICES_FILE): es
      // configuración de bvsala, no de un terminal, y quien lo lee y lo valida
      // es su módulo, no este. De node:fs aquí sigue entrando solo existsSync.
      // 15-12-2026 · `filaDeCatalogo` en vez de `tienePrecioDeCatalogo`: una
      // fila retirada (conocida y hoy sin precio) también es IGNORADA.
      ["{ filaDeCatalogo }", "../src/pricing/catalogo.js"],
      ["{ VARIABLE_DE_PRECIOS, describirPrecio, leerFicheroDePrecios, type LecturaDePrecios }", "../src/pricing/precios-del-usuario.js"],
      // SUM-02 · el aviso de un Node sin arreglos: mira el número de versión y una variable, nada del disco.
      ["{ avisoDeNode }", "./node-sin-arreglo.js"],
      // 1.2.4 · las frases comunes del paquete: solo texto, y ese módulo no importa nada.
      // Verificación final de la 1.2.4: más la dependencia que trae la clave, partida con enLineas.
      // 1.2.4 · más la frase de la clave de servicio: Medir = sin clave; pago, como la 1.2.3.
      // 15-12-2026 (paquete-H1) · más las URL de las guías por terminal, que
      // sustituyen a la ruta relativa «docs/terminales/…»: también solo texto.
      ["{ FRASE_CLAVE_DE_SERVICIO_Y_PALANCAS, FRASE_DEPENDENCIA_GATEWAY, FRASE_PALANCAS_GATEWAY, GUIA_CLAUDE_CODE_A_MANO, GUIA_INDICE, GUIA_PRECIOS_A_MANO, LO_QUE_ANADE_LA_NUBE, enLineas }", "./textos-publicos.js"],
    ]);
    expect(fuente).not.toMatch(/node:child_process|node:fs\/promises/);
    const textos = readFileSync(fileURLToPath(new URL("../gateway/textos-publicos.ts", import.meta.url)), "utf8");
    expect(textos).not.toMatch(/^import\s/m);
  });
});

describe("e2e 1.2.4 · lo que el doctor imprime coincide con las guías y con lo que hace el envoltorio", () => {
  const guia = (nombre: string): string =>
    readFileSync(new URL(`../docs/terminales/${nombre}`, import.meta.url), "utf8");
  /** Los bloques ```json de una guía, ya parseados. */
  const bloquesJson = (md: string): unknown[] =>
    [...md.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]!) as unknown);
  /** El bloque JSON de una sección del doctor: de la línea `{` a la `}` final. */
  const jsonDelDoctor = (s: string): unknown => {
    const lineas = s.split("\n").map((l) => l.replace(/^  /, ""));
    const ini = lineas.indexOf("{");
    const fin = lineas.lastIndexOf("}");
    return JSON.parse(lineas.slice(ini, fin + 1).join("\n")) as unknown;
  };

  it("Codex: la receta a mano dice que ese gateway necesita --upstream openai (sin él, la clave de OpenAI iría a Anthropic)", async () => {
    const s = seccion((await vacio()).texto, "codex");
    expect(s).toContain("a gateway started without --upstream forwards to api.anthropic.com");
    expect(s).toContain("bvsala gateway --upstream openai --port 8402, then codex -c openai_base_url=http://127.0.0.1:8402/v1");
    expect(s).toContain(
      "bvsala gateway --upstream https://chatgpt.com --port 8402, then codex -c openai_base_url=http://127.0.0.1:8402/backend-api/codex",
    );
    // Las dos líneas del envoltorio nombran su upstream.
    expect(s).toMatch(/API key +→ upstream openai, +openai_base_url=http:\/\/127\.0\.0\.1:8402\/v1/);
  });

  it("Gemini: `bvsala gemini` usa un puerto efímero; el del doctor es solo para la receta a mano", async () => {
    const s = seccion((await vacio()).texto, "gemini");
    const unComando = s.split("\n").filter((l) => l.includes("one command") || l.includes("GOOGLE_GEMINI_BASE_URL at it"));
    expect(unComando.join(" ")).toContain("ephemeral port");
    expect(unComando.join(" ")).not.toContain("127.0.0.1:8402");
    expect(s).toContain("manual: start `bvsala gateway --upstream gemini --port 8402`");
  });

  it("Qwen Code: una sola clave en doctor, envoltorio y guía — security.auth.selectedType, nunca selectedType en la raíz", async () => {
    // QwenLM/qwen-code v0.28.3: settingsSchema.ts → security.auth.selectedType;
    // la clave plana antigua era selectedAuthType (migración v1→v2).
    const s = seccion((await vacio()).texto, "qwen");
    expect(s).toContain('"security": { "auth": { "selectedType": "anthropic" } }');
    expect(s).toContain("has security.auth.selectedType: anthropic");
    expect(s).not.toMatch(/with selectedType = anthropic|has selectedType: anthropic/);
    // Qwen Code no tiene modelo Anthropic por defecto.
    expect(s).toContain("ANTHROPIC_MODEL");
    const nota = envoltorioDe("qwen", 8402, []).nota ?? "";
    expect(nota).toContain('`security.auth.selectedType: "anthropic"`');
    expect(nota).toContain("ANTHROPIC_MODEL");
    const md = guia("qwen-code.md");
    expect(bloquesJson(md)).toEqual([{ security: { auth: { selectedType: "anthropic" } } }]);
    expect(md).toContain("A top-level\n`\"selectedType\"` is not read");
    expect(md).not.toMatch(/the key verified in S3 is/);
    expect(md).not.toMatch(/outside the catalog on\s+purpose/);
  });

  it("Droid: el bloque de la guía es el mismo JSON que imprime el doctor, con model y displayName", async () => {
    const s = seccion((await vacio()).texto, "droid");
    const delDoctor = jsonDelDoctor(s);
    expect(delDoctor).toEqual({
      customModels: [
        {
          model: "<Anthropic model id>",
          displayName: "<display name>",
          provider: "anthropic",
          baseUrl: "http://127.0.0.1:8402",
          apiKey: "<your Anthropic API key>",
        },
      ],
    });
    expect(bloquesJson(guia("droid.md"))).toEqual([delDoctor]);
  });
});

describe("1.2.9 · ANTHROPIC_BASE_URL apuntando a un gateway apagado", () => {
  const con = (env: NodeJS.ProcessEnv, sonda: "gateway" | "otro" | "nadie", llamadas: string[] = []) =>
    vacio({
      env,
      sondear: async (origen) => {
        llamadas.push(origen);
        return sonda;
      },
    });

  it("sin la variable, el informe no dice nada de ella y no se sondea nada", async () => {
    const llamadas: string[] = [];
    const { texto } = await con({}, "nadie", llamadas);
    expect(texto).not.toContain("ANTHROPIC_BASE_URL points at");
    expect(llamadas).toEqual([]);
  });

  it("puerto local donde no contesta nadie: aviso ARRIBA, con el síntoma y el arreglo en una línea", async () => {
    const llamadas: string[] = [];
    const { texto } = await con({ ANTHROPIC_BASE_URL: "http://127.0.0.1:19150" }, "nadie", llamadas);
    expect(llamadas).toEqual(["http://127.0.0.1:19150"]);
    expect(texto).toContain("⚠ ANTHROPIC_BASE_URL points at http://127.0.0.1:19150 and NO gateway answers there.");
    expect(texto).toContain("retry for about three minutes");
    expect(texto).toContain('"API Error: Connection refused"');
    expect(texto).toMatch(/^ {2}fix: unset ANTHROPIC_BASE_URL {3}\(and start sessions with `bvsala claude`/m);
    expect(texto).toContain("or start the gateway that URL expects: bvsala gateway --port 19150");
    // Arriba: antes de la primera receta de terminal.
    expect(texto.indexOf("NO gateway answers")).toBeLessThan(texto.indexOf("» claude:"));
  });

  it("localhost y [::1] también son esta máquina", async () => {
    for (const url of ["http://localhost:19151", "http://[::1]:19151/"]) {
      const { texto } = await con({ ANTHROPIC_BASE_URL: url }, "nadie");
      expect(texto, url).toContain("NO gateway answers there");
    }
  });

  it("si contesta un gateway bvsala, lo dice y no alarma", async () => {
    const { texto } = await con({ ANTHROPIC_BASE_URL: "http://127.0.0.1:8402" }, "gateway");
    expect(texto).toContain("ANTHROPIC_BASE_URL points at http://127.0.0.1:8402: a bvsala gateway answers there.");
    expect(texto).not.toContain("⚠ ANTHROPIC_BASE_URL");
  });

  it("si contesta otra cosa (un proxy del usuario), lo dice sin llamarlo error", async () => {
    const { texto } = await con({ ANTHROPIC_BASE_URL: "http://127.0.0.1:4000" }, "otro");
    expect(texto).toContain("something answers there, but it is not a bvsala gateway");
    expect(texto).not.toContain("NO gateway answers");
  });

  it("un host que no es esta máquina NO se sondea: el doctor no sale de aquí", async () => {
    const llamadas: string[] = [];
    const { texto } = await con({ ANTHROPIC_BASE_URL: "https://proxy.empresa.example/anthropic" }, "nadie", llamadas);
    expect(llamadas).toEqual([]);
    expect(texto).toContain("ANTHROPIC_BASE_URL points at https://proxy.empresa.example: not this machine, so the doctor does not probe it.");
  });

  it("jamás imprime credenciales, ruta ni consulta de la URL: solo el origen", async () => {
    const { texto } = await con({ ANTHROPIC_BASE_URL: "http://usuario:contrasena-falsa@127.0.0.1:19152/ruta?token=valor-falso" }, "nadie");
    expect(texto).toContain("http://127.0.0.1:19152");
    expect(texto).not.toMatch(/contrasena-falsa|usuario|valor-falso|\/ruta/);
  });

  it("un /v1 de más se dice, y una URL que no es URL también", async () => {
    const v1 = await con({ ANTHROPIC_BASE_URL: "http://127.0.0.1:8402/v1" }, "gateway");
    expect(v1.texto).toContain("it ends in /v1: Claude Code appends /v1/messages itself");
    const rota = await con({ ANTHROPIC_BASE_URL: "valor-pegado-mal 19153" }, "nadie");
    expect(rota.texto).toContain("ANTHROPIC_BASE_URL is set but is not a URL");
    // El valor no se repite: podría ser una clave pegada en la variable equivocada.
    expect(rota.texto).not.toContain("valor-pegado-mal");
  });

  it("la sonda de verdad: nadie escuchando → «nadie»; un gateway → «gateway»; otra cosa → «otro»", async () => {
    const { sondearGateway } = await import("../gateway/doctor.js");
    const { createServer } = await import("node:http");
    const { ESQUEMA_ESTADO } = await import("../gateway/informes-locales.js");
    const servir = async (cuerpo: string, tipo: string) => {
      const s = createServer((_req, res) => {
        res.writeHead(200, { "content-type": tipo });
        res.end(cuerpo);
      });
      await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
      return { s, origen: `http://127.0.0.1:${(s.address() as { port: number }).port}` };
    };
    const gw = await servir(JSON.stringify({ schema: ESQUEMA_ESTADO, gateway: "bvsala" }), "application/json");
    const otro = await servir("<html>hola</html>", "text/html");
    try {
      expect(await sondearGateway(gw.origen)).toBe("gateway");
      expect(await sondearGateway(otro.origen)).toBe("otro");
    } finally {
      await new Promise((r) => gw.s.close(r));
      await new Promise((r) => otro.s.close(r));
    }
    // El puerto que acaba de cerrarse: conexión rechazada.
    expect(await sondearGateway(gw.origen)).toBe("nadie");
  });
});

describe("1.2.9 · el doctor valida el fichero de precios puestos a mano", () => {
  const leido = (modelos: Record<string, { inputPerMTok: number; outputPerMTok: number; cacheReadPerMTok?: number }>, errores: string[] = []) => ({
    ruta: "/casa/prueba/precios.json",
    leido: true,
    modelos: new Map(Object.entries(modelos)),
    errores,
  });

  it("sin BVSALA_PRICES_FILE no dice nada y no lee nada", async () => {
    let leidas = 0;
    const { texto } = await vacio({ leerPrecios: () => (leidas++, leido({})) });
    expect(leidas).toBe(0);
    expect(texto).not.toContain("BVSALA_PRICES_FILE");
  });

  it("lista cada modelo con su precio y dice que la cifra es del usuario", async () => {
    const { texto } = await vacio({
      env: { BVSALA_PRICES_FILE: "/casa/prueba/precios.json" },
      leerPrecios: () => leido({ "claude-nuevo-9-9": { inputPerMTok: 3, outputPerMTok: 15, cacheReadPerMTok: 0.3 } }),
    });
    expect(texto).toContain("BVSALA_PRICES_FILE=/casa/prueba/precios.json: prices set by you, for models the built-in catalogue does not have.");
    expect(texto).toContain("· claude-nuevo-9-9: $3 in / $15 out per million tokens, cache read $0.3   (your figure, not a verified list price; the gateway says so when it uses it)");
  });

  it("una entrada para un modelo del catálogo sale como IGNORADA, y las rechazadas con su motivo", async () => {
    const { texto } = await vacio({
      env: { BVSALA_PRICES_FILE: "/casa/prueba/precios.json" },
      leerPrecios: () => leido({ "claude-opus-5-5": { inputPerMTok: 1, outputPerMTok: 1 } }, ['"roto": "inputPerMTok" is 3000: above the 40 USD per million tokens this tool accepts (is it in another unit?)']),
    });
    expect(texto).toContain("· claude-opus-5-5: IGNORED - the catalogue already prices this model, and the catalogue wins.");
    expect(texto).toContain('⚠ rejected · "roto": "inputPerMTok" is 3000');
  });

  it("un fichero que no se puede leer se dice arriba, sin tumbar el doctor", async () => {
    const { texto } = await vacio({ env: { BVSALA_PRICES_FILE: "/no/existe.json" } });
    expect(texto).toContain("⚠ BVSALA_PRICES_FILE=/no/existe.json: the file does not exist. No hand-set price is in use.");
    expect(texto).toContain("» claude:");
  });
});
