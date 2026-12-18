/* eslint-disable */
// GENERADO por scripts/mcp-remoto-datos.ts — NO SE EDITA A MANO.
// La verja (test/mcp-remoto-web.test.ts) exige que sea byte a byte lo que ese
// script genera desde src/pricing/catalogo.ts y docs/terminales/. Si falla:
//   pnpm tsx scripts/mcp-remoto-datos.ts

export interface PrecioPor1k {
  readonly inputPer1k: number;
  readonly outputPer1k: number;
  readonly cachedInputPer1k?: number;
}

export interface TramoDePrecio {
  readonly vigenteDesde?: string;
  readonly vigenteHasta?: string;
  readonly precio: PrecioPor1k;
}

/** La versión del catálogo: el día de su último cambio (src/pricing/catalogo.ts). */
export const PRECIOS_AL_DIA = "2026-12-15";

/** Los tramos de precio de cada clave del catálogo, también de las retiradas. */
export const TRAMOS: Readonly<Record<string, readonly TramoDePrecio[]>> = {
  "claude-3-5-haiku": [
    {
      "precio": {
        "inputPer1k": 0.0008,
        "outputPer1k": 0.004,
        "cachedInputPer1k": 0.00008
      }
    }
  ],
  "claude-3-5-sonnet": [
    {
      "precio": {
        "inputPer1k": 0.003,
        "outputPer1k": 0.015,
        "cachedInputPer1k": 0.0003
      }
    }
  ],
  "claude-3-opus": [
    {
      "precio": {
        "inputPer1k": 0.015,
        "outputPer1k": 0.075,
        "cachedInputPer1k": 0.0015
      }
    }
  ],
  "claude-fable-5": [
    {
      "precio": {
        "inputPer1k": 0.01,
        "outputPer1k": 0.05,
        "cachedInputPer1k": 0.001
      }
    }
  ],
  "claude-fable-5-1": [
    {
      "precio": {
        "inputPer1k": 0.01,
        "outputPer1k": 0.05,
        "cachedInputPer1k": 0.00025
      }
    }
  ],
  "claude-fable-5-2": [
    {
      "precio": {
        "inputPer1k": 0.008,
        "outputPer1k": 0.04,
        "cachedInputPer1k": 0.0002
      }
    }
  ],
  "claude-haiku-4-5": [
    {
      "precio": {
        "inputPer1k": 0.001,
        "outputPer1k": 0.005,
        "cachedInputPer1k": 0.0001
      }
    }
  ],
  "claude-haiku-5-5": [
    {
      "precio": {
        "inputPer1k": 0.0001,
        "outputPer1k": 0.0005,
        "cachedInputPer1k": 0.00001
      }
    }
  ],
  "claude-mythos-5": [
    {
      "precio": {
        "inputPer1k": 0.01,
        "outputPer1k": 0.05,
        "cachedInputPer1k": 0.001
      }
    }
  ],
  "claude-mythos-5-1": [
    {
      "precio": {
        "inputPer1k": 0.01,
        "outputPer1k": 0.05,
        "cachedInputPer1k": 0.00025
      }
    }
  ],
  "claude-opus-4": [
    {
      "precio": {
        "inputPer1k": 0.015,
        "outputPer1k": 0.075,
        "cachedInputPer1k": 0.0015
      }
    }
  ],
  "claude-opus-4-5": [
    {
      "precio": {
        "inputPer1k": 0.005,
        "outputPer1k": 0.025,
        "cachedInputPer1k": 0.0005
      }
    }
  ],
  "claude-opus-4-6": [
    {
      "precio": {
        "inputPer1k": 0.005,
        "outputPer1k": 0.025,
        "cachedInputPer1k": 0.0005
      }
    }
  ],
  "claude-opus-4-7": [
    {
      "precio": {
        "inputPer1k": 0.005,
        "outputPer1k": 0.025,
        "cachedInputPer1k": 0.0005
      }
    }
  ],
  "claude-opus-4-8": [
    {
      "precio": {
        "inputPer1k": 0.005,
        "outputPer1k": 0.025,
        "cachedInputPer1k": 0.0005
      }
    }
  ],
  "claude-opus-5": [
    {
      "precio": {
        "inputPer1k": 0.005,
        "outputPer1k": 0.025,
        "cachedInputPer1k": 0.0005
      }
    }
  ],
  "claude-opus-5-5": [
    {
      "precio": {
        "inputPer1k": 0.004,
        "outputPer1k": 0.02,
        "cachedInputPer1k": 0.0002
      }
    }
  ],
  "claude-sonnet-4": [
    {
      "precio": {
        "inputPer1k": 0.003,
        "outputPer1k": 0.015,
        "cachedInputPer1k": 0.0003
      }
    }
  ],
  "claude-sonnet-4-5": [
    {
      "precio": {
        "inputPer1k": 0.003,
        "outputPer1k": 0.015,
        "cachedInputPer1k": 0.0003
      }
    }
  ],
  "claude-sonnet-4-6": [
    {
      "precio": {
        "inputPer1k": 0.003,
        "outputPer1k": 0.015,
        "cachedInputPer1k": 0.0003
      }
    }
  ],
  "claude-sonnet-5": [
    {
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.0002
      }
    }
  ],
  "claude-sonnet-5-5": [
    {
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.0001
      }
    }
  ],
  "deepseek-flash": [
    {
      "precio": {
        "inputPer1k": 0.0003,
        "outputPer1k": 0.0012,
        "cachedInputPer1k": 0.000006
      }
    }
  ],
  "deepseek-v4-pro": [
    {
      "precio": {
        "inputPer1k": 0.00132,
        "outputPer1k": 0.00396,
        "cachedInputPer1k": 0.000044
      }
    }
  ],
  "gemini-2.5-flash": [
    {
      "precio": {
        "inputPer1k": 0.0003,
        "outputPer1k": 0.0025,
        "cachedInputPer1k": 0.00003
      }
    }
  ],
  "gemini-2.5-flash-lite": [
    {
      "precio": {
        "inputPer1k": 0.0001,
        "outputPer1k": 0.0004,
        "cachedInputPer1k": 0.00001
      }
    }
  ],
  "gemini-2.5-pro": [
    {
      "vigenteHasta": "2026-12-01",
      "precio": {
        "inputPer1k": 0.00125,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.000125
      }
    },
    {
      "vigenteDesde": "2026-12-01",
      "vigenteHasta": "2027-01-01",
      "precio": {
        "inputPer1k": 0.00075,
        "outputPer1k": 0.00375,
        "cachedInputPer1k": 0.000075
      }
    },
    {
      "vigenteDesde": "2027-01-01",
      "precio": {
        "inputPer1k": 0.0015,
        "outputPer1k": 0.0075,
        "cachedInputPer1k": 0.00015
      }
    }
  ],
  "gemini-3-flash-preview": [
    {
      "precio": {
        "inputPer1k": 0.0005,
        "outputPer1k": 0.003,
        "cachedInputPer1k": 0.00005
      }
    }
  ],
  "gemini-3.1-flash-lite": [
    {
      "precio": {
        "inputPer1k": 0.00025,
        "outputPer1k": 0.0015,
        "cachedInputPer1k": 0.000025
      }
    }
  ],
  "gemini-3.1-pro-preview": [
    {
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.012,
        "cachedInputPer1k": 0.0002
      }
    }
  ],
  "gemini-3.5-flash": [
    {
      "vigenteHasta": "2026-10-08",
      "precio": {
        "inputPer1k": 0.0015,
        "outputPer1k": 0.009,
        "cachedInputPer1k": 0.00015
      }
    }
  ],
  "gemini-3.5-flash-lite": [
    {
      "precio": {
        "inputPer1k": 0.0003,
        "outputPer1k": 0.0025,
        "cachedInputPer1k": 0.00003
      }
    }
  ],
  "gemini-3.6-flash": [
    {
      "vigenteHasta": "2027-01-01",
      "precio": {
        "inputPer1k": 0.00075,
        "outputPer1k": 0.00375,
        "cachedInputPer1k": 0.000075
      }
    },
    {
      "vigenteDesde": "2027-01-01",
      "precio": {
        "inputPer1k": 0.0015,
        "outputPer1k": 0.0075,
        "cachedInputPer1k": 0.00015
      }
    }
  ],
  "gemini-3.7-flash": [
    {
      "vigenteHasta": "2026-10-08",
      "precio": {
        "inputPer1k": 0.00075,
        "outputPer1k": 0.00375,
        "cachedInputPer1k": 0.000075
      }
    }
  ],
  "gemini-3.8-flash": [
    {
      "vigenteHasta": "2027-01-01",
      "precio": {
        "inputPer1k": 0.00075,
        "outputPer1k": 0.00375,
        "cachedInputPer1k": 0.000075
      }
    },
    {
      "vigenteDesde": "2027-01-01",
      "precio": {
        "inputPer1k": 0.0015,
        "outputPer1k": 0.0075,
        "cachedInputPer1k": 0.00015
      }
    }
  ],
  "gemini-4-argon": [
    {
      "vigenteHasta": "2026-12-01",
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.0001
      }
    },
    {
      "vigenteDesde": "2026-12-01",
      "precio": {
        "inputPer1k": 0.004,
        "outputPer1k": 0.02,
        "cachedInputPer1k": 0.0002
      }
    }
  ],
  "gemini-4-carbon": [
    {
      "vigenteHasta": "2026-12-01",
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.0001
      }
    },
    {
      "vigenteDesde": "2026-12-01",
      "precio": {
        "inputPer1k": 0.004,
        "outputPer1k": 0.02,
        "cachedInputPer1k": 0.0002
      }
    }
  ],
  "gemini-4-hydrogen": [
    {
      "precio": {
        "inputPer1k": 0.0015,
        "outputPer1k": 0.0075,
        "cachedInputPer1k": 0.000075
      }
    }
  ],
  "gemini-4-neon": [
    {
      "precio": {
        "inputPer1k": 0.003,
        "outputPer1k": 0.015,
        "cachedInputPer1k": 0.00015
      }
    }
  ],
  "glm-5.3": [
    {
      "precio": {
        "inputPer1k": 0.001111,
        "outputPer1k": 0.003889
      }
    }
  ],
  "glm-5.3-flash": [
    {
      "precio": {
        "inputPer1k": 0.000111,
        "outputPer1k": 0.000389
      }
    }
  ],
  "gpt-3.5-turbo": [
    {
      "precio": {
        "inputPer1k": 0.0005,
        "outputPer1k": 0.0015
      }
    }
  ],
  "gpt-4": [
    {
      "precio": {
        "inputPer1k": 0.03,
        "outputPer1k": 0.06
      }
    }
  ],
  "gpt-4-turbo": [
    {
      "precio": {
        "inputPer1k": 0.01,
        "outputPer1k": 0.03
      }
    }
  ],
  "gpt-4.1": [
    {
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.008,
        "cachedInputPer1k": 0.0005
      }
    }
  ],
  "gpt-4.1-mini": [
    {
      "precio": {
        "inputPer1k": 0.0004,
        "outputPer1k": 0.0016,
        "cachedInputPer1k": 0.0001
      }
    }
  ],
  "gpt-4.1-nano": [
    {
      "precio": {
        "inputPer1k": 0.0001,
        "outputPer1k": 0.0004,
        "cachedInputPer1k": 0.000025
      }
    }
  ],
  "gpt-4o": [
    {
      "precio": {
        "inputPer1k": 0.0025,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.00125
      }
    }
  ],
  "gpt-4o-mini": [
    {
      "precio": {
        "inputPer1k": 0.00015,
        "outputPer1k": 0.0006,
        "cachedInputPer1k": 0.000075
      }
    }
  ],
  "gpt-5": [
    {
      "precio": {
        "inputPer1k": 0.00125,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.000125
      }
    }
  ],
  "gpt-5-codex": [
    {
      "precio": {
        "inputPer1k": 0.00125,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.000125
      }
    }
  ],
  "gpt-5-mini": [
    {
      "precio": {
        "inputPer1k": 0.00025,
        "outputPer1k": 0.002,
        "cachedInputPer1k": 0.000025
      }
    }
  ],
  "gpt-5-nano": [
    {
      "precio": {
        "inputPer1k": 0.00005,
        "outputPer1k": 0.0004,
        "cachedInputPer1k": 0.000005
      }
    }
  ],
  "gpt-5.1": [
    {
      "precio": {
        "inputPer1k": 0.00125,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.000125
      }
    }
  ],
  "gpt-5.1-codex": [
    {
      "precio": {
        "inputPer1k": 0.00125,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.000125
      }
    }
  ],
  "gpt-5.1-codex-max": [
    {
      "precio": {
        "inputPer1k": 0.00125,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.000125
      }
    }
  ],
  "gpt-5.1-codex-mini": [
    {
      "precio": {
        "inputPer1k": 0.00025,
        "outputPer1k": 0.002,
        "cachedInputPer1k": 0.000025
      }
    }
  ],
  "gpt-5.1-thinking": [
    {
      "precio": {
        "inputPer1k": 0.00125,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.000125
      }
    }
  ],
  "gpt-5.2": [
    {
      "precio": {
        "inputPer1k": 0.00175,
        "outputPer1k": 0.014,
        "cachedInputPer1k": 0.000175
      }
    }
  ],
  "gpt-5.2-codex": [
    {
      "precio": {
        "inputPer1k": 0.00175,
        "outputPer1k": 0.014,
        "cachedInputPer1k": 0.000175
      }
    }
  ],
  "gpt-5.3-codex": [
    {
      "precio": {
        "inputPer1k": 0.00175,
        "outputPer1k": 0.014,
        "cachedInputPer1k": 0.000175
      }
    }
  ],
  "gpt-5.4": [
    {
      "precio": {
        "inputPer1k": 0.0025,
        "outputPer1k": 0.015,
        "cachedInputPer1k": 0.00025
      }
    }
  ],
  "gpt-5.4-mini": [
    {
      "precio": {
        "inputPer1k": 0.00075,
        "outputPer1k": 0.0045,
        "cachedInputPer1k": 0.000075
      }
    }
  ],
  "gpt-5.4-nano": [
    {
      "precio": {
        "inputPer1k": 0.0002,
        "outputPer1k": 0.00125,
        "cachedInputPer1k": 0.00002
      }
    }
  ],
  "gpt-5.5": [
    {
      "precio": {
        "inputPer1k": 0.005,
        "outputPer1k": 0.03,
        "cachedInputPer1k": 0.0005
      }
    }
  ],
  "gpt-5.6-luna": [
    {
      "precio": {
        "inputPer1k": 0.0002,
        "outputPer1k": 0.0012,
        "cachedInputPer1k": 0.00002
      }
    }
  ],
  "gpt-5.6-sol": [
    {
      "vigenteHasta": "2026-12-01",
      "precio": {
        "inputPer1k": 0.004,
        "outputPer1k": 0.02,
        "cachedInputPer1k": 0.0004
      }
    },
    {
      "vigenteDesde": "2026-12-01",
      "precio": {
        "inputPer1k": 0.005,
        "outputPer1k": 0.03,
        "cachedInputPer1k": 0.0005
      }
    }
  ],
  "gpt-5.6-terra": [
    {
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.012,
        "cachedInputPer1k": 0.0002
      }
    }
  ],
  "gpt-6-astra": [
    {
      "precio": {
        "inputPer1k": 0.01,
        "outputPer1k": 0.05,
        "cachedInputPer1k": 0.001
      }
    }
  ],
  "gpt-6-luna": [
    {
      "precio": {
        "inputPer1k": 0.0001,
        "outputPer1k": 0.0005,
        "cachedInputPer1k": 0.00001
      }
    }
  ],
  "gpt-6-sol": [
    {
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.0002
      }
    }
  ],
  "gpt-6.1-sol": [
    {
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.0001
      }
    }
  ],
  "gpt-6.1-terra": [
    {
      "precio": {
        "inputPer1k": 0.001,
        "outputPer1k": 0.005,
        "cachedInputPer1k": 0.00005
      }
    }
  ],
  "gpt-6.2-astra": [
    {
      "precio": {
        "inputPer1k": 0.008,
        "outputPer1k": 0.04,
        "cachedInputPer1k": 0.0004
      }
    }
  ],
  "gpt-6.2-sol": [
    {
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.01,
        "cachedInputPer1k": 0.0001
      }
    }
  ],
  "o3": [
    {
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.008,
        "cachedInputPer1k": 0.0005
      }
    }
  ],
  "o3-mini": [
    {
      "precio": {
        "inputPer1k": 0.0011,
        "outputPer1k": 0.0044,
        "cachedInputPer1k": 0.00055
      }
    }
  ],
  "o3-pro": [
    {
      "precio": {
        "inputPer1k": 0.02,
        "outputPer1k": 0.08
      }
    }
  ],
  "o4-mini": [
    {
      "precio": {
        "inputPer1k": 0.0011,
        "outputPer1k": 0.0044,
        "cachedInputPer1k": 0.000275
      }
    }
  ],
  "qwen-flash": [
    {
      "precio": {
        "inputPer1k": 0.00005,
        "outputPer1k": 0.0004,
        "cachedInputPer1k": 0.000005
      }
    }
  ],
  "qwen-plus": [
    {
      "precio": {
        "inputPer1k": 0.000115,
        "outputPer1k": 0.000287,
        "cachedInputPer1k": 0.0000115
      }
    }
  ],
  "qwen3.7-flash": [
    {
      "precio": {
        "inputPer1k": 0.00003,
        "outputPer1k": 0.00013,
        "cachedInputPer1k": 0.000003
      }
    }
  ],
  "qwen3.8-flash": [
    {
      "precio": {
        "inputPer1k": 0.00015,
        "outputPer1k": 0.00047,
        "cachedInputPer1k": 0.000015
      }
    }
  ],
  "qwen3.8-max": [
    {
      "precio": {
        "inputPer1k": 0.002,
        "outputPer1k": 0.006,
        "cachedInputPer1k": 0.0002
      }
    }
  ]
};

/** Ids que NO heredan la fila de su pariente (otro precio publicado, o ninguno). */
export const SIN_FILA_PROPIA: readonly string[] = [
  "o3-deep-research",
  "o4-mini-deep-research",
  "gpt-5.5-pro",
  "gpt-5.4-pro",
  "gpt-5.2-pro",
  "gpt-5-pro",
  "gpt-5.5-cyber",
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts",
  "gemini-3.1-flash-lite-image"
];

/** El precio de una fila cuando el prompt pasa de `masDeTokens`. */
export const TRAMOS_POR_LONGITUD: Readonly<Record<string, { readonly masDeTokens: number; readonly precio: PrecioPor1k }>> = {
  "claude-haiku-5-5": {
    "masDeTokens": 100000,
    "precio": {
      "inputPer1k": 0.0005,
      "outputPer1k": 0.0025,
      "cachedInputPer1k": 0.00005
    }
  }
};

/** Las guías por terminal (docs/terminales/<id>.md), con los enlaces relativos llevados a GitHub. */
export const GUIAS_DE_TERMINAL: Readonly<Record<string, string>> = {
  "aider": "# Aider through the gateway\n\n**Source:** `docs/investigacion/2026-09-27/agentes-de-codigo.md`: code of\n`Aider-AI/aider` (branch `main` at 2026-05-22; the latest published release is\nv0.86, from August 2025) and of `BerriAI/litellm` 1.82.3, the version aider's\n`main` pins. Aider calls the models through litellm, so the variables that count\nare litellm's [V].\n\n## What you need\n\n- `aider` on the PATH and your **API key** (`ANTHROPIC_API_KEY` or `OPENAI_API_KEY`).\n- `bvsala` installed. Open core: with no keys it starts in Community mode; `BIVELIO_SERVICE_KEY` (optional) adds the cloud dashboard (see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n## Wrapper: `bvsala aider [args…]`\n\n```bash\nbvsala aider                                            # Anthropic models\nBVSALA_GATEWAY_UPSTREAM=openai bvsala aider --model gpt-…   # OpenAI models\n```\n\nA gateway talks to a single provider, so the wrapper routes one:\n\n- **Anthropic (the default).** With `ANTHROPIC_API_KEY` present, aider picks\n  Sonnet by default [V]. The wrapper exports `ANTHROPIC_API_BASE`, which litellm\n  reads **before** `ANTHROPIC_BASE_URL`, and litellm appends `/v1/messages` if\n  the URL does not end that way: **no `/v1`** [V].\n- **OpenAI**, with `BVSALA_GATEWAY_UPSTREAM=openai`: it exports\n  `OPENAI_BASE_URL` and `OPENAI_API_BASE` (litellm reads them in that order),\n  **with `/v1`** [V].\n\nWhatever does not belong to the routed provider goes direct and is not metered\n(a weak model from another provider, for example). On exit, the wrapper prints\nhow many requests it metered and which ones it forwarded without metering, and\nwhy.\n\n### The OpenAI pitfall: usage in streams\n\nlitellm only adds `stream_options: {\"include_usage\": true}` when it talks to\n`api.openai.com` **directly** (`get_stream_options`: no `api_base`, or host\n`api.openai.com`) [V]. Behind the gateway the host is `127.0.0.1`, so OpenAI\nstreams **do not ask for their counter** and are forwarded without metering. Two\nways out:\n\n```bash\nBVSALA_GATEWAY_UPSTREAM=openai BVSALA_GATEWAY_USAGE_INJECT=1 bvsala aider --model gpt-…\nBVSALA_GATEWAY_UPSTREAM=openai bvsala aider --model gpt-… --no-stream\n```\n\nThe first one adds the option in the gateway (the last chunk arrives with an\nempty `choices`, the same thing aider receives when it talks to OpenAI\ndirectly); the second asks for whole responses, which carry the `usage` in the\nJSON. Anthropic does not have this pitfall: its stream always carries the\ncounter.\n\n## Manual\n\n```bash\nbvsala gateway                                           # 8402, Anthropic\nANTHROPIC_API_BASE=http://127.0.0.1:8402 aider           # NO /v1\n\nbvsala gateway --upstream openai --port 8403\nOPENAI_API_BASE=http://127.0.0.1:8403/v1 aider --model gpt-…   # WITH /v1\n```\n\n## The typical pitfall\n\n- `--openai-api-base` on the command line or `openai-api-base:` in\n  `.aider.conf.yml` override the variable (aider rewrites it on startup) [V].\n- An `api_base` in `extra_params` of `.aider.model.settings.yml` wins over\n  everything: that request does not go through the gateway.\n\n## What aider already measures\n\nAider shows tokens and cost per message, with litellm's prices; when the\nresponse carries no `usage`, it counts the tokens with its local tokenizer,\nwhich is an estimate [V]. The gateway adds the provider's counter on every\nrequest, the notice of what it could not meter and the team dashboard.\n",
  "claude-code": "# Claude Code through the gateway\n\nConformance with Claude Code's official gateway protocol, read in full on\n2026-08-30. It is the reference\nterminal: the passthrough meets 10 of the protocol's 12 requirements by\nconstruction, with a test.\n\n## What you need\n\n- `claude` on the PATH.\n- **An Anthropic API key** (`ANTHROPIC_API_KEY`, or `ANTHROPIC_AUTH_TOKEN` /\n  `apiKeyHelper`): this is the case where there is a per-token invoice. By\n  default the gateway **measures** there: its TTL reduction only saves if Claude\n  Code asks for the one-hour cache, and on an API key it asks for the\n  five-minute one unless you set `promptCacheTtl` to `1h` in its configuration.\n  With a claude.ai login the routing works too — the official docs sanction it:\n  the login is still the active credential and \"its usage limits and billing\n  apply\" [V] — but there is no per-token invoice there: the gateway meters it at\n  list-price equivalent and never credits it any saving.\n- `bvsala` installed. Open core: with no keys the gateway starts in Community mode (free, zero telemetry: it measures every request, and one lever is on by default, cache TTL tuning); `BIVELIO_SERVICE_KEY` only adds the cloud dashboard (see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n## Wrapper: `bvsala claude` (recommended)\n\n```bash\n# export BIVELIO_SERVICE_KEY=bvk_…  # OPTIONAL: only adds the cloud dashboard; uncomment it with your real key (without it: Community mode)\nbvsala claude                    # every argument is passed as is: bvsala claude -p \"hello\"\n```\n\nIt starts the gateway on an **ephemeral port**, launches `claude` with\n`ANTHROPIC_BASE_URL=http://127.0.0.1:<port>` in its environment, inherits your\nwhole terminal (the TUI works as is) and shuts the gateway down when `claude`\nexits. It writes no configuration. It does not touch credentials: `Authorization`\n/ `x-api-key` are forwarded whole.\n\n**Use the wrapper for everyday work.** The gateway it starts lives exactly as\nlong as that `claude` session, so there is never a session pointed at a gateway\nthat is not there. That is the one failure the manual setup below can produce:\na fixed `ANTHROPIC_BASE_URL` with the gateway switched off leaves Claude Code\nretrying for minutes (see [If Claude Code keeps retrying](#if-claude-code-keeps-retrying)).\nEach `bvsala claude` has its own gateway, so several terminals at once work too.\n\n## Manual: `ANTHROPIC_BASE_URL`\n\nIf you prefer one shared gateway on a fixed port (to see several terminals in a\nsingle log, for example):\n\n```bash\nbvsala gateway                                       # window 1: http://127.0.0.1:8402\nENABLE_TOOL_SEARCH=true ANTHROPIC_BASE_URL=http://127.0.0.1:8402 claude   # window 2 — NO /v1\n```\n\nClaude Code appends `/v1/messages` on its own. No trailing slash.\n\n**The gateway has to be running before `claude` starts, and for as long as it\nruns.** Do not put a bare `export ANTHROPIC_BASE_URL=http://127.0.0.1:8402` in\nyour shell profile, or in the `env` block of Claude Code's `settings.json`: the\nday the gateway is not up (its window was closed, the machine restarted), every\nsession fails after minutes of retries. If you want the variable set for you,\nset it only while the gateway answers. In `~/.zshrc` or `~/.bashrc`:\n\n```bash\n# Route Claude Code through the bvsala gateway only while it is running.\nclaude() {\n  if curl -fsS -m 1 -o /dev/null http://127.0.0.1:8402/_bvsala/v1/status 2>/dev/null; then\n    ANTHROPIC_BASE_URL=http://127.0.0.1:8402 ENABLE_TOOL_SEARCH=\"${ENABLE_TOOL_SEARCH:-true}\" command claude \"$@\"\n  else\n    echo \"bvsala gateway is not running on :8402 - starting claude without it (not metered)\" >&2\n    command claude \"$@\"\n  fi\n}\n```\n\nThe check is a one-second request to the gateway's own status route on this\nmachine; with the gateway down it fails at once and `claude` starts directly\nagainst the provider, unmetered, with a line that says so. It is made when a\nsession starts: a gateway stopped in the middle of a session still breaks that\nsession (start it again on the same port and the session recovers on its next\nretry). The wrapper does not have that problem.\n\n**`ENABLE_TOOL_SEARCH=true` only matters on Claude Code older than v2.1.304.**\nFrom v2.1.304 tool search is on by default behind a gateway and the variable is\nnot needed; the official documentation says it in these words: \"Tool search is\non by default behind the gateway […] Before v2.1.304, tool search was off behind\na gateway unless `ENABLE_TOOL_SEARCH` was `true`, `auto`, or `auto:N`\"\n([Tool search through an LLM gateway](https://code.claude.com/docs/en/mcp#tool-search-through-a-gateway),\nread on 2026-12-14). On an older version it is worth setting: with a base URL\nthat is not the official one, those versions put ALL the tool definitions (the\nones from your MCP servers included) in the cached prefix of every request.\nMeasured on 2026-09-09, on the Claude Code of that date, on a setup with 226 MCP\ntools: 450 KB per request, 66 % of the bytes and 25 % of the day's bill. The\ngateway forwards the beta header, the `defer_loading` fields and the\n`tool_reference` blocks intact, so the search works through it on any version.\n`bvsala claude` sets `ENABLE_TOOL_SEARCH=true` by itself, which is harmless on a\ncurrent version; if you already have the variable set (`false`, `auto`,\n`auto:N`), your value is respected.\n\n## Checking that it works\n\n**With `bvsala claude` (the wrapper), the check is the summary it prints on\nexit** (and your dashboard, if you set `BIVELIO_SERVICE_KEY`): the per-request\nlog is silent by default — printing it wrote over Claude Code's TUI (the words\nlanded on top of the dialogs). The summary says how many requests it metered,\nwhat they cost at list price and what the levers saved; with a claude.ai login,\nor on an API key with the five-minute cache, that is $0.00 and the line says\nwhy. For one line per request, `BVSALA_GATEWAY_LOG=1 bvsala claude`.\n\nWith a plain `bvsala gateway` (two terminals), the log is the check, in this\norder:\n\n```\n2026-12-14T17:14:51.126Z [gateway] HEAD /api/hello → 200\n2026-12-14T17:14:52.480Z [gateway] POST /v1/messages  · <model> · $0.001234 (in 120, cache↑49268 (1h 49268) cache↓43430, out 8) · session 1a2b3c4d · agent 9f8e7d6c\n```\n\nSince 1.2.9 every line starts with the time of the request (UTC) and, when\nClaude Code sends them, ends with the first eight characters of its session id\nand of the subagent's id, so that with several agents in parallel you can tell\nwhose each request is and when it happened. The credential is never printed.\n\nThe `HEAD /api/hello` is the liveness probe Claude Code sends before the first\ncall. The line with a `$` is the metered inference. `cache↑` is everything the\nprovider wrote to the cache in that request, and the `(1h …)` part, which only\nappears when it is not zero, is how much of it was written at the one-hour TTL.\nYou will see it when Claude Code asks for the one-hour cache: with a claude.ai\nlogin, or on an API key with `promptCacheTtl` set to `1h`. On an API key with\nthe default configuration Claude Code asks for the five-minute cache, the line\ncarries `cache↑` alone and the TTL lever has nothing to lower. When the client\ndoes ask for one hour on an API key, the lever lowers the write to five minutes\nonly where a large part of the prompt is being written anyway (session start,\ncompaction); a chained turn travels untouched.\n\n## Prices, install plan and cost per session, from inside Claude Code (optional MCP server)\n\n`bvsala mcp` is a read-only MCP server on stdio. Register it once:\n\n```bash\nclaude mcp add bvsala -- bvsala mcp --port 8402  # once\n# with no global install: claude mcp add bvsala -- npx -y @bivelio/savings-layer mcp --port 8402\n```\n\nSince 1.2.12, three of its tools work **with no gateway and no network** (an older\n`bvsala mcp` does not have them):\n\n- `price_lookup`: the last published list price of a model on record in the price\n  catalog bundled with the package, in USD per million tokens, with the catalog's\n  date. It may not be today's price, and some entries are retired models with their\n  last published price. A later price the catalog already has comes in `nextPrice`,\n  with its first day. For another day it gives a price only when the catalog can\n  back it; most models have no price history there, and the answer is then\n  `unknown_that_day`. A dated snapshot with no row of its own is priced as its\n  model, and the answer says so. A list price, not your invoice; a price you set by\n  hand in `BVSALA_PRICES_FILE` is not read.\n- `install_plan`: what `npx @bivelio/savings-layer init` would set up in a\n  JavaScript or TypeScript project: the same JSON as `init --json`, with warnings\n  worded for this tool, plus the command that applies it, for you to run. It reads\n  only `package.json` files (not a link to a file with another name), quotes\n  nothing from them but version numbers, and checks whether some other files exist.\n  It says whether each key is set in the MCP server's environment, never its value:\n  a key you keep only in a `.env` file shows as not set, because it never opens\n  one. It writes, installs and runs nothing.\n- `terminal_recipe`: the configuration that routes one terminal through the\n  gateway on a given port, as `bvsala doctor` prints it, without detecting or\n  probing anything.\n\nThe other three read the metadata of a gateway you run on a fixed port: its\nstatus, the cost per Claude Code session and the tool-output compaction\ndecisions, and nothing else (no prompt, no answer, no request id):\n\n```bash\nbvsala gateway                                   # window 1, fixed port 8402\n```\n\nThen ask Claude Code for \"the cost per session from bvsala\" (the tool is\n`session_costs`). Since 1.2.9 it counts **every inference request that went\nthrough that gateway**, with nothing to configure in Claude Code; the figures\nare a rolling window of recent traffic (the tool's own note says how many\nrequests and minutes), grouped by cost basis and never added across bases. It\nis not your whole bill.\n\nTwo limits, said plainly:\n\n- **It reads one gateway, by port.** `bvsala claude` starts its own gateway on\n  an ephemeral port for each session, so the MCP server has no fixed port to\n  read there: for cost per session over MCP, use the shared `bvsala gateway`\n  above (with the guarded function of the manual section). With the wrapper,\n  the cost of the session is the summary it prints on exit.\n- **A gateway older than 1.2.9** only counts requests sent with the header\n  `x-bvsala-report: 1`, which Claude Code does not send by default, so the tool\n  came back empty. Its note now says so and gives the two ways out: update\n  bvsala, or launch Claude Code with\n  `ANTHROPIC_CUSTOM_HEADERS=\"x-bvsala-report: 1\"`.\n\n## Model discovery (optional, API key only)\n\n```bash\nCLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1 bvsala claude\n```\n\nWith the flag, Claude Code asks the gateway for `GET /v1/models?limit=1000`\n(3 s timeout, credential in `Authorization` **and** `x-api-key`) and filters ids\nthat contain \"claude\"/\"anthropic\" [V]. The passthrough serves it by construction\n(api.anthropic.com answers `{data:[{id,display_name}]}`) and \"From gateway\"\nshould appear in `/model`.\n\nHonesty about its status: the passthrough of `GET /v1/models` **has a test** (it\npasses whole and is not billed); the validation by hand with an API key is\npending (S3 §1.2). And the only credential sources for discovery are\n`ANTHROPIC_AUTH_TOKEN`/`apiKeyHelper` and `ANTHROPIC_API_KEY`: a claude.ai login\nis **not** a source, so on a pure subscription the client writes\n`[gatewayDiscovery] skipped` and does not even ask.\n\n## The typical pitfall\n\n1. **`/v1` in the base URL.** `ANTHROPIC_BASE_URL=http://127.0.0.1:8402/v1` gives\n   `[gateway] POST /v1/v1/messages → 404` and Claude Code reports a generic\n   error. No `/v1`.\n2. **The 300 s watchdog.** On connections through `ANTHROPIC_BASE_URL` Claude\n   Code cuts a stream with no bytes for 300 s (the only value the official docs\n   document today). On the normal path the gateway does not buffer and forwards\n   the pings as bytes, so it does not trip. Only under\n   `BVSALA_GATEWAY_COALESCE=1` (off by default) does a twin request wait for the\n   primary to finish, and a primary longer than 300 s would kill it — this is\n   identified in S3 §1.1 and it is not turned on by default until it is fixed.\n3. **Redirects.** Any 3xx on the base URL is a discovery failure by the client's\n   design; the gateway forwards the 3xx instead of following it with your\n   credential (`redirect: \"manual\"`, verified).\n\n## If Claude Code keeps retrying\n\nThree different failures look alike from inside Claude Code: it retries on its\nown (ten times by default, `CLAUDE_CODE_MAX_RETRIES`) and only then shows the\nerror. The first two were reproduced on 2026-12-14 with Claude Code 2.1.346; the\nthird with a fake provider that never answers.\n\n| What you see | What is happening | Fix |\n|---|---|---|\n| about three minutes of retries, then `API Error: Connection refused` with `ECONNREFUSED` — nothing mentions bvsala | `ANTHROPIC_BASE_URL` points at a local port where **no gateway is running**. Nothing was sent to the provider and nothing was billed | start the gateway on that port (`bvsala gateway --port 8402`), or `unset ANTHROPIC_BASE_URL`. To stop it happening again, use `bvsala claude`, or the guarded function above |\n| about three minutes of retries, then `API Error: 502` with `bvsala gateway: upstream unreachable` | the gateway is running but **its upstream is not answering**: a proxy of yours given with `--upstream` or `BVSALA_GATEWAY_UPSTREAM` is down, or there is no network | bring that proxy back; the open sessions recover on their next retry, with no need to restart the gateway. Without a proxy of your own, check the connection |\n| `API Error: 504` with `bvsala gateway: upstream timed out after 600 s` | the upstream **accepted the request and then sent nothing** for the whole waiting time, so the gateway stopped waiting. The provider did not cut anything; nothing says whether it billed the work it had started | retry. If your provider legitimately takes longer than ten minutes without sending a byte (a long non-streamed answer, or a proxy that sends no pings), raise the limit with `BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS` (below) |\n\n### How long the gateway waits for the provider\n\n`BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS` is how long the gateway waits, in\nmilliseconds, both for the provider's response headers and between two chunks of\na response. **The default is `600000` (600 s, ten minutes)**, which is what the\nofficial Anthropic SDK waits; `0` removes the limit. A value that is not a whole\nnumber of milliseconds stops the gateway before it starts, with a message.\n\n```bash\nBVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS=1800000 bvsala claude    # 30 minutes\n```\n\nUp to 1.2.8 the gateway set no time of its own and Node's default applied: 300 s,\nhalf of what the SDK waits, so a request that would have succeeded without the\ngateway was cut at five minutes with a `502 upstream unreachable` that blamed\nthe provider. A stream that keeps sending bytes (Anthropic sends pings) is never\ncut by this limit, whatever its total length: the clock restarts with every\nchunk. When the wait runs out the answer is a `504` if nothing had been sent to\nthe client yet; if the stream had already started, the connection is cut (the\nclient sees an incomplete response, never a false ending) and the log says\n`upstream timed out after N s without data`, not \"the provider cut the answer\".\n\n### The shape of the gateway's own errors\n\nAn error the **gateway** produces (the 502 and 504 above, and a 400 for a\nrequest target it cannot forward) has, since 1.2.9, the error shape of the API\nthe route speaks, so Claude Code and the SDKs show one readable sentence instead\nof a raw body:\n\n```json\n{\"type\":\"error\",\"error\":{\"type\":\"api_error\",\"message\":\"bvsala gateway: upstream unreachable - http://127.0.0.1:4000 refused the connection, so nothing reached the provider. Check that it is running (or the gateway's --upstream) and retry. (cause: connect ECONNREFUSED 127.0.0.1:4000)\"}}\n```\n\nOn `/v1/messages` that is Anthropic's shape (`api_error`, or `timeout_error` on\na 504); on OpenAI-style routes it is `{\"error\":{\"message\",\"type\",\"param\",\"code\"}}`\nand on Gemini routes `{\"error\":{\"code\",\"message\",\"status\"}}`. **If you parsed the\nold body, this is a change:** up to 1.2.8 it was\n`{\"error\":\"bvsala gateway: upstream unreachable\",\"detail\":\"…\"}`; the `detail`\nfield is gone and `error` is now an object. The message always starts with\n`bvsala gateway:`, and the status codes are the same except that a timeout is\nnow 504 instead of 502. Errors that come **from the provider** (429, 500, 529,\nwith their `retry-after`) are forwarded byte for byte, as always.\n\n### What the gateway prints when it starts\n\nBy default the start-up banner is two lines: where it listens and what it does\n(with no keys: it measures every request on this machine, and on a Claude or\nChatGPT subscription it only measures). In `bvsala gateway` the second line ends\nwith the command to point Claude Code at it. `bvsala gateway --verbose`, or\n`BVSALA_GATEWAY_LOG=1` with any command, prints the full detail: one line per\nlever with its state and the variable that changes it, and the upstream timeout\nwhen it is not the default. A warning, and the state of anything you set\nyourself, is always printed.\n\n`bvsala doctor` checks the first case for you: if `ANTHROPIC_BASE_URL` is set in\nthe shell where you run it and points at this machine, it asks that port for the\ngateway's status and, when nothing answers, says so at the top of its report\nwith the fix in one line. It only probes this machine, and it prints the origin\nof the URL, never credentials in it.\n\nIf `unset ANTHROPIC_BASE_URL` does not hold (the variable is back in every new\nterminal), it is being exported somewhere: look in your shell profile\n(`~/.zshrc`, `~/.bashrc`, `~/.profile`) and in the `env` block of\n`~/.claude/settings.json`.\n\n## A model that is \"not metered\"\n\nThe gateway prices each request from a catalogue of official list prices that\nships inside the package. A model that is not in it is forwarded untouched and\nreported as `not metered: model \"…\" has no list price in the catalog`: nothing\nbreaks, but its cost does not appear. Since 1.2.9 the tokens the provider\nreported are not lost: the log line carries them (`provider usage kept: in …,\nout …`) and so does the local report of a request sent with `x-bvsala-report: 1`\n(a `usage` object next to `\"report\": null`).\n\nSince 1.2.9 the catalogue has `claude-haiku-5-5`, with both of its official\nprices: one for prompts of up to 100,000 tokens and a higher one above that.\n**The gateway applies the one that matches each request**, from the prompt\nlength the provider reports in its usage (fresh input plus cache reads plus\ncache writes): above 100,000 tokens the whole request is priced at the higher\nrate. The TypeScript SDK does not have the provider's count when it prices a\ncall, so it uses the lower rate for this model; on prompts over 100,000 tokens\nits figure for `claude-haiku-5-5` is below the invoice, never above.\n\nFor a model released after your version of the package, you can set the price\nyourself in a local file (`BVSALA_PRICES_FILE`) until the next release brings\nits row: see [A model the catalogue does not have yet](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md#a-model-the-catalogue-does-not-have-yet).\nThe gateway says at start-up that the file is in use (and anything wrong with\nit), and each request priced that way is marked: its log line ends with `priced\nby you (BVSALA_PRICES_FILE), not a verified list price: estimated, no saving\ncredited`, its report has `basis: \"estimated\"` and `priceSource: \"user\"`, and no\nlever credits a saving on it. A figure you typed measures your cost; it never\nbecomes a measured saving.\n\n## What does NOT go through the gateway (an honest warning)\n\nThe measurement promise is \"all the **inference** traffic\", not \"all the\ntraffic\": **fast mode and WebFetch's safety check go straight to\napi.anthropic.com by the client's design** [V]. That spend does not appear on\nyour dashboard and cannot be computed from the gateway. The contract is an open\nlist that grows with every Claude Code release; BV-SALA repeats the `bvsala\nclaude` smoke test against each new version.\n\nThe `x-claude-code-session-id` / `agent-id` / `parent-agent-id` headers arrive\nin real traffic and are forwarded to the provider untouched. In addition, the\ngateway READS the first two and, if they have the shape of an identifier,\nattaches their value (`sessionId`, `agentId`) to the usage record it sends to\nBiVelio (only with `BIVELIO_SERVICE_KEY`; with no key nothing is sent): this is\nwhat splits the cost per session and per subagent on the dashboard. They are the\nids Claude Code already puts in its own requests, not a person and not content;\n`parent-agent-id` is not read. The full list of what travels is in\nLICENSE-CLOUD.md §5.\n\n## BYOK note and wording\n\nBV-SALA mode is a **supported configuration of the unmodified binary**, never\n\"approved by Anthropic\" (\"Anthropic doesn't endorse, maintain, or audit\nthird-party gateway products\" [V]). Savings are credited only on API-key usage;\nthe gateway persists no credential, whatever it is.\n",
  "cline": "# Cline through the gateway\n\n**Source:** `docs/PASARELA-S3-TERMINALES.md` §3 [V]. Cline configures the\nprovider through its **UI** (a VS Code extension), so there is no file and no\nwrapper here: only steps and the exact shape of the URL, which is **with\n`/v1`**.\n\nWhy with `/v1` (a verified refutation): Cline `main` already uses\n`@ai-sdk/anthropic`, not the official TS SDK; its `normalizeBaseURL` only adds\n`/v1` when the URL is exactly `https://api.anthropic.com`, and `builtins.ts`\nsets `https://api.anthropic.com/v1` [V]. With a custom URL, what you type is\nwhat is used.\n\n## What you need\n\n- Cline installed in VS Code.\n- Your Anthropic **API key**.\n- `bvsala gateway` running on `http://127.0.0.1:8402` (no keys: Community mode; `BIVELIO_SERVICE_KEY` is optional; see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n## Steps in the UI\n\n1. Open Cline's settings → **API Provider**: choose **Anthropic**.\n2. Paste your **Anthropic API Key**.\n3. Tick **\"Use custom base URL\"** and type exactly:\n\n   ```\n   http://127.0.0.1:8402/v1\n   ```\n\n   **With `/v1`, no trailing slash.**\n4. Choose the model and save.\n\n## Checking that it works\n\nSend a trivial message from Cline and look at the gateway window:\n\n```\n[gateway] POST /v1/messages  · <model> · $0.001234 (in 120, cache↑0 cache↓0, out 8)\n```\n\n## The typical pitfall\n\n- **No `/v1`** → Cline asks for `…/messages` → `[gateway] POST /messages → 404`\n  and the UI shows a generic API error. Add the `/v1`.\n- **Trailing slash** → no.\n- **Gateway off**: the UI remembers the custom base URL; when you do not have\n  `bvsala gateway` running, Cline will fail until you start it or untick the\n  box.\n\n## BYOK note\n\n**API key only.** Anthropic forbids using the Claude Pro/Max OAuth in\nthird-party harnesses (Cline was in the first wave of the January 2026 block).\nThis recipe is the Anthropic provider with an API key; nothing else.\n",
  "codex": "# Codex CLI through the gateway\n\n**Source:** `docs/PASARELA-S3-TERMINALES.md` §2 (code of `openai/codex`,\n`openai-node` and OpenAI's docs, 2026-08-30). **Status: wrapper in the package\nand validated by hand on 30 Aug** (a real Codex v0.134 session with ChatGPT\nauth: 426 → HTTP fallback, stream intact, a `measured` record in ingestion).\nRead \"What it meters\" and the pending validations before announcing figures.\n\n## What you need\n\n- `codex` on the PATH.\n- A Codex login: an **OpenAI API key** (the case with a per-token invoice) or a\n  ChatGPT subscription (it is routed and metered at list-price equivalent,\n  **with no saving credited**: there is no per-token invoice; see below).\n- `bvsala` installed. Open core: with no keys the gateway starts in Community mode (free, zero telemetry: it measures every request, and one lever is on by default, cache TTL tuning); `BIVELIO_SERVICE_KEY` only adds the cloud dashboard (see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n## Wrapper: `bvsala codex [args…]`\n\n```bash\n# export BIVELIO_SERVICE_KEY=bvk_…  # OPTIONAL: only adds the cloud dashboard; uncomment it with your real key (without it: Community mode)\nbvsala codex                       # every argument is passed as is to codex\n```\n\nA mirror of `bvsala claude`: an ephemeral gateway with the right upstream +\n`spawn(\"codex\", [\"-c\", 'openai_base_url=\"http://127.0.0.1:<port><prefix>\"', ...rest])`\n(a quoted TOML string: \"values are parsed as TOML\", official docs). Why this way\nand not through an environment variable:\n\n- `-c` is a global flag with the **highest precedence** [V]; there is **no**\n  `OPENAI_BASE_URL` env in Codex (zero references in its config code) [V].\n- With no config written, the setting dies with the process: nothing is left\n  pointing at a gateway that is no longer running.\n- **The prefix depends on the auth mode** [V `AuthDotJson`, `to_api_provider`]:\n  `ApiKey` → upstream `https://api.openai.com`, prefix `/v1`; the whole ChatGPT\n  family → upstream `https://chatgpt.com`, prefix `/backend-api/codex`. The\n  wrapper reads `auth_mode` from `~/.codex/auth.json` **by existence/enum value,\n  it never prints tokens**; `BVSALA_CODEX_AUTH=api-key|chatgpt` forces it.\n\n## Manual (API key): `-c openai_base_url=…`\n\n```bash\nBVSALA_GATEWAY_UPSTREAM=https://api.openai.com bvsala gateway     # window 1: http://127.0.0.1:8402\ncodex -c openai_base_url=http://127.0.0.1:8402/v1                 # window 2 — WITH /v1, no trailing slash\n```\n\nCodex appends `/responses` (`POST {base_url}/responses`, always `stream: true`)\n[V]. If you already have the Anthropic gateway on 8402 for other terminals,\nstart this one on another port (`--port 8403`) and point there: a gateway talks\nto a single upstream.\n\nDo not write it in `~/.codex/config.toml`: it would stay fixed there and Codex\nwould fail every time the gateway is not running. The per-session `-c` is the\nway.\n\n## Checking that it works\n\nIn the gateway log you will see, in this order, the real session (30 Aug):\n\n```\n[gateway] GET /backend-api/codex/models → 200\n[gateway] GET /backend-api/codex/responses → 426 (WebSocket not supported; the client falls back to HTTP)\n[gateway] POST /backend-api/codex/responses → client closed after the final usage; metered anyway\n[gateway] POST /backend-api/codex/responses  · gpt-5.5 · $0.210766 (in 41880, cache↑0 cache↓2432, out 5)\n```\n\n(With an API key the route is `/v1/responses`.) The line with a `$` is the\nmeasurement.\n\n**What it meters:** the `usage` of `event: response.completed` with OpenAI's\nofficial formula (`uncached input = input − cached − writes`; `cached` at the catalog's\ncached rate; `writes` at 1.25×, the official premium of gpt-5.6+) [V]. Three\nthings real traffic taught and the gateway already handles:\n\n- Codex **closes the connection as soon as it receives `response.completed`**;\n  the gateway meters anyway with the usage it already observed (\"metered anyway\"\n  in the log).\n- The ChatGPT backend serves the SSE **without a `content-type` header**; on the\n  `…/responses` routes the gateway assumes SSE if it is missing.\n- Codex sends the request body **compressed with zstd**; the gateway forwards it\n  intact and reads the `model` through the `content-encoding` (Node ≥ 22.15 for\n  zstd; on a Node without zstd the request goes through and is not metered).\n\n## The typical pitfall\n\n1. **The prefix.** With an API key it is **exactly** `/v1`. With the ChatGPT\n   family the base_url has to end **exactly** in `/backend-api/codex` or\n   `supports_codex_backend_routes()` switches off [V]. Mixing them = a silent\n   404.\n2. **A `failed to connect to websocket: HTTP error: 426` line** on startup is\n   normal: Codex tries WebSocket first (`supports_websockets: true` is hardcoded\n   and cannot be turned off by config [V]); the gateway answers `426 Upgrade\n   Required` and the fallback to HTTP is immediate and sticky per session [V\n   test `websocket_fallback.rs`]. No \"Reconnecting…\".\n3. **`failed to refresh available models: unknown variant …`** comes from your\n   Codex version against its backend: it appears just the same **without** the\n   gateway (checked).\n4. **Trailing slash.** `…/v1/` no.\n\n## ChatGPT subscription mode — validated, metered, no saving credited\n\nValidated by hand on 30 Aug (prefix `/backend-api/codex`, upstream\n`https://chatgpt.com`): 200, stream intact, `usage` present in\n`response.completed` and a `measured` record in ingestion. **But a subscriber\ndoes not pay per token**: the figure they see is the list-price equivalent for\nan API key, not an invoice; that is why this traffic is **credited no saving** —\nthe same as the subscription OAuth in Claude Code (`docs/PASARELA-F0.md`). (The\ncommission on measured savings was an earlier plan and is closed: today the\ngateway is free and the only thing paid for is UnTwice Cloud, which is\noptional.) OpenAI neither blesses nor forbids proxying a subscription (silence\nfrom its staff, unlike Anthropic, which documents it). The stance is identical\nto Claude Code's: zero persistence of `Authorization` / `ChatGPT-Account-ID`, an\nunmodified binary, and it is not promoted as a saving mode.\n\n**Zero saving by design:** the gateway classifies as subscription the traffic\nof `/backend-api/…` or with a chatgpt.com upstream (and Claude Code's with\n`anthropic-beta: oauth-*`) and credits it no saving: `baseline == actual`. The\ngap that remains: the record carries no label of its own on the wire, so the\ndashboard does not tell a subscription from an API key (it needs a migration;\noutside this front).\n\n## Validations by hand\n\n- ✅ (b) ChatGPT subscription: 426 → fallback, 200, stream intact, `usage`\n  present, a `measured` record (30 Aug).\n- ⏳ (a) A session with an **API key** (route `/v1/responses` against\n  api.openai.com): same mechanics, pending an account with an API key.\n- ⏳ (c) Plausibility of `cached + writes ≤ input` on a repeated prompt of more\n  than 1,024 tokens (OpenAI acknowledged wrong counters at the launch of 5.6).\n  The gateway already clamps to the side that under-measures if it does not add\n  up.\n- ⏳ Compare the gateway's figure with the provider's console on a long session\n  (Codex prints its own \"tokens used\"; BV-SALA's source is the provider's\n  `usage`, not that counter).\n\n## BYOK note\n\nThe documented recipe is **API key only**. The gateway persists no credential;\nsavings are credited only on API-key usage.\n",
  "continue": "# Continue (`cn` CLI and extensions) through the gateway\n\n**Source:** `docs/investigacion/2026-09-27/agentes-de-codigo.md`: code of\n`continuedev/continue` (extension v2.1.0, June 2026) and its `cn` docs. Continue\nis configured through a **file** (`~/.continue/config.yaml`, the same one for\nthe CLI and for the VS Code and JetBrains extensions) [V]: there is no wrapper,\n`bvsala doctor` prints the block.\n\n## The shape of the URL [V]\n\nContinue's `anthropic` provider has a default `apiBase` of\n`https://api.anthropic.com/v1/`, adds the trailing slash if it is missing and\nresolves `new URL(\"messages\", apiBase)`. So: **with `/v1`**; it adds the\ntrailing slash itself.\n\n## `~/.continue/config.yaml`\n\n```yaml\nmodels:\n  - name: Claude via bvsala\n    provider: anthropic\n    model: <Anthropic model id>\n    apiKey: <your Anthropic API key>\n    apiBase: http://127.0.0.1:8402/v1\n```\n\nAnd `bvsala gateway` running separately. On the CLI, `cn --config <file>` with a\nfile that carries that `apiBase` works too.\n\n## Checking\n\n```\n[gateway] POST /v1/messages  · <model> · $0.001234 (in 120, cache↑0 cache↓0, out 8)\n```\n\n- `[gateway] POST /messages → 404` → the `/v1` is missing.\n- nothing in the log → the active model is not the one in this block.\n\n## The typical pitfall\n\n- **Gateway off with the config written**: Continue fails with that model until\n  you start `bvsala gateway`.\n- Autocomplete uses its own model (`roles: [autocomplete]`): if it does not\n  point at the gateway, it is not metered.\n\n## BYOK note\n\n**API key only.** Never the OAuth of a Claude Pro/Max subscription.\n",
  "copilot": "# GitHub Copilot (CLI and VS Code) through the gateway — only with your own key\n\n**Source:** `docs/investigacion/2026-09-27/agentes-de-codigo.md`: GitHub's\nofficial docs \"Using your own LLM models in GitHub Copilot CLI\" (source in\n`github/docs`, consulted on 2026-09-27) and VS Code's \"AI language models in\nVS Code\" (dated 2026-09-16).\n\n**First of all:** Copilot only goes through a base URL when you use **your own\nprovider key (BYOK)**. The models GitHub hosts go to GitHub and cannot be\nmetered here; `/usage` shows their spend (GitHub AI credits and tokens per\nmodel). With BYOK, the CLI works **without a GitHub account** [V].\n\n## Copilot CLI\n\n### What you need\n\n- `copilot` on the PATH (on Windows, the native installer: npm's `.cmd` shim\n  cannot be launched safely with arguments and `bvsala` refuses with a guide).\n- BYOK configured and working **directly** [V]:\n\n  ```bash\n  export COPILOT_PROVIDER_TYPE=anthropic\n  export COPILOT_PROVIDER_BASE_URL=https://api.anthropic.com\n  export COPILOT_PROVIDER_API_KEY=…          # your Anthropic key\n  export COPILOT_MODEL=<Claude model>\n  ```\n\n  (With OpenAI, the default type, the base URL is `https://api.openai.com/v1`: see \"The `openai` type\" below.)\n- `bvsala` installed. Open core: with no keys it starts in Community mode; `BIVELIO_SERVICE_KEY` (optional) adds the cloud dashboard (see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n### Wrapper: `bvsala copilot [args…]`\n\n```bash\nbvsala copilot\n```\n\nWith `COPILOT_PROVIDER_TYPE=anthropic`, it starts the gateway against\n`api.anthropic.com` and launches `copilot` with `COPILOT_PROVIDER_BASE_URL`\npointing at the gateway, **with the same path you already had**. Your model and\nyour key are not touched. On exit it prints how many requests it metered and\nwhich ones it forwarded without metering, and why.\n\nIt refuses, before starting anything and with the reason, when:\n\n- there is no `COPILOT_PROVIDER_BASE_URL` (you are on GitHub's models: nothing to meter);\n- the type is `openai` (the default one): not yet, see below;\n- the type is `azure` or another one, or the base URL is not\n  `https://api.anthropic.com`: the gateway only prices the provider's own API at\n  its list price, and Azure, a local model or a reseller bill differently (or\n  nothing).\n\n### Manual (`anthropic` type)\n\n```bash\nbvsala gateway                                                   # Anthropic, 8402\nCOPILOT_PROVIDER_BASE_URL=http://127.0.0.1:8402 copilot          # NO /v1\n```\n\nEvery `POST /v1/messages` is metered with its counter (Messages always carries\nit).\n\n### The `openai` type: no wrapper until it is validated by hand\n\nThe official docs describe it as \"any other OpenAI Chat Completions\nAPI‑compatible endpoint\" [V], but the CLI's changelog says that since 1.0.64 it\nalso speaks the **Responses API over WebSocket** with BYOK (\"Add websocket\nresponses support for BYOK OpenAI-compatible providers\") [V]. The gateway\nanswers **426** to every WebSocket attempt (that is how Codex falls back to\nHTTP), and **we do not know** whether the Copilot CLI does the same: the CLI is\nnot open source. A wrapper that can break the session is not published without\ntesting it. By hand, and watching the log:\n\n```bash\nbvsala gateway --upstream openai --port 8403\nCOPILOT_PROVIDER_BASE_URL=http://127.0.0.1:8403/v1 copilot       # WITH /v1\n```\n\n- `… → 426 (WebSocket not supported …)` followed by `POST /v1/responses` or\n  `POST /v1/chat/completions` lines with a `$` → the CLI fell back to HTTP and it\n  is metered.\n- Only the 426 and the session fails → it does not work behind the gateway; go\n  back to the direct URL.\n- `not metered: the request did not ask for usage` → restart the gateway with\n  `BVSALA_GATEWAY_USAGE_INJECT=1`.\n\n### What does not go through here\n\nWhat goes to GitHub even with BYOK (`/delegate`, code search, telemetry without\n`COPILOT_OFFLINE=true`) is not inference from your provider [V].\n\n## Copilot in VS Code (BYOK, \"Custom Endpoint\")\n\nIt is neither detected nor wrapped (it is an extension): `bvsala doctor` prints\nthe recipe.\n\n1. **Manage Language Models** → **Add Models** → **Custom Endpoint**.\n2. API type: **Messages** (Anthropic). VS Code opens `chatLanguageModels.json`.\n3. In the model, the **full path** in `url`:\n\n   ```json\n   \"url\": \"http://127.0.0.1:8402/v1/messages\"\n   ```\n\n   VS Code uses as is a URL that already carries `/messages`,\n   `/chat/completions` or `/responses`; otherwise it appends the path and, if it\n   is missing, `/v1` [V]. With the full path there is nothing to guess.\n4. `bvsala gateway` running separately.\n\nVS Code's BYOK covers chat and the utility tasks (titles, commit messages) [V];\ninline suggestions and embeddings stay on GitHub and are not metered here. The\nutility tasks use `chat.utilityModel` and `chat.utilitySmallModel`, not the chat\nmodel: if you want to meter them, point them at a Custom Endpoint model too.\n\n## BYOK note\n\nYour key, your invoice: this is exactly the case the gateway meters. Never route\nthe OAuth of a Claude Pro/Max subscription through here: Anthropic forbids it in\nthird-party harnesses.\n",
  "crush": "# Crush through the gateway\n\n**Source:** `docs/PASARELA-S3-TERMINALES.md` §3 [V]. Crush (Charm) configures\nproviders through **`~/.config/crush/crushrc`** (a Bash script); `crush.json` is\n**deprecated** (verified 2026-08-30). Its Go SDK resolves paths relatively, and\nthat dictates the shape of the URL: **with `/v1`, no trailing slash**.\n\n## What you need\n\n- `crush` installed.\n- `ANTHROPIC_API_KEY` exported (Crush removed its Claude OAuth in January 2026:\n  API key only).\n- `bvsala` installed. Open core: with no keys the gateway starts in Community mode (free, zero telemetry: it measures every request, and one lever is on by default, cache TTL tuning); `BIVELIO_SERVICE_KEY` only adds the cloud dashboard (see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n## User config: `~/.config/crush/crushrc`\n\nAdd this line:\n\n```bash\nprovider add bvsala --type anthropic --base-url http://127.0.0.1:8402/v1 --api-key \"$ANTHROPIC_API_KEY\"\n```\n\nAnd choose the `bvsala` provider in Crush. Not `crush.json`: deprecated.\n\nThere is no `bvsala crush` wrapper: the routing is user config. The `bvsala\ndoctor --write crush` planned in S3 will append that line, commented, to your\n`crushrc` (with a `.bak` copy); it does not exist yet, and today `bvsala doctor`\nonly prints the line.\n\n## Starting and checking\n\n```bash\nbvsala gateway        # http://127.0.0.1:8402\ncrush\n```\n\n```\n[gateway] POST /v1/messages  · <model> · $0.001234 (in 120, cache↑0 cache↓0, out 8)\n```\n\n## The typical pitfall\n\n- **Trailing slash.** `--base-url http://127.0.0.1:8402/v1/` → the Go SDK\n  resolves relatively and asks for `/v1/v1/messages` →\n  `[gateway] POST /v1/v1/messages → 404` [V]. No slash.\n- **No `/v1`** → `[gateway] POST /messages → 404`.\n- **`crush.json`** → deprecated; if you have an old one with another provider,\n  it may still win. Use `crushrc`.\n\n## BYOK note\n\n**API key only.** Crush already removed its Claude OAuth; the gateway would\nforward any credential without blinking, but this is the recipe.\n",
  "cursor": "# Cursor (BYOK: your own OpenAI-compatible key)\n\nCursor only goes through a local gateway when the request is sent with **your**\nprovider key: its own models travel through Cursor's servers and do not reach\n`127.0.0.1` (its usage dashboard meters those).\n\n**Mechanism [I]:** Cursor → Settings → Models → **OpenAI API Base URL**. The\nOpenAI-compatible requests made with your key go out to that URL.\n\n## Recipe\n\n1. Start the gateway with the upstream you want (one gateway per upstream):\n\n   ```bash\n   bvsala gateway --upstream openai --port 8402\n   ```\n\n2. In Cursor: Settings → Models → **OpenAI API Base URL** =\n   `http://127.0.0.1:8402/v1` (**with** `/v1`) for `--upstream openai`.\n   Another upstream keeps its provider's own path, because the gateway swaps\n   only the origin: `http://127.0.0.1:8402/compatible-mode/v1` for `qwen`,\n   `…/api/paas/v4` for `glm`, `…/v1beta/openai` for `gemini`, `…/api/v1` for\n   `openrouter`, no path for `deepseek`, and `…/v1` for `moonshot`, `minimax`,\n   `ollama`, `vllm` and `lmstudio` (the full table:\n   [OpenAI-compatible upstreams](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md#openai-compatible-upstreams-keep-the-providers-own-path)).\n\n3. Add an OpenAI-compatible model with your API key, as you would without the\n   gateway.\n\n## What is metered and what is not\n\n- Metered: what Cursor sends with YOUR key to that base URL, at list price for\n  the models with a row in the catalog.\n- Not metered: Cursor's own models (its usage dashboard is the meter there) and\n  streams without `stream_options.include_usage`.\n\n## Checking that it meters\n\nThe gateway log has to show `POST /v1/chat/completions …` with a `$` (with\nanother upstream, its own path: `POST /compatible-mode/v1/chat/completions …`\nfor `qwen`).\n",
  "deepseek": "# Claude Code with DeepSeek (an endpoint in Anthropic's format)\n\nDeepSeek publishes an endpoint compatible with the Anthropic protocol\n(`https://api.deepseek.com/anthropic`): the gateway rewrites `/v1/messages` to\n`/anthropic/v1/messages` automatically, so Claude Code talks to DeepSeek without\ntouching its configuration **[V] in a test** (`test/gateway-gemini.test.ts`).\n\nWhy it is worth it: `deepseek-flash` cache reads cost $0.006/1M at peak and\n$0.003/1M off-peak, and its off-peak input $0.15/1M — the most aggressive cheap\nsibling for Claude traffic.\n\n## Recipe\n\n```bash\nbvsala gateway --upstream deepseek --port 8402\nANTHROPIC_BASE_URL=http://127.0.0.1:8402 \\\nANTHROPIC_AUTH_TOKEN=\"$DEEPSEEK_API_KEY\" \\\nANTHROPIC_MODEL=deepseek-flash \\\nclaude\n```\n\n## Notes\n\n- It is metered at list price for `deepseek-flash` and `deepseek-v4-pro` (the\n  catalog prices them at PEAK, the conservative side: off-peak is half).\n- `deepseek-chat` (the classic alias) has no row of its own: it is forwarded and\n  the log says \"not metered\". Use `deepseek-flash`.\n- Cache TTL tuning, the gateway's default lever, has nothing to save here:\n  DeepSeek's Anthropic endpoint ignores `cache_control` and reports\n  `cache_creation_input_tokens` as 0 (its\n  [Anthropic API guide](https://api-docs.deepseek.com/guides/anthropic_api),\n  read on 2026-11-22), so there is no cache-write premium to lower and no saving\n  is credited on this traffic. DeepSeek caches on its own: its cache hits show\n  up as `cache↓` in the log line and are metered at the peak hit price, like\n  the rest of the row: $0.006/1M for `deepseek-flash` and $0.044/1M for\n  `deepseek-v4-pro` ([pricing page](https://api-docs.deepseek.com/quick_start/pricing),\n  read on 2026-12-15; up to catalogue 2026-12-14 both rows used $0.003/1M).\n- The quality of the model is your business: the gateway does not route by\n  quality, it only meters what you send it.\n",
  "droid": "# Droid (Factory) through the gateway\n\n**Source:** `docs/PASARELA-S3-TERMINALES.md` §3 and Factory's BYOK docs\n(<https://docs.factory.com/cli/byok/overview>, read on 2026-11-22). Droid is\n**closed source**; the routing mechanism is in its official docs [V]\n(`~/.factory/settings.json` → `customModels[]` with `provider: \"anthropic\"`), and\nso is the base URL without `/v1` (they give `https://api.anthropic.com` for\nthis provider), but **it has not been validated by hand against the gateway\nlog yet.** This guide says so plainly.\n\n## What you need\n\n- `droid` installed, in BYOK mode with your Anthropic **API key**.\n- `bvsala` installed. Open core: with no keys the gateway starts in Community mode (free, zero telemetry: it measures every request, and one lever is on by default, cache TTL tuning); `BIVELIO_SERVICE_KEY` only adds the cloud dashboard (see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n## User config: `~/.factory/settings.json`\n\n```json\n{\n  \"customModels\": [\n    {\n      \"model\": \"<Anthropic model id>\",\n      \"displayName\": \"<display name>\",\n      \"provider\": \"anthropic\",\n      \"baseUrl\": \"http://127.0.0.1:8402\",\n      \"apiKey\": \"<your Anthropic API key>\"\n    }\n  ]\n}\n```\n\nIt is the same block `bvsala doctor` prints. The fields, from Factory's BYOK\ndocs [V]: `model` (required: the model id sent to the API, such as\n`claude-sonnet-5-5`), `displayName` (the label under **Custom Models** in\n`/model`), `provider`, `baseUrl` and `apiKey` (Factory also accepts an\nenvironment variable reference there, such as `${ANTHROPIC_API_KEY}`). Keep the\nrest of your `settings.json` (the `doctor --write droid` planned in S3 will do\nthe conservative JSON merge with a `.bak` copy; it does not exist yet, and today\n`bvsala doctor` only prints the block).\n\n## Validate by hand (mandatory before you trust it)\n\n1. `bvsala gateway` in one window.\n2. Launch `droid` with that custom model and ask a trivial question.\n3. Look at the gateway log:\n   - `[gateway] POST /v1/messages  · <model> · $…` → the shape without `/v1` is\n     the right one. Record it in S3 as validated by hand.\n   - `[gateway] POST /messages → 404` → Droid only appends `/messages`: change\n     the `baseUrl` to `http://127.0.0.1:8402/v1` and repeat.\n   - nothing in the log → Droid is not reading the custom model; check that it\n     is the selected model (`/model` → **Custom Models**, by its `displayName`).\n\n## The typical pitfall\n\n- **Guessing the `/v1`**: that is why the validation step exists. A malformed\n  URL fails silently (a 404 from the upstream, not metered).\n- **The API key goes in the JSON**: it is user config on your machine; do not\n  copy it to any repo or paste it in a ticket.\n\n## BYOK note\n\n**API key only.** Droid is BYOK; Anthropic forbids the Claude Pro/Max OAuth in\nthird-party harnesses, and this recipe does not cover it.\n",
  "gemini": "# Gemini CLI\n\n`bvsala gemini` launches the Gemini CLI through the local gateway, without\ntouching its configuration.\n\n**Mechanism [V]:** the Gemini CLI only speaks the generativelanguage protocol;\nthe gateway understands it (`:generateContent` and `:streamGenerateContent`,\nwith `alt=sse` SSE or line-delimited JSON) and reads the `usageMetadata` of\nevery response. The CLI's `GOOGLE_GEMINI_BASE_URL` points at the gateway, and\nyour `GEMINI_API_KEY` travels in `x-goog-api-key`, intact.\n\n## Requirements\n\n- `bvsala` installed (`npm i -g @bivelio/savings-layer`). With no keys it starts\n  in Community mode; `BIVELIO_SERVICE_KEY` (optional) adds the dashboard.\n- The Gemini CLI installed and your `GEMINI_API_KEY` exported.\n\n## One command\n\n```bash\nbvsala gemini\n```\n\nOn exit it prints how many requests it metered and which ones it forwarded\nwithout metering, and why.\n\n## By hand\n\n```bash\nbvsala gateway --upstream gemini --port 8402   # the gateway with the Gemini dialect\nGOOGLE_GEMINI_BASE_URL=http://127.0.0.1:8402 gemini\n```\n\n## Checking that it meters\n\nThe gateway log has to show `POST /v1beta/models/…:streamGenerateContent` with\na `$` and the tokens. Models with a list price in the catalog are metered at\nlist price; one without a row is forwarded and the line says so.\n",
  "goose": "# Goose through the gateway\n\n**Source:** `docs/PASARELA-S3-TERMINALES.md` §3 [V]. Goose speaks the pure\nAnthropic dialect and authenticates with `x-api-key` + `anthropic-version`,\nwhich the forwarding passes intact: **nothing to change in the gateway**, it is\nall in the shape of the URL.\n\n## What you need\n\n- `goose` on the PATH, with the Anthropic provider chosen.\n- `ANTHROPIC_API_KEY` exported (Goose is BYOK only).\n- `bvsala` installed. Open core: with no keys the gateway starts in Community mode (free, zero telemetry: it measures every request, and one lever is on by default, cache TTL tuning); `BIVELIO_SERVICE_KEY` only adds the cloud dashboard (see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n## Wrapper: `bvsala goose`\n\n```bash\n# export BIVELIO_SERVICE_KEY=bvk_…  # OPTIONAL: only adds the cloud dashboard; uncomment it with your real key (without it: Community mode)\nbvsala goose                       # an exact mirror of `bvsala claude`\n```\n\nAn exact mirror of `bvsala claude`: an ephemeral gateway, `goose` launched with\n`ANTHROPIC_HOST=http://127.0.0.1:<port>`, everything dies on exit. The table\nlives in `gateway/envoltorios.ts`. The manual recipe below is literally the\nsame.\n\n## Manual: `ANTHROPIC_HOST`\n\n```bash\nbvsala gateway                                        # window 1: http://127.0.0.1:8402\nANTHROPIC_HOST=http://127.0.0.1:8402 goose            # window 2 — NO /v1\n```\n\n`ANTHROPIC_HOST` **overrides** whatever is in `config.yaml` [V], so there is no\nneed to touch any file. No `/v1`, no trailing slash: Goose appends\n`/v1/messages` on its own.\n\n## Checking that it works\n\n```\n[gateway] POST /v1/messages  · <model> · $0.001234 (in 120, cache↑0 cache↓0, out 8)\n```\n\n## The typical pitfall\n\n- **`/v1` in `ANTHROPIC_HOST`** → `[gateway] POST /v1/v1/messages → 404`. Remove it.\n- **Writing the host in `config.yaml`** instead of the variable: it works, but\n  it stays fixed and Goose fails every time the gateway is not running. The\n  per-session environment variable is the way; the env overrides the file\n  anyway.\n\n## BYOK note\n\n**API key only.** Anthropic forbids using the Claude Pro/Max OAuth in\nthird-party harnesses; Goose is BYOK and so is this recipe. The gateway would\nforward any credential without blinking — that is not a recipe.\n",
  "kilo": "# Kilo Code through the gateway\n\n**Source:** `docs/investigacion/2026-09-27/agentes-de-codigo.md` (code of\n`Kilo-Org/kilocode` v7.8.1, 2026-09-25). Since the 7 series, Kilo is a fork of\nopencode (`.opencode-version`: v1.18.26): the CLI (`kilo`), the VS Code\nextension and the JetBrains one read the same configuration, `kilo.json`, and\nthe `anthropic` provider is pointed with `provider.anthropic.options.baseURL`.\nIts protocol layer appends `/messages` to `https://api.anthropic.com/v1`: **with\n`/v1`** [V]. This replaces the previous recipe (a custom provider through the\nUI, shape inferred).\n\n## What you need\n\n- Kilo (the `kilo` CLI, or the extension) with the **`anthropic`** provider and your Anthropic **API key**.\n- `bvsala` installed. Open core: with no keys the gateway starts in Community mode (free, zero telemetry: it measures every request, and one lever is on by default, cache TTL tuning); `BIVELIO_SERVICE_KEY` only adds the cloud dashboard (see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n**What does not go through here:** Kilo's default provider is its own gateway\n(Kilo Gateway, models hosted by Kilo with its account). That traffic goes to\nKilo, not to a base URL of yours, and is not metered. Neither are the other\nproviders.\n\n## Wrapper (CLI): `bvsala kilo [args…]`\n\n```bash\n# export BIVELIO_SERVICE_KEY=bvk_…  # OPTIONAL: only adds the cloud dashboard; uncomment it with your real key (without it: Community mode)\nbvsala kilo\n```\n\nKilo accepts the whole configuration in `KILO_CONFIG_CONTENT` and merges it on\ntop of the global one and the project one [V]. The wrapper starts an ephemeral\ngateway and launches `kilo` with that variable pointing the `anthropic` provider\nat `http://127.0.0.1:<port>/v1`. **It writes nothing to disk.** If you already\nexport your own `KILO_CONFIG_CONTENT`, it merges it and only changes that\n`baseURL`; if it is not a JSON object, it refuses before starting without\nrepeating its value. On exit it prints how many requests it metered and which\nones it forwarded without metering, and why.\n\n## Manual (CLI and extensions): `~/.config/kilo/kilo.json`\n\n```json\n{\n  \"provider\": {\n    \"anthropic\": {\n      \"options\": {\n        \"baseURL\": \"http://127.0.0.1:8402/v1\"\n      }\n    }\n  }\n}\n```\n\n**With `/v1`, no trailing slash.** Precedence (lowest to highest): global\n(`~/.config/kilo/kilo.json`), `KILO_CONFIG`, project (`./kilo.json`,\n`.kilo/kilo.json`), `KILO_CONFIG_CONTENT`, managed [V]. Start the gateway\nseparately with `bvsala gateway`.\n\n## Checking\n\n```\n[gateway] POST /v1/messages  · <model> · $0.001234 (in 120, cache↑0 cache↓0, out 8)\n```\n\n- `[gateway] POST /messages → 404` → the `/v1` is missing.\n- `[gateway] POST /v1/v1/messages → 404` → there is one `/v1` too many.\n- nothing in the log → the active model does not belong to the `anthropic` provider (Kilo Gateway?).\n\n## The typical pitfall\n\n- **Gateway off with the config written**: `kilo.json` remembers the base URL;\n  without `bvsala gateway` running, Kilo fails until you start it or remove the\n  key. The wrapper does not have this pitfall.\n\n## BYOK note\n\n**API key only.** Anthropic forbids using the Claude Pro/Max OAuth in\nthird-party harnesses; this recipe is the `anthropic` provider with an API key.\n",
  "not-supported": "# What the gateway does not meter today, and why\n\n**Source:** `docs/investigacion/2026-09-27/agentes-de-codigo.md`. Saying no is\npart of the recipe: a terminal pointed at the gateway that cannot be metered\nwould mean paying for an empty proxy.\n\n> Update 2026-11 (open core): Gemini CLI **is now metered**\n> ([gemini.md](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/gemini.md)) and Cursor **now has a recipe** for its BYOK base URL\n> override ([cursor.md](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/cursor.md)). What is left here are the cases that are\n> still not metered.\n\n## Copilot with GitHub's models — does not go through a base URL\n\nWithout BYOK, Copilot (CLI and VS Code) uses the models GitHub hosts, which go\nto GitHub and not to a base URL of yours. With BYOK it is metered: see\n[copilot.md](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/copilot.md).\n\n## Kilo Gateway — does not go through a base URL of yours\n\nKilo's default provider is its hosted models; that traffic goes to Kilo. With\nthe `anthropic` provider and your key it is metered: see [kilo.md](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/kilo.md).\n\n## Cursor with its own models — does not go through a base URL of yours\n\nWith Cursor's models (no BYOK) the requests go to Cursor's servers and do not\nreach a gateway on `127.0.0.1`; its usage dashboard is the meter there. With\nyour own OpenAI-compatible key it is metered: see [cursor.md](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/cursor.md).\n\n## Local models (Ollama, vLLM, LM Studio) — no list price\n\nThey are forwarded and the log says so; there is no list price to meter in\ndollars. See [ollama.md](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/ollama.md).\n",
  "ollama": "# Ollama, vLLM and LM Studio (local models)\n\nThe gateway can also sit in front of a local OpenAI-compatible server: useful to\ngive an agent a free local tier while the gateway keeps metering the paid calls.\n\n```bash\nbvsala gateway --upstream ollama --port 8402    # http://localhost:11434\nbvsala gateway --upstream vllm --port 8402      # http://localhost:8000\nbvsala gateway --upstream lmstudio --port 8402  # http://localhost:1234\n```\n\nThen point any OpenAI SDK at `http://127.0.0.1:8402/v1` (**with** `/v1`).\n\n**Honesty about the measurement:** local models have no list price, so this\ntraffic is forwarded and the log says so (`not metered: model \"…\" has no list\nprice in the catalog`). Nothing is credited in dollars; the value is\noperational: a single base URL for every model, with the metering of the paid\nproviders working alongside.\n",
  "opencode": "# opencode through the gateway\n\n**Source:** `docs/PASARELA-S3-TERMINALES.md` §3 [V] and\n`docs/investigacion/2026-09-27/agentes-de-codigo.md` (code of\n`anomalyco/opencode` v1.18.32, 2026-09-27). opencode routes through\n**configuration**, and its protocol layer appends `/messages` to\n`https://api.anthropic.com/v1` by default: that is why the URL carries `/v1`\nhere [V].\n\n## What you need\n\n- `opencode` installed, the `anthropic` provider with your Anthropic **API key**.\n- `bvsala` installed. Open core: with no keys the gateway starts in Community mode (free, zero telemetry: it measures every request, and one lever is on by default, cache TTL tuning); `BIVELIO_SERVICE_KEY` only adds the cloud dashboard (see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n## Wrapper: `bvsala opencode [args…]`\n\n```bash\n# export BIVELIO_SERVICE_KEY=bvk_…  # OPTIONAL: only adds the cloud dashboard; uncomment it with your real key (without it: Community mode)\nbvsala opencode\n```\n\nopencode accepts the whole configuration in the `OPENCODE_CONFIG_CONTENT`\nvariable and merges it **on top of** the global one and the project one\n(`config.ts`: it is loaded after the global `opencode.json`, the project one and\n`.opencode/`; only the remote account config and the one managed by the company\ncome later) [V]. The wrapper starts an ephemeral gateway and launches `opencode`\nwith that variable pointing `provider.anthropic.options.baseURL` at\n`http://127.0.0.1:<port>/v1`. **It writes nothing to disk** and everything dies\non exit.\n\n- If you already export your own `OPENCODE_CONFIG_CONTENT`, the wrapper\n  **merges** it: it only changes `provider.anthropic.options.baseURL`; your key,\n  your models and the rest stay the same. If it is not a JSON object (JSONC with\n  comments, for example), it refuses before starting and does not repeat its\n  value.\n- Only the `anthropic` provider goes through the gateway. The other providers\n  (OpenAI, OpenCode Zen, OpenRouter…) go direct and are not metered.\n- On exit it prints how many requests it metered and which ones it forwarded\n  without metering, and why.\n\n## Manual: `~/.config/opencode/opencode.json`\n\n```json\n{\n  \"provider\": {\n    \"anthropic\": {\n      \"options\": {\n        \"baseURL\": \"http://127.0.0.1:8402/v1\"\n      }\n    }\n  }\n}\n```\n\n**With `/v1`, no trailing slash.** It is the\n`provider.anthropic.options.baseURL` key [V]. The project `opencode.json`\noverrides the global one: if you have one in the repo, that is the one that\nwins.\n\n### Alternative [V]: `baseURL` from an environment variable\n\n```json\n{ \"provider\": { \"anthropic\": { \"options\": { \"baseURL\": \"{env:BVSALA_BASE_URL}\" } } } }\n```\n\nWritten once, it enables a pure-env use (`BVSALA_BASE_URL=http://127.0.0.1:8402/v1 opencode`).\n**Pitfall:** without the variable, the `baseURL` is empty and opencode does not\nwork.\n\n## Starting and checking\n\n```bash\nbvsala gateway        # http://127.0.0.1:8402\nopencode\n```\n\n```\n[gateway] POST /v1/messages  · <model> · $0.001234 (in 120, cache↑0 cache↓0, out 8)\n```\n\n## The typical pitfall\n\n- **No `/v1`** → opencode asks for `http://127.0.0.1:8402/messages` → `[gateway] POST /messages → 404`.\n- **Trailing slash** (`…/v1/`) → no.\n- **A project config** with another `baseURL` overriding the global one without\n  you knowing (it does not happen with the wrapper: its variable wins over\n  both).\n- **Gateway off with the config written**: opencode fails until you start\n  `bvsala gateway` again. The config is persistent; the gateway is not. (The\n  `{env:…}` variant without exporting the variable also fails, because it is\n  empty.) The wrapper does not have this pitfall.\n\n## BYOK note\n\n**API key only.** opencode expressly documents that the Claude Pro/Max OAuth\ncannot be used in third-party harnesses; this recipe respects that.\n",
  "qwen-code": "# Qwen Code through the gateway\n\n**Source:** `docs/PASARELA-S3-TERMINALES.md` §3 [V]. Qwen Code with the\nAnthropic provider speaks the pure Anthropic dialect (the official TS SDK), so\nthe current meter understands it without changes. qwen models travel another\nway (further down).\n\n## What you need\n\n- `qwen` on the PATH.\n- **An Anthropic API key** (`ANTHROPIC_API_KEY`) and a Claude model id in\n  `ANTHROPIC_MODEL`, with Qwen Code configured to use the Anthropic auth type.\n- `bvsala` installed. Open core: with no keys the gateway starts in Community mode (free, zero telemetry: it measures every request, and one lever is on by default, cache TTL tuning); `BIVELIO_SERVICE_KEY` only adds the cloud dashboard (see [README](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md)).\n\n## User config: `~/.qwen/settings.json`\n\nThe routing needs the `ANTHROPIC_BASE_URL` environment variable **and** Qwen\nCode on the Anthropic auth type, which `~/.qwen/settings.json` selects with the\nnested key `security.auth.selectedType`:\n\n```json\n{\n  \"security\": {\n    \"auth\": {\n      \"selectedType\": \"anthropic\"\n    }\n  }\n}\n```\n\nKeep the rest of your `settings.json`. **[V] in Qwen Code's source (v0.28.3,\n2026-11-21):** the settings schema reads `security.auth.selectedType`, the\n`--auth-type anthropic` flag overrides it for one run, and only when neither is\nset does Qwen Code pick the Anthropic type from `ANTHROPIC_API_KEY`,\n`ANTHROPIC_MODEL` and `ANTHROPIC_BASE_URL` together (a complete set of OpenAI\nor Gemini variables is checked before them). A top-level\n`\"selectedType\"` is not read; the old flat settings files used\n`\"selectedAuthType\"`, which current Qwen Code moves to\n`security.auth.selectedType` on its own. Qwen Code has no default model for the\nAnthropic type: export `ANTHROPIC_MODEL` (or set `model.name`).\n\n## Wrapper: `bvsala qwen`\n\n```bash\n# export BIVELIO_SERVICE_KEY=bvk_…  # OPTIONAL: only adds the cloud dashboard; uncomment it with your real key (without it: Community mode)\nbvsala qwen\n```\n\nA mirror of `bvsala claude` with `ANTHROPIC_BASE_URL`. The wrapper **does not\nread** `settings.json`: check yourself that `security.auth.selectedType` is\n`anthropic` (`bvsala doctor` reminds you of the path), or run\n`bvsala qwen --auth-type anthropic` (the arguments go to `qwen` as they are).\nThe manual recipe below is the same.\n\n## Manual: `ANTHROPIC_BASE_URL`\n\n```bash\nbvsala gateway                                         # window 1: http://127.0.0.1:8402\nANTHROPIC_BASE_URL=http://127.0.0.1:8402 ANTHROPIC_MODEL=claude-sonnet-5-5 qwen   # window 2 — NO /v1; any Claude model id\n```\n\nNo `/v1`: Anthropic's official TS SDK appends `/v1/messages` [V]. No trailing\nslash.\n\n## Checking that it works\n\n```\n[gateway] POST /v1/messages  · <model> · $0.001234 (in 120, cache↑0 cache↓0, out 8)\n```\n\n## The typical pitfall\n\n1. **`/v1` in the base URL** → `[gateway] POST /v1/v1/messages → 404`.\n2. **`security.auth.selectedType` is not `anthropic`** (after `/auth` with a\n   Qwen account, for example) → the gateway log shows nothing: Qwen Code is\n   talking to its default provider, not to you. The same happens if a\n   `modelProviders.anthropic` entry for your model has its own `baseUrl`: in Qwen\n   Code that wins over `ANTHROPIC_BASE_URL` [V in source].\n3. **qwen models (DashScope / Model Studio)** go through Qwen Code's `openai`\n   auth type, which this recipe does not route. The gateway can sit in front of\n   them with `bvsala gateway --upstream qwen` and the base URL\n   `http://127.0.0.1:<port>/compatible-mode/v1` (see\n   [OpenAI-compatible upstreams](https://github.com/BiVelio/bivelio-savings-layer/blob/main/docs/terminales/README.md#openai-compatible-upstreams-keep-the-providers-own-path))\n   **[I: not validated with Qwen Code]**.\n\n## BYOK note\n\n**API key only.** Anthropic forbids the Claude Pro/Max OAuth in third-party\nharnesses; Qwen Code has been BYOK since April 2026 and so is this recipe.\n"
};
