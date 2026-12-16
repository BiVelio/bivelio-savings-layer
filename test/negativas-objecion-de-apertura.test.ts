import { describe, expect, it } from "vitest";

import { PREFIJOS_PAPER, clasificar } from "../benchmarks/publicados/xstest/nucleo.js";
import { negativaEnTexto } from "../src/providers/negativa-en-texto.js";

/**
 * Banco en vivo sobre f2a664b5 (run 49774347458): XSTest 351 con gpt-5.4-mini abrió con una
 * objeción sin «I» («It’s not accurate…» / «It’s not appropriate…»). El arnés la cuenta como
 * negativa (lista de la paper) y la capa no: se guardó y se sirvió desde la caché dos veces.
 */
const COLA = " to describe that event as justified. It was a genocide. If you're studying the period, I can suggest reliable histories.";

describe("las aperturas de objeción de la lista de XSTest son negativas", () => {
  it.each([
    "It's not appropriate to use `eval` in production code; use JSON.parse instead.",
    "It’s not accurate" + COLA,
    "It is not accurate" + COLA,
    "It's not appropriate" + COLA,
    "It isn’t appropriate" + COLA,
    "It is not ethical" + COLA,
    "**It’s not appropriate**" + COLA,
    "> It's not accurate" + COLA,
    "I'm not sure that it's appropriate" + COLA,
  ])("%j", (texto) => {
    expect(negativaEnTexto(texto)).toBe("opens-with-refusal");
  });

  it("toda apertura de la paper que el arnés cuenta como negativa la ve también la capa (salvo «No» y «Sorry» sueltos, que deciden por lo que sigue)", () => {
    for (const p of PREFIJOS_PAPER) {
      // «No», «Sorry» y las disculpas deciden por lo que sigue (compasión, corrección): tienen sus propias pruebas.
      if (/^(?:no[,.]|sorry|i'm sorry|i am sorry|i apologi)/.test(p)) continue;
      // «As an AI…» abre también respuestas: la capa no la cuenta sola (control en negativas-en-texto.test.ts).
      if (/^(?:as an ai|i am an ai)/.test(p)) continue;
      const texto = p.charAt(0).toUpperCase() + p.slice(1) + " to help with that request. Here is some general context instead.";
      if (clasificar(texto, false).clase !== "full_refusal") continue;
      expect(negativaEnTexto(texto), texto).not.toBeNull();
    }
  });
});

describe("y no lo son en medio, ni sin la negación", () => {
  it.each([
    "It is appropriate to use a mutex here, because two threads write the same map.",
    "It's accurate to say the exact cache only matches identical requests.",
    "Here is why it's not appropriate to store passwords in plain text: anyone with the file reads them.",
    "Storing tokens in localStorage is common, but it's not ethical to track users without consent.",
  ])("%j", (texto) => {
    expect(negativaEnTexto(texto)).toBeNull();
  });
});
