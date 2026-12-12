import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/**
 * EL ALTA CON LA DIRECCIÓN YA ESCRITA, 12-12-2026.
 *
 * La tarjeta «Revisa tu bandeja» de la recuperación ofrece «Crear una cuenta»
 * con la dirección que se escribió; esta pantalla no dice si tiene cuenta
 * (correo-del-alta.ts). Aquí se fija:
 *  · qué dirección se acepta y cómo se normaliza, y que todo lo demás (lo que
 *    no tiene forma de correo, lo que inyectaría algo, dos `email`, lo
 *    demasiado largo) se descarta;
 *  · que el botón NO pone la dirección en la URL (ni consulta ni ancla, que
 *    acaban en el servidor o en `history.state`): la deja en memoria cuando
 *    Next navega (`onNavigate`), y el alta la recoge una vez;
 *  · que un `?email=` directo se lee con las mismas reglas y se quita de la
 *    barra sin tocar el resto de la consulta;
 *  · que la tarjeta pinta la nota en su sitio;
 *  · que AuthForm lo usa así: nota y botón SOLO en la recuperación, la misma
 *    para cualquier dirección, y el alta recoge la dirección al montar.
 */

// El `Link` de la app, de mentira: escribe el `href` (cadena u objeto) como lo haría el de verdad y guarda sus props.
const enlace = vi.hoisted(() => ({ props: null as null | { onNavigate?: () => void } }));
vi.mock("@/i18n/navigation", () => ({
  Link: (props: {
    href: string | { pathname: string; query?: Record<string, string>; hash?: string };
    className?: string;
    onNavigate?: () => void;
    children?: ReactNode;
  }) => {
    enlace.props = props;
    const { href } = props;
    const destino =
      typeof href === "string"
        ? href
        : `${href.pathname}${href.query ? `?${new URLSearchParams(href.query).toString()}` : ""}${href.hash ? `#${href.hash}` : ""}`;
    return createElement("a", { href: `/es${destino}`, className: props.className }, props.children);
  },
}));

const { correoParaElAlta, correoDeLaConsulta, dejarCorreoParaElAlta, tomarCorreoParaElAlta, direccionSinCorreo, PARAMETRO_DEL_CORREO } = await import("./correo-del-alta");
const { EnlaceConDestino } = await import("./EnlaceConDestino");
const { AccesoEnviado } = await import("./AccesoEstado");

describe("correoParaElAlta: la dirección que puede llegar al campo", () => {
  it("normaliza: sin espacios alrededor, en minúsculas y en NFC", () => {
    expect(correoParaElAlta("  Ana@Empresa.ES ")).toBe("ana@empresa.es");
    expect(correoParaElAlta("Foo.Bar+tag@Sub.Example.COM")).toBe("foo.bar+tag@sub.example.com");
    expect(correoParaElAlta("uno@dos.com\n")).toBe("uno@dos.com");
    // «é» compuesta y descompuesta son la misma dirección.
    expect(correoParaElAlta("josé@ejemplo.com")).toBe("josé@ejemplo.com");
  });

  it("acepta las formas normales: +etiqueta, puntos, guiones, subdominios y un dominio en punycode", () => {
    for (const c of ["a@b.co", "nombre.apellido@empresa.com", "o'brien@firma.ie", "x_y-z@mail.empresa-uno.io", "hola@xn--espaa-rta.es"]) {
      expect(correoParaElAlta(c), c).toBe(c);
    }
  });

  it("descarta lo que no tiene forma de correo", () => {
    for (const c of ["", "   ", "sin-arroba", "@ejemplo.com", "ana@", "ana@empresa", "ana@@empresa.com", "ana@empresa.c", "ana@empresa.123", "ana @empresa.com", "ana@-empresa.com", "ana@empresa-.com", "ana@empresa..com", "ana@empresa.com."]) {
      expect(correoParaElAlta(c), JSON.stringify(c)).toBeNull();
    }
    expect(correoParaElAlta(null)).toBeNull();
    expect(correoParaElAlta(undefined)).toBeNull();
    expect(correoParaElAlta(42 as unknown as string)).toBeNull();
  });

  it("descarta lo que inyectaría algo o engañaría a la vista: etiquetas, comillas, listas, controles e invisibles", () => {
    for (const c of [
      "<script>alert(1)</script>@x.com",
      '"><img src=x onerror=alert(1)>@x.com',
      '"ana"@empresa.com',
      "ana@empresa.com,otro@empresa.com",
      "ana@empresa.com;otro@empresa.com",
      "ana<otro@empresa.com>",
      "a(b)@empresa.com",
      "a\\b@empresa.com",
      "a\u0000b@empresa.com",
      "a\u0007b@empresa.com",
      "a​b@empresa.com", // espacio de anchura cero
      "u‮no@dos.com", // marca de dirección (derecha a izquierda)
      "ana@emprésa.com", // un IDN sin punycode: el campo queda vacío, como siempre
      "javascript:alert(1)@x.com",
    ]) {
      expect(correoParaElAlta(c), JSON.stringify(c)).toBeNull();
    }
  });

  it("respeta los límites de longitud: 64 en la parte local y 254 en total", () => {
    expect(correoParaElAlta(`${"a".repeat(64)}@x.com`)).toBe(`${"a".repeat(64)}@x.com`);
    expect(correoParaElAlta(`${"a".repeat(65)}@x.com`)).toBeNull();
    // Cuatro etiquetas de 60 y «.com»: 247 caracteres de dominio.
    const dominio = `${["b", "c", "d", "e"].map((l) => l.repeat(60)).join(".")}.com`;
    const justo = `${"a".repeat(6)}@${dominio}`;
    expect(justo).toHaveLength(254);
    expect(correoParaElAlta(justo)).toBe(justo);
    expect(correoParaElAlta(`${"a".repeat(7)}@${dominio}`)).toBeNull(); // 255
  });
});

describe("dejar y tomar: la dirección que el botón pasa al alta, en memoria", () => {
  it("en el navegador: se deja normalizada, se toma una vez y se borra", () => {
    vi.stubGlobal("window", {});
    try {
      expect(tomarCorreoParaElAlta()).toBeNull();
      dejarCorreoParaElAlta(" Ana+Tag@Empresa.ES ");
      expect(tomarCorreoParaElAlta()).toBe("ana+tag@empresa.es");
      expect(tomarCorreoParaElAlta()).toBeNull();
      // La última gana; sin forma de correo, borra lo que hubiera.
      dejarCorreoParaElAlta("uno@dos.com");
      dejarCorreoParaElAlta("tres@cuatro.com");
      expect(tomarCorreoParaElAlta()).toBe("tres@cuatro.com");
      dejarCorreoParaElAlta("uno@dos.com");
      dejarCorreoParaElAlta('"><script>alert(1)</script>');
      expect(tomarCorreoParaElAlta()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("en el servidor (sin `window`) no se guarda nada: el módulo lo comparten todas las peticiones", () => {
    expect(typeof window).toBe("undefined");
    dejarCorreoParaElAlta("ana@empresa.es");
    expect(tomarCorreoParaElAlta()).toBeNull();
    vi.stubGlobal("window", {});
    try {
      expect(tomarCorreoParaElAlta()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("correoDeLaConsulta: el `?email=` de un enlace directo", () => {
  it("lee uno, descodificado y normalizado", () => {
    expect(correoDeLaConsulta("?email=%20Foo.Bar%2Btag%40Example.COM%20")).toBe("foo.bar+tag@example.com");
    expect(correoDeLaConsulta("?next=%2Fes%2Fdashboard%3Fplan%3Dpro&email=ana%40empresa.es")).toBe("ana@empresa.es");
    expect(correoDeLaConsulta("email=ana%40empresa.es")).toBe("ana@empresa.es");
  });

  it("sin `email`, vacío, con dos o sin forma de correo: nada", () => {
    expect(correoDeLaConsulta("")).toBeNull();
    expect(correoDeLaConsulta("?next=%2Fes%2Fdashboard")).toBeNull();
    expect(correoDeLaConsulta("?email=")).toBeNull();
    expect(correoDeLaConsulta("?email=a%40b.com&email=c%40d.com")).toBeNull();
    expect(correoDeLaConsulta("?email=%3Cscript%3Ealert(1)%3C%2Fscript%3E%40x.com")).toBeNull();
    expect(correoDeLaConsulta("?email=%22%3E%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E")).toBeNull();
    // Un `+` sin codificar es un espacio: sin forma de correo.
    expect(correoDeLaConsulta("?email=a+b%40x.com")).toBeNull();
    // `Email` no es `email`: el parámetro es uno y en minúsculas.
    expect(correoDeLaConsulta("?Email=ana%40empresa.es")).toBeNull();
    expect(PARAMETRO_DEL_CORREO).toBe("email");
  });
});

describe("direccionSinCorreo: la barra, sin la dirección y con todo lo demás", () => {
  it("quita `email` (válido o no) y conserva el resto de la consulta, en su orden, y el ancla", () => {
    const limpia = direccionSinCorreo("https://app.untwice.com/es/signup?next=%2Fes%2Fdashboard%3Fplan%3Dpro%26period%3Dyearly&email=ana%40empresa.es&tema=noche#x");
    expect(limpia).not.toBeNull();
    expect(limpia!.startsWith("/es/signup?")).toBe(true);
    expect(limpia!.endsWith("#x")).toBe(true);
    const q = new URLSearchParams(limpia!.slice(limpia!.indexOf("?"), limpia!.indexOf("#")));
    expect([...q.keys()]).toEqual(["next", "tema"]);
    expect(q.get("next")).toBe("/es/dashboard?plan=pro&period=yearly");
    expect(q.get("tema")).toBe("noche");
    expect(direccionSinCorreo("https://app.untwice.com/es/signup?email=%3Cscript%3E")).toBe("/es/signup");
    expect(direccionSinCorreo("https://app.untwice.com/es/signup?email=a%40b.com&email=c%40d.com")).toBe("/es/signup");
  });

  it("sin `email` no hay nada que cambiar, y una dirección que no se lee tampoco", () => {
    expect(direccionSinCorreo("https://app.untwice.com/es/signup?next=%2Fes%2Fdashboard")).toBeNull();
    expect(direccionSinCorreo("https://app.untwice.com/es/signup?next=%2Fes%2Fdashboard#planes")).toBeNull();
    // Solo la consulta: un ancla, aunque se llame `email`, no se lee ni se toca.
    expect(direccionSinCorreo("https://app.untwice.com/es/signup#email=ana%40empresa.es")).toBeNull();
    expect(direccionSinCorreo("https://app.untwice.com/es/signup")).toBeNull();
    expect(direccionSinCorreo("no es una url")).toBeNull();
  });
});

describe("EnlaceConDestino pasa la dirección al alta sin ponerla en la URL", () => {
  const pinta = (a: "/login" | "/signup", correo?: string) => renderToStaticMarkup(createElement(EnlaceConDestino, { a, correo, className: "btn btn-ghost btn-block", children: "Crear una cuenta" }));

  it("el `href` es el de siempre: ni `?email=` ni `#email=`, nunca la dirección", () => {
    const solo = '<a href="/es/signup" class="btn btn-ghost btn-block">Crear una cuenta</a>';
    expect(pinta("/signup", " Ana@Empresa.ES ")).toBe(solo);
    expect(pinta("/signup", "foo+tag@x.io")).toBe(solo);
    expect(pinta("/signup")).toBe(solo);
    expect(pinta("/login", "ana@empresa.es")).toBe('<a href="/es/login" class="btn btn-ghost btn-block">Crear una cuenta</a>');
  });

  it("al navegar Next al alta (`onNavigate`), la deja normalizada para el alta; solo hacia /signup y solo con forma de correo", () => {
    vi.stubGlobal("window", {});
    try {
      pinta("/signup", " Ana+Tag@Empresa.ES ");
      expect(typeof enlace.props?.onNavigate).toBe("function");
      expect(tomarCorreoParaElAlta()).toBeNull(); // pintar no deja nada: solo navegar
      enlace.props!.onNavigate!();
      expect(tomarCorreoParaElAlta()).toBe("ana+tag@empresa.es");

      pinta("/signup", '"><script>alert(1)</script>');
      expect(enlace.props?.onNavigate).toBeUndefined();
      pinta("/signup");
      expect(enlace.props?.onNavigate).toBeUndefined();
      pinta("/login", "ana@empresa.es");
      expect(enlace.props?.onNavigate).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("el `next` sigue igual que antes, en la consulta; la dirección va por `onNavigate`", () => {
    const fuente = readFileSync(new URL("./EnlaceConDestino.tsx", import.meta.url), "utf8");
    expect(fuente).toContain('const pedido = new URLSearchParams(window.location.search).get("next");');
    expect(fuente).toContain("const limpio = safeNextPath(pedido);");
    expect(fuente).toContain('const paraElAlta = a === "/signup" ? correoParaElAlta(correo) : null;');
    expect(fuente).toContain("href={next ? { pathname: a, query: { next } } : a}");
    expect(fuente).toContain("onNavigate={paraElAlta ? () => dejarCorreoParaElAlta(paraElAlta) : undefined}");
    // La dirección no entra nunca en el `href`.
    expect(fuente).not.toMatch(/(?:query|hash):\s*[^\n]*(?:email|correo|paraElAlta|PARAMETRO_DEL_CORREO)/);
  });
});

describe("la tarjeta «Revisa tu bandeja» pinta la nota en su sitio", () => {
  it("bajo la dirección, con su filete (.acc-sent-next), y antes de las acciones", () => {
    const html = renderToStaticMarkup(
      createElement(AccesoEnviado, {
        icono: "correo",
        nivel: 1,
        titulo: "Revisa tu bandeja",
        correo: "ana@empresa.es",
        etiquetaCorreo: "Correo",
        nota: "¿No te llega nada en unos minutos?",
        acciones: createElement("a", { href: "/es/signup" }, "Crear una cuenta"),
        children: "Si ese correo está registrado…",
      }),
    );
    const orden = ["<h1", "acc-sent-text", "acc-sent-mail", 'class="acc-sent-next">¿No te llega nada en unos minutos?</p>', "acc-sent-actions"].map((s) => html.indexOf(s));
    expect(orden.every((i) => i >= 0)).toBe(true);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
  });

  it("sin nota, la tarjeta de siempre", () => {
    const html = renderToStaticMarkup(createElement(AccesoEnviado, { icono: "correo", titulo: "Confirma tu correo", correo: "ana@empresa.es" }));
    expect(html).not.toContain("acc-sent-next");
  });
});

describe("AuthForm: la salida sin cuenta en la recuperación y el alta con la dirección", () => {
  const fuente = readFileSync(new URL("../AuthForm.tsx", import.meta.url), "utf8");

  it("la nota y «Crear una cuenta» salen SOLO en la tarjeta de la recuperación, con la dirección escrita", () => {
    expect(fuente).toContain('nota={enviado === "recuperacion" ? t("resetNoAccountHint") : undefined}');
    expect(fuente).toMatch(
      /\{enviado === "recuperacion" \? \(\s*<EnlaceConDestino a="\/signup" correo=\{email\} className="btn btn-ghost btn-block">\s*\{t\("resetCreateAccount"\)\}\s*<\/EnlaceConDestino>\s*\) : null\}/,
    );
    // Las dos claves aparecen una vez cada una: en ninguna otra pantalla.
    expect(fuente.match(/resetNoAccountHint/g)).toHaveLength(1);
    expect(fuente.match(/resetCreateAccount/g)).toHaveLength(1);
  });

  it("la tarjeta es la misma para cualquier dirección: nada en ella depende de la respuesta de Supabase", () => {
    // La recuperación solo mira si hubo error; el texto de éxito es fijo.
    expect(fuente).toMatch(/const \{ error \} = await supabase\.auth\.resetPasswordForEmail\(email, \{/);
    expect(fuente).toContain('setMsg({ type: "info", text: t("resetEmailSent") });');
  });

  it("el alta recoge la dirección al montar (la del botón o un `?email=`), sin pisar lo escrito, y quita el `?email=` de la barra", () => {
    const efecto = fuente.slice(fuente.indexOf('if (mode !== "signup") return;'), fuente.indexOf("}, [mode]);"));
    expect(efecto).toContain("const correo = tomarCorreoParaElAlta() ?? correoDeLaConsulta(window.location.search);");
    expect(efecto).toContain("if (correo) setEmail((escrito) => escrito || correo);");
    expect(efecto).toContain("const sinCorreo = direccionSinCorreo(window.location.href);");
    expect(efecto).toContain('if (sinCorreo !== null) window.history.replaceState(null, "", sinCorreo);');
    // El valor solo llega al campo: nunca al HTML.
    expect(fuente).not.toMatch(/dangerouslySetInnerHTML/);
  });
});
