"""El cliente de Python publicado (`bvsala.Gateway`) con los SDK oficiales, por el
gateway que arranca gateway.mjs. Lo que se prueba es NUESTRO paquete: que envuelve
al cliente y devuelve el informe de cada llamada, con y sin streaming."""

import platform
import sys

import bvsala
from anthropic import Anthropic
from openai import OpenAI

url = sys.argv[1]
gw = bvsala.Gateway(url)
openai = gw.wrap(OpenAI(base_url=f"{url}/v1", api_key="prueba", max_retries=0))
anthropic = gw.wrap(Anthropic(base_url=url, api_key="prueba", max_retries=0))
mensajes = [{"role": "user", "content": "Hi"}]


def medido(respuesta, coste):
    informe = gw.report(respuesta)
    assert informe.metered, informe
    assert abs(informe.cost.actual - coste) < 1e-9, informe


r = openai.chat.completions.create(model="gpt-4o-mini", messages=mensajes)
assert r.choices[0].message.content == "hola", r
medido(r, 12 * 0.15e-6 + 3 * 0.6e-6)

trozos = openai.chat.completions.create(
    model="gpt-4o-mini", messages=mensajes, stream=True, stream_options={"include_usage": True}
)
texto = "".join(t.choices[0].delta.content or "" for t in trozos if t.choices)
assert texto == "hola", texto
medido(trozos, 12 * 0.15e-6 + 3 * 0.6e-6)

m = anthropic.messages.create(model="claude-opus-5-5", max_tokens=64, messages=mensajes)
assert m.content[0].text == "hola", m
medido(m, 12 * 4e-6 + 3 * 20e-6)

with anthropic.messages.stream(model="claude-opus-5-5", max_tokens=64, messages=mensajes) as s:
    assert s.get_final_text() == "hola"
medido(s, 12 * 4e-6 + 3 * 20e-6)

print(f"bvsala {bvsala.__version__} · Python {platform.python_version()} · OpenAI y Anthropic, con y sin streaming, medidos")
