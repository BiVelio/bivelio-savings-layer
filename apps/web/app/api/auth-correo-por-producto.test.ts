import { createHash, createHmac } from "node:crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * CADA PRODUCTO, SU CORREO — y los de siempre, CONGELADOS.
 *
 * Esta ruta manda los correos de auth de tres productos (Savings, Privacy/Shield
 * y GPOS). La mudanza de las cuentas de Savings a app.untwice.com toca dos cosas
 * de aquí: qué redirect se reconoce como Savings y de quién sale el correo de
 * Savings. Lo que este fichero fija es lo que NO puede moverse al hacerlo:
 *
 *  1. Para las mismas entradas, lo que se entrega a Resend (remitente, reply_to,
 *     destinatario, asunto, HTML y texto) es idéntico BYTE A BYTE a lo que salía
 *     antes. Las huellas de abajo se generaron con el código de `main` ANTES de
 *     tocar nada (81434f5e) y no se han regenerado después — salvo las de
 *     Savings, que cambiaron A PROPÓSITO el 10-12-2026 cuando sus correos pasaron
 *     a ser de UnTwice (carcasa, copy y remitente; pedido del dueño). Las de
 *     Privacy/Shield y GPOS siguen siendo las de 81434f5e — salvo la de
 *     «shield · email_change · es», que cambió A PROPÓSITO el 10-12-2026 al
 *     arreglar el cambio de correo (enviosDe en lib/correo/auth-hook.ts): su
 *     carga lleva ahora `user.new_email` y el correo va a ESA dirección, no a
 *     `user.email`. Lo único que cambia en lo entregado a Resend es `to`; el
 *     asunto, el HTML y el texto son los de antes (se fija abajo). Si se mueve
 *     la huella de cualquier OTRA acción, es un error.
 *  2. Un redirect a app.untwice.com recibe la plantilla de Savings, no la de GPOS.
 *  3. El remitente propio de Savings no cambia nada mientras su variable esté
 *     vacía, y con ella puesta no toca ni a Shield ni a GPOS.
 *
 * Si una huella cambia, alguien ha cambiado un correo que ve un cliente. Para un
 * cambio querido: `pnpm exec vitest run apps/web/app/api/auth-correo-por-producto.test.ts -u`
 * y mirar en el diff QUÉ productos han cambiado.
 */

const SECRETO_CRUDO = Buffer.from("secreto-de-la-ruta-por-producto").toString("base64");

type Envio = { from: string; reply_to: string; to: string[]; subject: string; html: string; text: string };
let envios: { crudo: string; cuerpo: Envio }[] = [];

function peticion(cuerpo: string): Request {
  const id = "msg_producto_1";
  const ts = String(Math.floor(Date.now() / 1000));
  const firma = createHmac("sha256", Buffer.from(SECRETO_CRUDO, "base64"))
    .update(`${id}.${ts}.${cuerpo}`)
    .digest("base64");
  return new Request("https://savings.bivelio.com/api/auth/correo", {
    method: "POST",
    headers: {
      "webhook-id": id,
      "webhook-timestamp": ts,
      "webhook-signature": `v1,${firma}`,
      "content-type": "application/json",
    },
    body: cuerpo,
  });
}

const VARIABLES = [
  "SUPABASE_SEND_EMAIL_HOOK_SECRET",
  "RESEND_API_KEY",
  "BVSALA_CORREO_REMITENTE",
  "BVSALA_CORREO_REMITENTE_SAVINGS",
  "BVSALA_CORREO_RESPONDER_A",
  "BVSALA_CORREO_REMITENTE_ALERTAS",
  "BVSALA_CORREO_CALLBACK_PRIVACY",
  "BVSALA_CORREO_SIN_PRIVACY",
] as const;

beforeEach(() => {
  envios = [];
  for (const v of VARIABLES) delete process.env[v];
  process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET = `v1,whsec_${SECRETO_CRUDO}`;
  process.env.RESEND_API_KEY = "re_prueba";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const crudo = String(init?.body);
      envios.push({ crudo, cuerpo: JSON.parse(crudo) as Envio });
      return new Response("{}", { status: 200 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const v of VARIABLES) delete process.env[v];
});

interface Caso {
  redirect: string;
  accion?: string;
  /** Sin token_hash el correo enseña el código (reauthentication). */
  sinEnlace?: boolean;
  siteUrl?: string;
  /** Un cambio de correo a medias: GoTrue manda `user.new_email` en CUALQUIER acción. */
  nuevaPendiente?: boolean;
}

/** La dirección nueva de un cambio de correo (email_change siempre la lleva). */
const NUEVA = "nueva@ejemplo.com";

function carga(c: Caso): string {
  const conNueva = c.accion === "email_change" || c.nuevaPendiente;
  return JSON.stringify({
    user: { email: "persona@ejemplo.com", ...(conNueva ? { new_email: NUEVA } : {}) },
    email_data: {
      token: "123456",
      ...(c.sinEnlace ? {} : { token_hash: "th_congelado" }),
      redirect_to: c.redirect,
      email_action_type: c.accion ?? "signup",
      site_url: c.siteUrl ?? "https://app.bivelio.com",
    },
  });
}

/** Manda el caso por la ruta y devuelve lo que se entregó a Resend, tal cual. */
async function enviar(c: Caso): Promise<{ crudo: string; cuerpo: Envio }> {
  const { POST } = await import("./auth/correo/route");
  const antes = envios.length;
  const res = await POST(peticion(carga(c)));
  expect(res.status, c.redirect).toBe(200);
  expect(envios.length, c.redirect).toBe(antes + 1);
  return envios[antes]!;
}

const huella = (s: string) => createHash("sha256").update(s).digest("hex");

/** Los correos de HOY: los tres productos, sus previews, sus acciones y varios idiomas. */
const DE_SIEMPRE: Record<string, Caso> = {
  // Privacy y BiVelio Shield (el mismo producto, dos nombres).
  "privacy · signup · es": { redirect: "https://privacy.bivelio.com/auth/callback?next=/es/dashboard" },
  "privacy · signup · en": { redirect: "https://privacy.bivelio.com/auth/callback?next=/en/dashboard" },
  "privacy · recovery · es": { redirect: "https://privacy.bivelio.com/auth/callback?next=/es/reset-password", accion: "recovery" },
  "privacy · magiclink · fr": { redirect: "https://privacy.bivelio.com/auth/callback?next=/fr/dashboard", accion: "magiclink" },
  "privacy · sin ruta": { redirect: "https://privacy.bivelio.com" },
  "privacy · preview": { redirect: "https://bivelio-privacy-gateway-git-rama-x.vercel.app/auth/callback?next=/en/dashboard" },
  "shield · signup · es": { redirect: "https://shield.bivelio.com/auth/callback?next=/es/dashboard" },
  "shield · signup · en": { redirect: "https://shield.bivelio.com/auth/callback?next=/en/dashboard" },
  "shield · recovery · de": { redirect: "https://shield.bivelio.com/auth/callback?next=/de/reset-password", accion: "recovery" },
  "shield · magiclink · ca": { redirect: "https://shield.bivelio.com/auth/callback?next=/ca/dashboard", accion: "magiclink" },
  "shield · invite · en": { redirect: "https://shield.bivelio.com/auth/callback?next=/en/dashboard", accion: "invite" },
  "shield · email_change · es": { redirect: "https://shield.bivelio.com/auth/callback?next=/es/dashboard", accion: "email_change" },
  "shield · reauthentication (código)": { redirect: "https://shield.bivelio.com/auth/callback?next=/en/dashboard", accion: "reauthentication", sinEnlace: true },
  "shield · sin ruta": { redirect: "https://shield.bivelio.com" },
  "shield · preview": { redirect: "https://bivelio-shield-git-rama-x.vercel.app/auth/callback?next=/es/dashboard" },
  // GPOS: app.bivelio.com, el site_url de respaldo y cualquier cosa desconocida.
  "gpos · signup": { redirect: "https://app.bivelio.com/auth/callback?next=/onboarding" },
  "gpos · recovery": { redirect: "https://app.bivelio.com/auth/callback?next=/reset", accion: "recovery" },
  "gpos · magiclink · en": { redirect: "https://app.bivelio.com/auth/callback?next=/en/x", accion: "magiclink" },
  "gpos · invite": { redirect: "https://app.bivelio.com/auth/callback", accion: "invite" },
  "gpos · reauthentication (código)": { redirect: "https://app.bivelio.com/auth/callback", accion: "reauthentication", sinEnlace: true },
  "gpos · site_url pelado": { redirect: "https://app.bivelio.com" },
  "gpos · redirect vacío": { redirect: "" },
  "gpos · dominio desconocido": { redirect: "https://desconocido.example/auth/callback?next=/en/x" },
  "gpos · otro subdominio": { redirect: "https://otra.bivelio.com/auth/callback" },
  // Savings en su dominio de hoy. Desde el 10-12-2026 sale como UnTwice: sus
  // huellas son las NUEVAS (ver la cabecera), y se fijan igual que las otras.
  "savings · signup · es": { redirect: "https://savings.bivelio.com/auth/callback?next=/es/dashboard" },
  "savings · signup · en": { redirect: "https://savings.bivelio.com/auth/callback?next=/en/dashboard" },
  "savings · recovery · de": { redirect: "https://savings.bivelio.com/auth/callback?next=/de/reset-password", accion: "recovery" },
  "savings · magiclink · ca": { redirect: "https://savings.bivelio.com/auth/callback?next=/ca/dashboard", accion: "magiclink" },
  "savings · reauthentication (código)": { redirect: "https://savings.bivelio.com/auth/callback?next=/en/dashboard", accion: "reauthentication", sinEnlace: true },
  "savings · preview": { redirect: "https://bivelio-savings-web-git-rama-x.vercel.app/auth/callback?next=/fr/dashboard" },
};

async function huellasDeSiempre(): Promise<Record<string, string>> {
  const salida: Record<string, string> = {};
  for (const [nombre, caso] of Object.entries(DE_SIEMPRE)) {
    salida[nombre] = huella((await enviar(caso)).crudo);
  }
  return salida;
}

describe("los correos de siempre, byte a byte", () => {
  it("lo entregado a Resend no cambia para Privacy/Shield ni GPOS; Savings, el de UnTwice", async () => {
    // 11-12-2026: cambian SOLO «savings · magiclink · ca» y «savings · preview» (en
    // francés): su portada pasa de untwice.com/en/ a /ca/ y /fr/ (IDIOMAS_DEL_SITIO_PUBLICO,
    // OK del CEO para el pulido final). Privacy, Shield y GPOS, byte a byte igual.
    expect(await huellasDeSiempre()).toMatchInlineSnapshot(`
      {
        "gpos · dominio desconocido": "941f832fa08927197217d2602e3c0b1acf2737a82a28e90d88d45e6549e4d554",
        "gpos · invite": "73dea462e2264e206f42aae751193b60b99a982e2b656a0d8456c06ba4e9c304",
        "gpos · magiclink · en": "a205a434c969bd5b9630234ee9ee13dd161ddcad1bedc8a7e43e0000f6b9e63b",
        "gpos · otro subdominio": "24279b5247721bfcf30a8f0b7beba6c72bd8ef4669b112bf0c4db818d9f2e27c",
        "gpos · reauthentication (código)": "5b29d94b182db8c36bd6be8eb63d748e92513765c56f864cd30fec09a08024e1",
        "gpos · recovery": "b1e75f8ab1cf3da4b0baac8ac688b40e13f2169c3b71a443189984f4804366e4",
        "gpos · redirect vacío": "9d52cc7ca62dbc5a7a7b40c4b328f4d41a30750191aa74ab9ca8ebcc1b948c6e",
        "gpos · signup": "66d19ab4acb15b05b148c0432d026a6f86b5aa1be6ced6244de325fc524d19ca",
        "gpos · site_url pelado": "9d52cc7ca62dbc5a7a7b40c4b328f4d41a30750191aa74ab9ca8ebcc1b948c6e",
        "privacy · magiclink · fr": "ec78091f84f15dff5b631239b6afd86aebdbcc11459c5906f88add1b4ea39c97",
        "privacy · preview": "63d2ce6828749d26212b78e3ca4344e692c8671035c0b15fb973204c81e284fd",
        "privacy · recovery · es": "9f6a6069a9f76db9f48172cf6c005331483705bf65877ec5806bc0d21c761259",
        "privacy · signup · en": "9409b283eedf33a4b16ad054d851e2023aaf464694e17cb1863e1604cd466e4f",
        "privacy · signup · es": "e11c5c4c3a09852281b0aac87140378d69212fcb2044f4824da9094249272ab9",
        "privacy · sin ruta": "668b21373c197a0186c5efafc64105317903ace54412560f2011cd82fdb337ad",
        "savings · magiclink · ca": "3549132a8d1651a6f992b075c7725c64abc8b8258db2686a20d2965a659f8df2",
        "savings · preview": "6e3eb76a8bb0dab14e737d8c8a4f29b43a1e3429f603a46cca52bb7cc14c038d",
        "savings · reauthentication (código)": "2d8508669c3a07f37ec677c09ad5fcc941709162345a970993d911949381607d",
        "savings · recovery · de": "d2a881d2c6c11aac14a2e7b27b72d6c5c83a6cc4f32b51d4fdc2b779d6b10e2a",
        "savings · signup · en": "6fa43996807c04319d61df910205f4d26de6d799120b8cf2bc976f97e08b8273",
        "savings · signup · es": "bd166ea984dc1439931cb5b688602b9d9c4ed981848abc89271e17a7166e7c4b",
        "shield · email_change · es": "f50d21077df16f9c0fe9480ae07b31c83388f284e817bf13aeea1913134f6c51",
        "shield · invite · en": "dd3b482e3658b442b87bee165a03d5ccb284b96eb3415658ed745edac6cc7b13",
        "shield · magiclink · ca": "d49825c4f5be3778e9e792253211d50e62311d85635956f8b6e2eb05182a5327",
        "shield · preview": "633f529b4ad8344786d7bd8e225261d550e2920921a2e051212ea7acb46dac21",
        "shield · reauthentication (código)": "a5e5e78b58d31bb35f6ba5fe7fe1b8072850708df905ea9263de1e4dd3713c47",
        "shield · recovery · de": "eb0e53654cd012804c71ce0dc2bc09382b1c66a149bab0bd5a3089de8f85ace3",
        "shield · signup · en": "0051c3a88a6611c39b820dca74c1ada9b26abe7cdaf00cef8901ec7c31d257ac",
        "shield · signup · es": "8d9eb8abb0b0afd40e16365a1de40ae849a141a0708f14aa45c5a8b029b1e940",
        "shield · sin ruta": "d1029a43d46cfe0334969337c938a717bb7da8e8588dafb80019086efdf01ff2",
      }
    `);
  });

  it("y sale de quien salía: el remitente y el reply_to de siempre; Savings, con el nombre de UnTwice", async () => {
    for (const [nombre, caso] of Object.entries(DE_SIEMPRE)) {
      const { cuerpo } = await enviar(caso);
      expect(cuerpo.from, nombre).toBe(
        nombre.startsWith("savings") ? "UnTwice <no-reply@bivelio.com>" : "BiVelio <no-reply@bivelio.com>",
      );
      expect(cuerpo.reply_to, nombre).toBe("support@bivelio.com");
    }
  });

  it("el cambio de correo de Shield (10-12-2026): solo cambia `to`; con el destinatario de antes, la huella de 81434f5e", async () => {
    const { crudo, cuerpo } = await enviar(DE_SIEMPRE["shield · email_change · es"]!);
    expect(cuerpo.to).toEqual([NUEVA]);
    const conElDeAntes = crudo.replace(`"to":["${NUEVA}"]`, `"to":["persona@ejemplo.com"]`);
    expect(conElDeAntes).not.toBe(crudo);
    expect(huella(conElDeAntes)).toBe("85828f244760183096af4a418607a044364902fb23bf8bb201b292c7017fb41c");
  });

  it("⛔ con un cambio de correo a medias (`new_email` en la carga), las demás acciones salen byte a byte igual", async () => {
    const antes = await huellasDeSiempre();
    let comparados = 0;
    for (const [nombre, caso] of Object.entries(DE_SIEMPRE)) {
      if (caso.accion === "email_change") continue;
      const { crudo, cuerpo } = await enviar({ ...caso, nuevaPendiente: true });
      expect(huella(crudo), nombre).toBe(antes[nombre]);
      expect(cuerpo.to, nombre).toEqual(["persona@ejemplo.com"]);
      comparados += 1;
    }
    expect(comparados).toBe(Object.keys(DE_SIEMPRE).length - 1);
  });
});

describe("app.untwice.com es Savings", () => {
  const UNTWICE = "https://app.untwice.com/auth/callback?next=/en/dashboard";
  const SAVINGS = "https://savings.bivelio.com/auth/callback?next=/en/dashboard";

  it("un alta con redirect a app.untwice.com recibe el correo de Savings, con el enlace a ese host", async () => {
    const nuevo = (await enviar({ redirect: UNTWICE })).cuerpo;
    const deHoy = (await enviar({ redirect: SAVINGS })).cuerpo;
    const gpos = (await enviar({ redirect: "https://app.bivelio.com/auth/callback?next=/en/dashboard" })).cuerpo;

    expect(nuevo.html).toContain("https://app.untwice.com/auth/callback?next=%2Fen%2Fdashboard&amp;token_hash=th_congelado&amp;type=signup");
    expect(nuevo.text).toContain("https://app.untwice.com/auth/callback?next=%2Fen%2Fdashboard&token_hash=th_congelado&type=signup");

    // Idéntico al de savings.bivelio.com salvo el host del enlace: misma plantilla,
    // mismo logo, mismo pie, mismo remitente. (El logo vive en app.untwice.com en
    // los dos: por eso se cambia solo el host del ENLACE.)
    const aSavings = (s: string) => s.split("https://app.untwice.com/auth/").join("https://savings.bivelio.com/auth/");
    expect({ ...nuevo, html: aSavings(nuevo.html), text: aSavings(nuevo.text) }).toEqual(deHoy);
    // Y no es el de GPOS (su logo y su pie son los de app.bivelio.com).
    expect(nuevo.html).toContain("https://app.untwice.com/correo/untwice-logo.png");
    expect(gpos.html).toContain("https://app.bivelio.com/logo-bivelio.png");
    expect(nuevo.html).not.toContain("app.bivelio.com");
  });

  it("también recuperación, enlace mágico y código, en el idioma del redirect", async () => {
    for (const [accion, sinEnlace] of [["recovery", false], ["magiclink", false], ["reauthentication", true]] as const) {
      const redirect = "https://app.untwice.com/auth/callback?next=/es/dashboard";
      const nuevo = (await enviar({ redirect, accion, sinEnlace })).cuerpo;
      const deHoy = (await enviar({ redirect: redirect.replace("app.untwice.com", "savings.bivelio.com"), accion, sinEnlace })).cuerpo;
      const aSavings = (s: string) => s.split("https://app.untwice.com/auth/").join("https://savings.bivelio.com/auth/");
      expect({ ...nuevo, html: aSavings(nuevo.html), text: aSavings(nuevo.text) }, accion).toEqual(deHoy);
    }
  });

  it("⛔ si GoTrue degrada el redirect al site_url (host fuera de la allow list), sigue siendo GPOS como hoy", async () => {
    const degradado = (await enviar({ redirect: "https://app.bivelio.com" })).crudo;
    expect(huella(degradado)).toBe(huella((await enviar(DE_SIEMPRE["gpos · site_url pelado"]!)).crudo));
  });
});

describe("el remitente propio de Savings (BVSALA_CORREO_REMITENTE_SAVINGS)", () => {
  // Distinto del nombre por defecto de Savings («UnTwice <no-reply@bivelio.com>»),
  // para que se vea que la variable manda.
  const UNTWICE = "UnTwice <no-reply@correo.untwice.example>";

  it("con la variable puesta, Privacy/Shield y GPOS siguen byte a byte; de Savings solo cambia el remitente", async () => {
    const antes = await huellasDeSiempre();
    const savingsAntes = (await enviar(DE_SIEMPRE["savings · signup · es"]!)).cuerpo;

    process.env.BVSALA_CORREO_REMITENTE_SAVINGS = UNTWICE;
    const despues = await huellasDeSiempre();
    for (const nombre of Object.keys(DE_SIEMPRE)) {
      if (nombre.startsWith("savings")) expect(despues[nombre], nombre).not.toBe(antes[nombre]);
      else expect(despues[nombre], nombre).toBe(antes[nombre]);
    }
    const savingsDespues = (await enviar(DE_SIEMPRE["savings · signup · es"]!)).cuerpo;
    expect(savingsDespues).toEqual({ ...savingsAntes, from: UNTWICE });
    // Y el alta hecha en app.untwice.com sale con ese mismo remitente.
    expect((await enviar({ redirect: "https://app.untwice.com/auth/callback?next=/en/dashboard" })).cuerpo.from).toBe(UNTWICE);
  });

  it("el remitente general sigue mandando en los tres mientras la de Savings esté vacía", async () => {
    process.env.BVSALA_CORREO_REMITENTE = "BiVelio Savings <no-reply@correo.savings.bivelio.com>";
    for (const nombre of ["shield · signup · es", "gpos · signup", "savings · signup · es"]) {
      expect((await enviar(DE_SIEMPRE[nombre]!)).cuerpo.from, nombre).toBe("BiVelio Savings <no-reply@correo.savings.bivelio.com>");
    }
  });

  it("⛔ un valor inválido se ignora: Savings sale con el de por defecto (UnTwice, en bivelio.com)", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.BVSALA_CORREO_REMITENTE_SAVINGS = "UnTwice <no-reply@bivelio.com>\r\nBcc: x@y.z";
    expect((await enviar(DE_SIEMPRE["savings · signup · es"]!)).cuerpo.from).toBe("UnTwice <no-reply@bivelio.com>");
    expect(aviso).toHaveBeenCalled();
    aviso.mockRestore();
  });
});

describe("Savings ya es UnTwice (10-12-2026), de punta a punta por la ruta", () => {
  it("el alta desde app.untwice.com: remitente, asunto, logo, idioma y el enlace del hook, intacto", async () => {
    const { cuerpo } = await enviar({ redirect: "https://app.untwice.com/auth/callback?next=/es/dashboard" });
    const enlace = "https://app.untwice.com/auth/callback?next=%2Fes%2Fdashboard&token_hash=th_congelado&type=signup";
    expect(cuerpo.from).toBe("UnTwice <no-reply@bivelio.com>");
    expect(cuerpo.reply_to).toBe("support@bivelio.com");
    expect(cuerpo.subject).toBe("Confirma tu correo para entrar en UnTwice");
    expect(cuerpo.html).toContain('<html lang="es"');
    expect(cuerpo.html).toContain('src="https://app.untwice.com/correo/untwice-logo.png" width="190" height="50" alt="UnTwice"');
    // Solo en el botón (pedido del dueño, 2026-08-27); en el texto plano, tal cual.
    expect(cuerpo.html.split(`href="${enlace.replace(/&/g, "&amp;")}"`).length - 1).toBe(1);
    expect(cuerpo.text).toContain(enlace);
    expect(cuerpo.html).not.toMatch(/Savings|Confirme|usted/);
  });

  it("⛔ ni Privacy/Shield ni GPOS llevan nada de UnTwice", async () => {
    for (const [nombre, caso] of Object.entries(DE_SIEMPRE)) {
      if (nombre.startsWith("savings")) continue;
      const { cuerpo } = await enviar(caso);
      expect(`${cuerpo.from}${cuerpo.subject}${cuerpo.html}${cuerpo.text}`, nombre).not.toMatch(/UnTwice|untwice/);
    }
  });
});
