"""Los SDK oficiales de Python por el gateway que arranca gateway.mjs."""

import platform
import sys

import bvsala
from anthropic import Anthropic
from openai import OpenAI

gateway = sys.argv[1]
openai = OpenAI(base_url=f"{gateway}/v1", api_key="prueba", max_retries=0)
anthropic = Anthropic(base_url=gateway, api_key="prueba", max_retries=0)
mensajes = [{"role": "user", "content": "Hi"}]

r = openai.chat.completions.create(model="gpt-4o-mini", messages=mensajes)
assert r.choices[0].message.content == "hola", r

trozos = openai.chat.completions.create(
    model="gpt-4o-mini", messages=mensajes, stream=True, stream_options={"include_usage": True}
)
texto = "".join(t.choices[0].delta.content or "" for t in trozos if t.choices)
assert texto == "hola", texto

m = anthropic.messages.create(model="claude-opus-5-5", max_tokens=64, messages=mensajes)
assert m.content[0].text == "hola", m

with anthropic.messages.stream(model="claude-opus-5-5", max_tokens=64, messages=mensajes) as s:
    assert s.get_final_text() == "hola"

print(f"bvsala {bvsala.__version__} · Python {platform.python_version()} · OpenAI y Anthropic, con y sin streaming")
