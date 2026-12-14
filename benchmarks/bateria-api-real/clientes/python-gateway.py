"""CLIENTE DE PYTHON contra el gateway, con tráfico real.

El paquete `bvsala` de Python (packages/python/src) no llama al proveedor: lee del
gateway local el estado y el recibo de cada petición. Aquí las peticiones se hacen
con la biblioteca estándar (urllib) a través del gateway, pidiendo recibo con
`x-bvsala-report: 1`, y luego se leen con `bvsala.Gateway`: status(), report() y
totals(). La clave llega SOLO por el entorno (ANTHROPIC_API_KEY) y no se imprime.
Salida: una línea JSON.
"""
import json
import os
import sys
import urllib.error
import urllib.request

import bvsala

URL = os.environ["BATERIA_BASE_URL"].rstrip("/")
MODELO = os.environ.get("BATERIA_MODELO", "claude-haiku-4-5")
CLAVE = os.environ.get("ANTHROPIC_API_KEY", "")
errores = []
peticiones = []


def pedir(texto, stream):
    cuerpo = json.dumps({"model": MODELO, "max_tokens": 60, "stream": stream, "messages": [{"role": "user", "content": texto}]}).encode()
    req = urllib.request.Request(
        URL + "/v1/messages",
        data=cuerpo,
        method="POST",
        headers={"content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": CLAVE, "x-bvsala-report": "1"},
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            crudo = r.read().decode("utf-8", "replace")
            rid = r.headers.get("x-bvsala-request-id")
            entera = ("event: message_stop" in crudo) if stream else ('"stop_reason"' in crudo)
            peticiones.append({"stream": stream, "ok": True, "entera": entera, "reciboId": rid})
            return rid
    except urllib.error.HTTPError as e:
        # Solo el código: el cuerpo de un error del proveedor no se copia.
        errores.append(f"HTTP {e.code} en una petición {'con' if stream else 'sin'} stream")
    except Exception as e:  # noqa: BLE001
        errores.append(f"{type(e).__name__} en una petición {'con' if stream else 'sin'} stream")
    peticiones.append({"stream": stream, "ok": False})
    return None


g = bvsala.Gateway(URL, timeout=10.0)
estado = None
try:
    st = g.require_ready()
    estado = {"version": st.version, "upstream": st.upstream, "license": st.license_state, "metering": st.metering}
except Exception as e:  # noqa: BLE001
    errores.append(f"status(): {type(e).__name__}: {str(e)[:160]}")

ids = [
    pedir("Reply with the single word OK.", False),
    pedir("Name one prime number.", True),
    pedir("Reply with the single word OK.", False),  # la misma otra vez: el gateway no tiene caché de respuestas
    pedir("Name one even number.", True),
]
recibos = []
for rid in ids:
    if not rid:
        continue
    try:
        r = g.report(rid, wait=10.0)
        recibos.append({
            "status": r.status,
            "reason": r.reason,
            "model": r.model,
            "actualUsd": r.cost.actual if r.cost else None,
            "netSavingsUsd": r.cost.net_savings if r.cost else None,
            "basis": r.cost.basis if r.cost else None,
            "avoided": r.calls.avoided_llm if r.calls else None,
            "tokens": {"in": r.tokens.actual_input, "cached": r.tokens.provider_cached_input, "out": r.tokens.actual_output} if r.tokens else None,
        })
    except Exception as e:  # noqa: BLE001
        errores.append(f"report(): {type(e).__name__}: {str(e)[:160]}")
t = g.totals()
print(json.dumps({
    "bvsala": bvsala.__version__,
    "python": sys.version.split()[0],
    "estado": estado,
    "peticiones": peticiones,
    "recibos": recibos,
    "totales": {"requests": t.requests, "metered": t.metered, "not_metered": t.not_metered, "actual_cost_usd": t.actual_cost_usd, "net_savings_usd_by_basis": t.net_savings_usd_by_basis},
    "errores": errores,
}))
