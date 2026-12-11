#!/usr/bin/env node
// tour-encaje.mjs: la prueba de encaje de la guía del panel. Cada paso de cada guía (Pro, Team, Measure y las de
// cada rol), en quince ventanas —bajas, apaisadas y con zoom incluidas— y en español e inglés (y en alemán y francés
// para Pro y Measure), medido en un Chrome sin cabeza de verdad. Se lanza con `pnpm --dir apps/web prueba:tour`.
//
//   node pruebas/tour-encaje.mjs                      # prepara una copia con escenas, la sirve, mide y la borra
//   node pruebas/tour-encaje.mjs --base URL           # mide un servidor ya preparado con escenas (ver --preparar)
//   node pruebas/tour-encaje.mjs --preparar DIR       # solo prepara la copia con escenas en DIR y sale
//
// POR QUÉ (10-12-2026). El CEO abrió la guía con un Pro de verdad en una ventana de 1288×641 y el marco del paso 3
// salía cortado bajo la barra superior, con el diálogo encima del titular. Ningún test lo vio porque ninguno abría la
// guía en un navegador. Esta prueba la abre en cada plan y cada tamaño y falla si se rompe LA REGLA DE LAS CAJAS
// (CEO, 09-12 y 10-12-2026):
//   (a) el marco cabe entero en la ventana, bajo lo pegajoso (la barra; a ≤860 px también la tira del raíl para un
//       destino del contenido), con margen;                                                    → «marco-fuera»
//   (b) el marco abraza su destino (con su relleno) y solo se recorta por la ventana o el raíl —nunca por el diálogo—;
//                                                                                              → «marco-suelto»
//   (c) el diálogo cabe entero en la ventana con margen y nunca tapa la barra superior;        → «dialogo-fuera»
//   (d) el diálogo nunca tapa lo que señala: ni un píxel del DESTINO a la vista (recortado a la ventana, al raíl y al
//       techo), no solo del marco;                                                             → «tapa-destino»
//   (d') se ve al menos 120 px del destino, o el destino entero si mide menos;                  → «poco-destino»
//   (e) la cuenta («Paso n de N») y los pasos son los de la guía de ese plan y ese rol;        → «pasos»
//   (f) ningún texto del diálogo por debajo de 14 px;                                          → «letra-pequena»
//   (g) cabecera, título y botones a la vista; el texto que no cabe se desliza DENTRO del diálogo, que entra en el
//       orden de Tab, y nunca la página; y si se desliza, se leen al menos 92 px de cuerpo;    → «cortado», «desliza»
//   (h) la página no se hace más ancha que la ventana;                                         → «desborde»
//   (i) la flecha apunta al destino;                                                           → «flecha»
//   (j) al terminar no queda nada `inert` y la guía se cierra;                                 → «cierre»
//   (k) la primera vez se abre sola en el Resumen; con el teclado: foco en «Siguiente», ← y →, → en el último paso no
//       cierra, Esc cierra y el foco vuelve a «Ver tour»; Ctrl + rueda (el pellizco del trackpad) no se bloquea.
//                                                                                              → «auto», «teclado», «zoom»
// Y en 1288×641 y 390×844 vuelve a medir cada paso con la página desplazada 60 px (lo que mueve la página por otro
// camino que la rueda, que la guía bloquea): el marco y el diálogo tienen que seguir al destino.
// Y CAMBIA LA VENTANA A MITAD DE CADA PASO (girar el móvil, encoger la ventana, el zoom) y la vuelve a dejar: la regla
// se cumple en las dos y el paso es el mismo.                                                  → «redimension»
// Y CON UN RESUMEN LENTO (1,5 s; cookie `bvsala-lento` de la copia): la primera vez se abre sola igual, y «Ver tour»
// pulsado en otra ruta abre la guía al llegar al Resumen.                                      → «lento»
//
// LAS ESCENAS. Sin Supabase el panel pinta una cuenta vacía, así que la prueba trabaja en una COPIA de apps/web (sin
// node_modules, .next ni ningún .env*) con una costura que no existe en el código de verdad: con la cookie
// `bvsala-escena`, el cargador del panel devuelve un contexto de mentira (plan, rol, licencia, asientos, uso, precio
// de la suscripción). Las anclas de la costura se comprueban: si el código cambia, la prueba lo dice y no mide nada.
// El servidor de la copia arranca con un entorno MÍNIMO (sin ninguna clave: nada de Supabase ni de Stripe salvo dos
// ids de precio inventados para distinguir Pro de Team), y se para al terminar, como Chrome.
//
// Sin Chrome la prueba SE SALTA con un aviso y sale con 0; --exigir-chrome la convierte en un fallo.
//
// Opciones (--opcion=valor o --opcion valor):
//   --escenas pro-owner,team-owner,measure-owner,pro-member,team-billing,sinplan-owner,base   (por defecto, todas)
//   --idiomas es,en           --tamanos 1288x641,1100x600,…      --puerto 3917
//   --idiomas-extra de,fr     en --escenas-extra pro-owner,measure-owner (por defecto; --idiomas-extra= para ninguno)
//   --sin-redimension         --sin-lento                         (para saltarse esas dos pasadas)
//   --fotos DIR               capturas PNG a escala 2 de cada paso, en las combinaciones de --fotos-de
//   --fotos-de pro-owner:es:1288x641,pro-owner:es:390x844        (las de por defecto)
//   --reducido                también una pasada con prefers-reduced-motion en 1288×641 y 390×844
//   --json FICHERO            todas las medidas, para mirarlas despacio
//   --chrome RUTA (o CHROME_PATH)          --exigir-chrome

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARG = {};
for (let i = 2; i < process.argv.length; i++) {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(process.argv[i]);
  if (!m) { console.error(`tour-encaje: argumento desconocido "${process.argv[i]}"`); process.exit(2); }
  const sig = process.argv[i + 1];
  if (m[2] !== undefined) ARG[m[1]] = m[2];
  else if (sig !== undefined && !sig.startsWith('--')) { ARG[m[1]] = sig; i++; }
  else ARG[m[1]] = 'si';
}
const lista = (s) => String(s).split(',').map((x) => x.trim()).filter(Boolean);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── Las escenas: plan, rol y lo que la cuenta tiene ─────────────────────────────────────────────────────────── */

const PRECIO_PRO = 'price_escena_pro';
const PRECIO_TEAM = 'price_escena_team';
const ESCENAS = {
  // El caso del CEO: Pro, owner, la puesta en marcha a medias, asientos en uso.
  'pro-owner': { cookie: { plan: 'pro', role: 'owner', lic: 1, sa: 1, seats: 5, usados: 3, precio: PRECIO_PRO }, pasos: ['welcome', 'plan', 'verdict', 'setup', 'proof', 'extracto', 'team', 'machines', 'billing', 'finish'] },
  'team-owner': { cookie: { plan: 'pro', role: 'owner', lic: 1, sa: 1, seats: 10, usados: 4, uso: 28, precio: PRECIO_TEAM }, pasos: ['welcome', 'plan', 'verdict', 'setup', 'proof', 'extracto', 'team', 'machines', 'billing', 'finish'] },
  'measure-owner': { cookie: { plan: 'free', role: 'owner', lic: 1, sa: 1, medir: 'solo-medir', uso: 28 }, pasos: ['welcome', 'verdict', 'medir', 'setup', 'proof', 'team', 'machines', 'upgrade', 'finish'] },
  'pro-member': { cookie: { plan: 'pro', role: 'member', lic: 1, precio: PRECIO_PRO }, pasos: ['welcome', 'plan', 'verdict', 'setup', 'proof', 'extracto', 'machines', 'finish'] },
  'team-billing': { cookie: { plan: 'pro', role: 'billing', lic: 1, seats: 10, usados: 4, precio: PRECIO_TEAM }, pasos: ['welcome', 'plan', 'verdict', 'setup', 'proof', 'extracto', 'machines', 'billing', 'finish'] },
  'sinplan-owner': { cookie: { plan: 'free', role: 'owner' }, pasos: ['welcome', 'verdict', 'setup', 'proof', 'team', 'upgrade', 'finish'] },
  // Sin sesión (un despliegue sin autenticación): la guía base, sin titular ni Equipo.
  base: { cookie: null, pasos: ['welcome', 'setup', 'proof', 'account', 'finish'] },
};
// La cuenta «Paso n de N», del catálogo de cada idioma (`app.tour.step`).
const CUENTA = Object.fromEntries(['es', 'en', 'ca', 'de', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'tr', 'vi'].map((loc) => {
  const plantilla = JSON.parse(fs.readFileSync(path.join(WEB, 'messages', `${loc}.json`), 'utf8')).app.tour.step;
  return [loc, (n, t) => plantilla.replace('{n}', String(n)).replace('{total}', String(t))];
}));
// Las de siempre y las que rompían la regla en la revisión del 10-12-2026: una ventana baja de Mac (1030×513), la del
// CEO al 150 % de zoom (859×427), móviles apaisados (844×390, 667×375), el borde de la hoja (641×600) y móviles altos
// y bajos (430×932, 320×480).
const TAMANOS_DE_SIEMPRE = '1288x641,1100x600,1030x513,859x427,1440x900,1920x1080,768x1024,844x390,667x375,641x600,430x932,390x844,360x640,320x568,320x480';
// Cambios de ventana a mitad de paso: [de, a].
const REDIMENSIONES = [['390x844', '844x390'], ['844x390', '390x844'], ['1288x641', '859x427'], ['1288x641', '390x844']];
const DESPLAZAR_EN = new Set(['1288x641', '390x844']);

const CONF = {
  base: ARG.base && ARG.base !== 'si' ? ARG.base.replace(/\/$/, '') : null,
  preparar: ARG.preparar && ARG.preparar !== 'si' ? path.resolve(ARG.preparar) : null,
  escenas: lista(ARG.escenas || Object.keys(ESCENAS).join(',')),
  idiomas: lista(ARG.idiomas || 'es,en'),
  idiomasExtra: lista(ARG['idiomas-extra'] === undefined ? 'de,fr' : ARG['idiomas-extra'] === 'si' ? '' : ARG['idiomas-extra']),
  escenasExtra: lista(ARG['escenas-extra'] || 'pro-owner,measure-owner'),
  redimension: !ARG['sin-redimension'],
  lento: !ARG['sin-lento'],
  tamanos: lista(ARG.tamanos || TAMANOS_DE_SIEMPRE).map((s) => { const [w, h] = s.split('x').map(Number); return { w, h, clave: s }; }),
  puerto: +(ARG.puerto || 3917),
  fotos: ARG.fotos && ARG.fotos !== 'si' ? path.resolve(ARG.fotos) : null,
  fotosDe: new Set(lista(ARG['fotos-de'] || 'pro-owner:es:1288x641,pro-owner:es:390x844')),
  reducido: !!ARG.reducido,
  json: ARG.json && ARG.json !== 'si' ? path.resolve(ARG.json) : null,
};
for (const e of CONF.escenas) if (!ESCENAS[e]) { console.error(`tour-encaje: escena desconocida "${e}" (hay: ${Object.keys(ESCENAS).join(', ')})`); process.exit(2); }

/* ── La copia con escenas ────────────────────────────────────────────────────────────────────────────────────── */

/** Una sustitución que DEBE casar una sola vez: si el código cambió, se dice y no se mide nada. */
function coser(fichero, ancla, nuevo) {
  const texto = fs.readFileSync(fichero, 'utf8');
  const veces = texto.split(ancla).length - 1;
  if (veces !== 1) throw new Error(`la costura no encaja en ${path.relative(WEB, fichero) || fichero}: "${ancla.slice(0, 70)}…" aparece ${veces} veces`);
  fs.writeFileSync(fichero, texto.replace(ancla, nuevo));
}

function prepararCopia(dir) {
  fs.mkdirSync(dir, { recursive: true });
  // Sin node_modules (se enlaza), sin .next y sin NINGÚN .env*: la copia no ve una sola clave.
  execFileSync('rsync', ['-a', '--delete', '--exclude', 'node_modules', '--exclude', '.next', '--exclude', '.env*', '--exclude', '.vercel', '--exclude', '.turbo', `${WEB}/`, `${dir}/`]);
  const nm = path.join(dir, 'node_modules');
  if (!fs.existsSync(nm)) fs.symlinkSync(path.join(WEB, 'node_modules'), nm, 'dir');

  const load = path.join(dir, 'app/[locale]/dashboard/load.ts');
  coser(load, 'import { cache } from "react";\n', 'import { cache } from "react";\nimport { cookies } from "next/headers";\n');
  coser(load, '  if (!authConfigured) return { user: null, ctx: EMPTY_CTX, ...VACIO };\n', `  if (!authConfigured) {
    // SOLO EN LA COPIA DE pruebas/tour-encaje.mjs: la escena llega en la cookie \`bvsala-escena\`.
    type Escena = { plan?: string; role?: string; medir?: string; uso?: number; lic?: number; sa?: number; seats?: number; usados?: number; precio?: string };
    let f: Escena | null = null;
    try { const c = (await cookies()).get("bvsala-escena")?.value; f = c ? (JSON.parse(decodeURIComponent(c)) as Escena) : null; } catch { f = null; }
    if (!f) return { user: null, ctx: EMPTY_CTX, ...VACIO };
    const usage: UsageRollup[] = [];
    for (let d = (f.uso ?? 0) - 1; d >= 0; d--) {
      const req = 300 + ((d * 37) % 200); const base = req * 0.0123;
      usage.push({ day: new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10), requests: req, avoidedLlm: Math.round(req * 0.18), actualLlm: Math.round(req * 0.82), eliminatedInputTokens: req * 310, compressedInputTokens: req * 120, providerCachedInputTokens: req * 540, baselineCost: base, actualCost: base * 0.8, measuredRequests: req, measuredBaselineCost: base, measuredActualCost: base * 0.8 } as UsageRollup);
    }
    const dePago = f.plan === "pro" || f.plan === "enterprise";
    const ctx: OrgContext = {
      org: { name: "Organización de muestra", plan: f.plan ?? "free" },
      role: f.role ?? "owner",
      seats: f.seats ?? null,
      subscription: dePago ? { status: "active", currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000).toISOString(), pastDueSince: null, priceId: f.precio ?? null } : null,
      license: f.lic ? { status: "active", expiresAt: new Date(Date.now() + 20 * 86_400_000).toISOString(), graceDays: 14 } : null,
      serviceAccount: f.sa ? { keyPrefix: "bvk_muestra", lastUsedAt: null } : null,
      medir: (f.medir as OrgContext["medir"]) ?? (dePago ? "de-pago" : "sin-licencia"),
    };
    return { user: { id: "u-escena", email: "muestra@example.com" }, ctx, ...VACIO, usage, visibilidad: usage.length ? "con_datos" : "desconocido", asientos: { usados: f.usados ?? null, rotacionEsteMes: false }, orgId: "org-escena" };
  }
`);
  const pagina = path.join(dir, 'app/[locale]/dashboard/page.tsx');
  coser(pagina, 'import { getTranslations } from "next-intl/server";\n', 'import { getTranslations } from "next-intl/server";\nimport { cookies as __cookies } from "next/headers";\n');
  // Un Resumen LENTO a voluntad (cookie `bvsala-lento`, en ms): la cáscara y el esqueleto llegan y la página tarda.
  coser(pagina, '  if (!authConfigured) {\n', '  const __lento = Number((await __cookies()).get("bvsala-lento")?.value ?? 0);\n  if (__lento > 0) await new Promise((r) => setTimeout(r, Math.min(__lento, 10000)));\n  const __escena = (await loadDashboard()).orgId === "org-escena";\n  if (!authConfigured && !__escena) {\n');
  coser(pagina, '  const lector = orgId ? await createReadOnlyClient() : null;\n', '  const lector = orgId && !__escena ? await createReadOnlyClient() : null;\n');
  coser(path.join(dir, 'lib/dashboard/sidebar-state.ts'), 'async function countMembers(orgId: string): Promise<number | undefined> {\n', 'async function countMembers(orgId: string): Promise<number | undefined> {\n  if (orgId === "org-escena") return 3;\n');
}

/** Un entorno MÍNIMO para el servidor de la copia: ninguna variable del de quien lo lanza, ninguna clave. */
function entornoMinimo(puerto) {
  const e = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR || os.tmpdir(), LANG: 'C.UTF-8', NEXT_TELEMETRY_DISABLED: '1', PORT: String(puerto) };
  e.STRIPE_PRICE_ID_PRO_MONTHLY = PRECIO_PRO;
  e.STRIPE_PRICE_ID_TEAM_MONTHLY = PRECIO_TEAM;
  return e;
}

async function servir(dir, puerto) {
  const next = path.join(WEB, 'node_modules', '.bin', 'next');
  const proc = spawn(next, ['dev', '-p', String(puerto)], { cwd: dir, env: entornoMinimo(puerto), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let registro = '';
  proc.stdout.on('data', (d) => { registro += d; });
  proc.stderr.on('data', (d) => { registro += d; });
  const url = `http://127.0.0.1:${puerto}`;
  for (let i = 0; i < 240; i++) {
    if (proc.exitCode !== null) throw new Error(`el servidor de la copia se cerró:\n${registro.slice(-2000)}`);
    try { const r = await fetch(`${url}/es/dashboard`, { redirect: 'manual' }); if (r.status < 500) return { proc, url, registro: () => registro }; } catch {}
    await esperar(500);
  }
  throw new Error(`el servidor de la copia no respondió:\n${registro.slice(-2000)}`);
}
function pararServidor(s) { if (!s) return; try { process.kill(-s.proc.pid, 'SIGTERM'); } catch {} }

/* ── Chrome por el protocolo de DevTools ─────────────────────────────────────────────────────────────────────── */

function buscarChrome() {
  const c = [ARG.chrome !== 'si' && ARG.chrome, process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return c.find((x) => x && fs.existsSync(x)) || null;
}
async function lanzarChrome(chrome) {
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'tour-encaje-'));
  const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--mute-audio', '--disable-extensions', '--disable-sync', '--force-color-profile=srgb', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
  const fichero = path.join(perfil, 'DevToolsActivePort');
  for (let i = 0; i < 300; i++) {
    if (fs.existsSync(fichero)) {
      const [puerto] = fs.readFileSync(fichero, 'utf8').trim().split('\n');
      if (puerto) {
        for (let k = 0; k < 50; k++) {
          try { const l = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json(); const p = l.find((x) => x.type === 'page'); if (p) return { proc, perfil, ws: p.webSocketDebuggerUrl }; } catch {}
          await esperar(100);
        }
      }
    }
    await esperar(100);
  }
  proc.kill('SIGKILL');
  throw new Error('Chrome no abrió su puerto de depuración');
}
function conectar(url) {
  const ws = new WebSocket(url);
  let id = 0; const pend = new Map(); const oyentes = new Set();
  ws.onmessage = (ev) => {
    const m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
    if (m.id && pend.has(m.id)) { const [ok, mal, metodo] = pend.get(m.id); pend.delete(m.id); if (m.error) mal(new Error(`${metodo}: ${m.error.message}`)); else ok(m.result); }
    else if (m.method) for (const f of oyentes) f(m);
  };
  const listo = new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = mal; });
  const cdp = (method, params = {}) => new Promise((ok, mal) => { const n = ++id; pend.set(n, [ok, mal, method]); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expr) => {
    const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  return { listo, cdp, ev, oyentes, cerrar: () => ws.close() };
}

/* ── Lo que se mide en la página ─────────────────────────────────────────────────────────────────────────────── */

// Espera a que el marco y el diálogo dejen de moverse (seis fotogramas iguales, con el diálogo ya visible).
const QUIETO = `(async () => {
  const firma = () => { const r = document.querySelector('.bvt'); if (!r) return 'cerrado';
    const d = r.querySelector('.bvt-dialogo').getBoundingClientRect(); const m = r.querySelector('.bvt-marco').getBoundingClientRect();
    return [d.top, d.left, d.width, d.height, m.top, m.left, m.width, m.height, r.querySelector('.bvt-dialogo').hasAttribute('data-listo'), scrollY].join('|'); };
  const fin = performance.now() + 4000; let previa = ''; let iguales = 0;
  await new Promise((r) => setTimeout(r, 120));
  while (performance.now() < fin) {
    await new Promise((r) => requestAnimationFrame(() => r()));
    const f = firma(); if (f === previa && f.includes('true')) { if (++iguales >= 6) return true; } else iguales = 0; previa = f;
  }
  return false;
})()`;

const MEDIR = `(() => {
  const r = document.querySelector('.bvt'); if (!r) return { abierto: false };
  const caja = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, left: b.left, right: b.right, bottom: b.bottom, width: b.width, height: b.height }; };
  const d = r.querySelector('.bvt-dialogo'); const m = r.querySelector('.bvt-marco'); const c = r.querySelector('.bvt-cuerpo');
  const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
  const barra = document.querySelector('.app-topbar')?.getBoundingClientRect().bottom ?? 0;
  const sel = r.dataset.bvtObjetivo || ''; const el = sel ? document.querySelector(sel) : null;
  let zona = null, techo = barra, nav = null;
  if (el) {
    zona = el.closest('.app-topbar') ? 'barra' : el.closest('.app-sidebar') ? (matchMedia('(max-width: 860px)').matches ? 'tira' : 'columna') : 'contenido';
    if (zona === 'barra') techo = 0;
    if (zona === 'contenido' && matchMedia('(max-width: 860px)').matches) { const s = document.querySelector('.app-sidebar').getBoundingClientRect(); if (s.top <= barra + 1) techo = Math.max(barra, s.bottom); }
    if (zona === 'tira' || zona === 'columna') nav = caja(el.closest('.app-nav'));
  }
  const pequenos = [];
  for (const e of d.querySelectorAll('*')) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const fs = parseFloat(getComputedStyle(e).fontSize); if (fs < 14) pequenos.push(e.className + ' ' + fs + 'px');
  }
  const flecha = d.dataset.lado ? caja(d.querySelector('.bvt-flecha')) : null;
  return {
    abierto: true, paso: r.dataset.bvtPaso, indice: +r.dataset.bvtIndice, total: +r.dataset.bvtTotal, cuenta: d.querySelector('.bvt-cuenta')?.textContent ?? '',
    titulo: d.querySelector('.bvt-titulo')?.textContent ?? '', modo: d.dataset.modo, lado: d.dataset.lado || null,
    vw, vh, barra, techo, zona, sel, dialogo: caja(d), marco: m.hasAttribute('data-visible') ? caja(m) : null, destino: caja(el), nav, flecha,
    piezas: ['.bvt-cuenta', '.bvt-titulo', '.bvt-cerrar', '.bvt-primario'].map((s) => [s, caja(d.querySelector(s))]),
    cuerpo: { sh: c.scrollHeight, ch: c.clientHeight, overflowY: getComputedStyle(c).overflowY, tab: c.getAttribute('tabindex') },
    pequenos, ancho: document.documentElement.scrollWidth, scrollY,
  };
})()`;

/* ── LA REGLA, sobre una medida ──────────────────────────────────────────────────────────────────────────────── */

const RELLENO = 6, MARGEN_MARCO = 6, ILUMINADO_MINIMO = 120, CUERPO_MINIMO = 92;
const corte = (a, b) => {
  const c = { top: Math.max(a.top, b.top), left: Math.max(a.left, b.left), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
  return c.right > c.left && c.bottom > c.top ? c : null;
};
const area = (c) => (c ? (c.right - c.left) * (c.bottom - c.top) : 0);
function comprobar(x, esperado, idioma) {
  const fallos = [];
  const f = (cat, msg) => fallos.push({ cat, msg });
  if (!x.abierto) { f('cierre', 'la guía no está abierta'); return { fallos }; }
  const { vw, vh, dialogo: D, marco: M } = x;
  // (e) los pasos y la cuenta
  if (x.total !== esperado.length) f('pasos', `la guía tiene ${x.total} pasos y esta escena espera ${esperado.length}`);
  if (esperado[x.indice] !== x.paso) f('pasos', `el paso ${x.indice + 1} es «${x.paso}» y se esperaba «${esperado[x.indice]}»`);
  if (x.cuenta !== CUENTA[idioma](x.indice + 1, esperado.length)) f('pasos', `la cuenta dice «${x.cuenta}»`);
  // (c) el diálogo, dentro y sin tapar la barra
  const techoDialogo = x.zona === 'contenido' ? x.techo : x.barra;
  if (D.left < 8 || D.right > vw - 8 || D.bottom > vh - 8 || D.top < techoDialogo + 8 - 0.5) f('dialogo-fuera', `diálogo ${r(D)} en ${vw}×${vh} (techo ${techoDialogo})`);
  // (a)(b)(d) el marco y el destino
  if (x.sel) {
    if (!M) f('marco-fuera', `el paso «${x.paso}» apunta a ${x.sel} y no tiene marco`);
    else {
      if (M.top < x.techo + MARGEN_MARCO - 1 || M.left < MARGEN_MARCO - 1 || M.right > vw - MARGEN_MARCO + 1 || M.bottom > vh - MARGEN_MARCO + 1) f('marco-fuera', `marco ${r(M)} (techo ${x.techo}) en ${vw}×${vh}`);
      let L = { top: x.techo + MARGEN_MARCO, left: MARGEN_MARCO, right: vw - MARGEN_MARCO, bottom: vh - MARGEN_MARCO };
      if (x.nav) L = { top: Math.max(L.top, x.nav.top - RELLENO), left: Math.max(L.left, x.nav.left - RELLENO), right: Math.min(L.right, x.nav.right + RELLENO), bottom: Math.min(L.bottom, x.nav.bottom + RELLENO) };
      const T = x.destino;
      const E = { top: Math.max(T.top - RELLENO, L.top), left: Math.max(T.left - RELLENO, L.left), right: Math.min(T.right + RELLENO, L.right), bottom: Math.min(T.bottom + RELLENO, L.bottom) };
      const cerca = (a, b) => Math.abs(a - b) <= 1.5;
      // Estricto: el marco solo lo recortan la ventana, el techo y el raíl. Nunca el diálogo.
      if (!cerca(M.top, E.top) || !cerca(M.left, E.left) || !cerca(M.right, E.right) || !cerca(M.bottom, E.bottom)) f('marco-suelto', `marco ${r(M)}, esperado ${r(E)} (destino ${r(T)})`);
      // (d) el diálogo frente al DESTINO a la vista (recortado a la ventana, al techo y al raíl), y frente al marco.
      let vista = { top: x.techo, left: 0, right: vw, bottom: vh };
      if (x.nav) vista = corte(vista, x.nav) ?? { top: 0, left: 0, right: 0, bottom: 0 };
      const destinoALaVista = corte(T, vista);
      const tapado = area(corte(D, destinoALaVista ?? { top: 0, left: 0, right: 0, bottom: 0 }));
      if (tapado > 0.5) f('tapa-destino', `el diálogo ${r(D)} tapa ${Math.round(tapado)} px² del destino a la vista ${r(destinoALaVista)} (${Math.round((100 * tapado) / Math.max(1, area(destinoALaVista)))} %)`);
      const solape = area(corte(D, M));
      if (solape > 0.5) f('tapa-destino', `el diálogo ${r(D)} tapa ${Math.round(solape)} px² del marco ${r(M)}`);
      // (d') lo que se ilumina del destino: 120 px, o entero si mide menos.
      const iluminado = corte(T, M);
      const alto = iluminado ? iluminado.bottom - iluminado.top : 0;
      const ancho = iluminado ? iluminado.right - iluminado.left : 0;
      if (alto < Math.min(ILUMINADO_MINIMO, T.bottom - T.top) - 1.5 || ancho < Math.min(ILUMINADO_MINIMO, T.right - T.left) - 1.5) f('poco-destino', `se ilumina ${Math.round(ancho)}×${Math.round(alto)} px del destino ${r(T)} (marco ${r(M)})`);
      // (i) la flecha
      if (x.flecha) {
        const cx = (x.flecha.left + x.flecha.right) / 2, cy = (x.flecha.top + x.flecha.bottom) / 2;
        const bien = x.lado === 'abajo' || x.lado === 'arriba' ? cx >= M.left - 1 && cx <= M.right + 1 : cy >= M.top - 1 && cy <= M.bottom + 1;
        if (!bien) f('flecha', `la flecha (${Math.round(cx)}, ${Math.round(cy)}) no apunta al marco ${r(M)}`);
      }
    }
  }
  // (f) letra
  if (x.pequenos.length) f('letra-pequena', x.pequenos.join(', '));
  // (g) piezas a la vista y deslizar dentro
  for (const [s, b] of x.piezas) {
    if (!b) { if (s !== '.bvt-primario') f('cortado', `${s} no está`); continue; }
    if (b.top < D.top - 1 || b.bottom > D.bottom + 1 || b.left < D.left - 1 || b.right > D.right + 1 || b.top < 0 || b.bottom > vh) f('cortado', `${s} ${r(b)} fuera del diálogo ${r(D)}`);
  }
  const desliza = x.cuerpo.sh > x.cuerpo.ch + 1;
  if (desliza && (x.cuerpo.overflowY !== 'auto' || x.cuerpo.tab !== '0')) f('desliza', `el cuerpo tiene más texto del que cabe y no se desliza con teclado (overflow ${x.cuerpo.overflowY}, tabindex ${x.cuerpo.tab})`);
  if (desliza && x.cuerpo.ch < CUERPO_MINIMO - 0.5) f('desliza', `al cuerpo le quedan ${x.cuerpo.ch} px de ${x.cuerpo.sh}: no da para leer (mínimo ${CUERPO_MINIMO})`);
  // (h) la página
  if (x.ancho > vw) f('desborde', `la página mide ${x.ancho} px en una ventana de ${vw}`);
  return { fallos, desliza, respaldo: x.sel === '[data-tour="nav-overview"]' };
}
const r = (b) => (b ? `[${Math.round(b.left)},${Math.round(b.top)} → ${Math.round(b.right)},${Math.round(b.bottom)}]` : '[nada]');

/* ── La pasada ───────────────────────────────────────────────────────────────────────────────────────────────── */

async function main() {
  if (CONF.preparar) { prepararCopia(CONF.preparar); console.log(`tour-encaje: copia con escenas en ${CONF.preparar} (sírvela con: cd ${CONF.preparar} && next dev)`); return 0; }
  const chrome = buscarChrome();
  if (!chrome) {
    console.log('tour-encaje: no hay Chrome en esta máquina; la prueba se salta' + (ARG['exigir-chrome'] ? ' y eso es un fallo (--exigir-chrome)' : ''));
    return ARG['exigir-chrome'] ? 1 : 0;
  }

  let copia = null, servidor = null, navegador = null, conexion = null;
  const limpiar = () => {
    try { conexion?.cerrar(); } catch {}
    if (navegador) { try { navegador.proc.kill('SIGKILL'); } catch {} try { fs.rmSync(navegador.perfil, { recursive: true, force: true }); } catch {} }
    pararServidor(servidor);
    if (copia) { try { fs.rmSync(copia, { recursive: true, force: true }); } catch {} }
  };
  process.on('SIGINT', () => { limpiar(); process.exit(130); });

  try {
    let base = CONF.base;
    if (!base) {
      copia = fs.mkdtempSync(path.join(os.tmpdir(), 'tour-encaje-web-'));
      console.log(`tour-encaje: preparando la copia con escenas (${copia})…`);
      prepararCopia(copia);
      console.log(`tour-encaje: sirviéndola en el puerto ${CONF.puerto}…`);
      servidor = await servir(copia, CONF.puerto);
      base = servidor.url;
    }
    navegador = await lanzarChrome(chrome);
    conexion = conectar(navegador.ws);
    await conexion.listo;
    const { cdp, ev } = conexion;
    await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
    const origen = new URL(base).origin;

    const resultados = [];
    let pasosMedidos = 0, conDeslizar = 0, respaldos = 0;
    const fallos = [];
    const anotar = (donde, lista) => { for (const x of lista) fallos.push({ donde, ...x }); };
    const tamano = (clave) => { const [w, h] = clave.split('x').map(Number); return { w, h, clave }; };
    const ventana = async (t, { fotos = false, reducido = false } = {}) => {
      const movil = t.w <= 768;
      await cdp('Emulation.setDeviceMetricsOverride', { width: t.w, height: t.h, deviceScaleFactor: fotos ? 2 : 1, mobile: movil });
      await cdp('Emulation.setTouchEmulationEnabled', { enabled: movil, maxTouchPoints: movil ? 5 : 1 });
      await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reducido ? 'reduce' : 'no-preference' }] });
    };
    /** Navega a una ruta del panel con la escena (y el retraso) de su cookie. */
    const cargar = async (escena, idioma, ruta = 'dashboard', { lento = 0, conTitular = true } = {}) => {
      const cookie = ESCENAS[escena].cookie;
      await cdp('Network.deleteCookies', { name: 'bvsala-escena', url: base });
      await cdp('Network.deleteCookies', { name: 'bvsala-lento', url: base });
      if (cookie) await cdp('Network.setCookie', { name: 'bvsala-escena', value: encodeURIComponent(JSON.stringify(cookie)), url: base });
      if (lento) await cdp('Network.setCookie', { name: 'bvsala-lento', value: String(lento), url: base });
      await cdp('Page.navigate', { url: `${base}/${idioma}/${ruta}` });
      return ev(`(async () => { const fin = Date.now() + 90000; while (Date.now() < fin) { if (document.readyState === 'complete' && document.querySelector('[data-tour="tour-launch"]') && ${cookie && conTitular ? `document.querySelector('[data-tour="verdict"]')` : 'true'}) { await document.fonts.ready; return true; } await new Promise((r) => setTimeout(r, 200)); } return false; })()`);
    };
    const esperarGuia = (ms) => ev(`(async () => { const fin = Date.now() + ${ms}; while (Date.now() < fin) { if (document.querySelector('.bvt')) return true; await new Promise((r) => setTimeout(r, 50)); } return false; })()`);
    const tecla = async (key, code, keyCode) => { await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode }); };

    const pasadas = [];
    for (const escena of CONF.escenas) for (const idioma of CONF.idiomas) for (const t of CONF.tamanos) pasadas.push({ escena, idioma, t, reducido: false });
    for (const escena of CONF.escenasExtra.filter((e) => CONF.escenas.includes(e))) for (const idioma of CONF.idiomasExtra.filter((i) => !CONF.idiomas.includes(i))) for (const t of CONF.tamanos) pasadas.push({ escena, idioma, t, reducido: false });
    if (CONF.reducido) for (const clave of ['1288x641', '390x844']) pasadas.push({ escena: 'pro-owner', idioma: 'es', t: tamano(clave), reducido: true });

    let anterior = '';
    for (const p of pasadas) {
      const { escena, idioma, t } = p;
      const esperado = ESCENAS[escena].pasos;
      const donde = `${escena} ${idioma} ${t.clave}${p.reducido ? ' reducido' : ''}`;
      const fotos = CONF.fotos && !p.reducido && CONF.fotosDe.has(`${escena}:${idioma}:${t.clave}`);
      await ventana(t, { fotos, reducido: p.reducido });
      // La primera pasada de cada escena e idioma, con el almacén limpio: la guía tiene que abrirse sola.
      const primera = `${escena}:${idioma}` !== anterior;
      anterior = `${escena}:${idioma}`;
      if (primera) await cdp('Storage.clearDataForOrigin', { origin: origen, storageTypes: 'local_storage,session_storage' });
      const cookie = ESCENAS[escena].cookie;
      if (!(await cargar(escena, idioma))) { anotar(donde, [{ cat: 'carga', msg: 'el panel no llegó a pintarse' }]); continue; }
      // ¿Se abre sola? (solo con titular: la base no tiene Resumen de verdad)
      let abierta = await esperarGuia(2500);
      if (primera && cookie && !abierta) anotar(donde, [{ cat: 'auto', msg: 'la primera vez la guía no se abrió sola en el Resumen' }]);
      if (!primera && abierta) anotar(donde, [{ cat: 'auto', msg: 'la guía se abrió sola aunque ya estaba vista' }]);
      if (!abierta) { await ev(`document.querySelector('[data-tour="tour-launch"]').click(); true`); }
      abierta = await esperarGuia(3000);
      if (!abierta) { anotar(donde, [{ cat: 'cierre', msg: 'la guía no se abre desde «Ver tour»' }]); continue; }

      // (k) el teclado y el zoom, una vez: foco en «Siguiente», → y ←, → en el último paso, Esc, Ctrl + rueda.
      if (escena === 'pro-owner' && t.clave === '1288x641' && !p.reducido) {
        await ev(QUIETO);
        const a11y = await ev(`(() => { const d = document.querySelector('.bvt-dialogo'); const fuera = [...document.body.children].filter((e) => !e.classList.contains('bvt') && e.tagName !== 'SCRIPT');
          return { foco: document.activeElement?.classList.contains('bvt-primario') ?? false, rol: d.getAttribute('role'), modal: d.getAttribute('aria-modal'), titulo: !!document.getElementById(d.getAttribute('aria-labelledby')),
            apagada: fuera.every((e) => e.hasAttribute('inert')), anuncio: document.querySelector('.bvt-anuncio')?.textContent ?? '' }; })()`);
        if (!a11y.foco) anotar(donde, [{ cat: 'teclado', msg: 'el foco no está en «Siguiente» al abrir' }]);
        if (a11y.rol !== 'dialog' || a11y.modal !== 'true' || !a11y.titulo) anotar(donde, [{ cat: 'teclado', msg: 'al diálogo le falta role, aria-modal o título' }]);
        if (!a11y.apagada) anotar(donde, [{ cat: 'teclado', msg: 'la página de detrás no está inert' }]);
        if (!a11y.anuncio.startsWith(CUENTA[idioma](1, esperado.length))) anotar(donde, [{ cat: 'teclado', msg: `la región viva dice «${a11y.anuncio}»` }]);
        // El zoom no se bloquea (Ctrl + rueda: también el pellizco del trackpad); la rueda sola, sí (la página no se mueve).
        const rueda = await ev(`(() => { const lanzar = (el, ctrlKey) => { const e = new WheelEvent('wheel', { deltaY: 40, ctrlKey, bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; };
          const capa = document.querySelector('.bvt-capa'), cuerpo = document.querySelector('.bvt-cuerpo');
          return { zoomCapa: lanzar(capa, true), zoomCuerpo: lanzar(cuerpo, true), ruedaCapa: lanzar(capa, false) }; })()`);
        if (rueda.zoomCapa || rueda.zoomCuerpo) anotar(donde, [{ cat: 'zoom', msg: `Ctrl + rueda bloqueado (capa ${rueda.zoomCapa}, cuerpo ${rueda.zoomCuerpo})` }]);
        if (!rueda.ruedaCapa) anotar(donde, [{ cat: 'zoom', msg: 'la rueda sola sobre la capa no se bloquea: la página se movería' }]);
        await tecla('ArrowRight', 'ArrowRight', 39); await ev(QUIETO);
        const tras = await ev(`document.querySelector('.bvt')?.dataset.bvtIndice`);
        await tecla('ArrowLeft', 'ArrowLeft', 37); await ev(QUIETO);
        const vuelta = await ev(`document.querySelector('.bvt')?.dataset.bvtIndice`);
        if (tras !== '1' || vuelta !== '0') anotar(donde, [{ cat: 'teclado', msg: `→ llevó al paso ${+tras + 1} y ← al ${+vuelta + 1}` }]);
        // → hasta el último paso, y una vez más: sigue abierta en el último (solo «Terminar» o Esc cierran).
        for (let k = 0; k < esperado.length + 1; k++) { await tecla('ArrowRight', 'ArrowRight', 39); await ev(QUIETO); }
        const ultimo = await ev(`({ abierta: !!document.querySelector('.bvt'), i: document.querySelector('.bvt')?.dataset.bvtIndice ?? null })`);
        if (!ultimo.abierta || ultimo.i !== String(esperado.length - 1)) anotar(donde, [{ cat: 'teclado', msg: `→ de más en el último paso: ${ultimo.abierta ? `paso ${+ultimo.i + 1}` : 'la cerró'}` }]);
        await tecla('Escape', 'Escape', 27); await esperar(250);
        const cerrada = await ev(`({ abierta: !!document.querySelector('.bvt'), inert: document.querySelectorAll('[inert]').length, foco: document.activeElement?.getAttribute('data-tour') ?? '' })`);
        if (cerrada.abierta || cerrada.inert) anotar(donde, [{ cat: 'teclado', msg: 'Esc no cerró la guía o dejó la página inert' }]);
        if (cerrada.foco !== 'tour-launch') anotar(donde, [{ cat: 'teclado', msg: `al cerrar, el foco quedó en «${cerrada.foco}» y no en «Ver tour»` }]);
        await ev(`document.querySelector('[data-tour="tour-launch"]').click(); true`);
        await esperarGuia(3000);
      }

      for (let k = 0; k < esperado.length + 1; k++) {
        const quieto = await ev(QUIETO);
        const x = await ev(MEDIR);
        if (!x.abierto) { if (k < esperado.length) anotar(donde, [{ cat: 'pasos', msg: `la guía se cerró en el paso ${k + 1}` }]); break; }
        if (!quieto) anotar(donde, [{ cat: 'quieto', msg: `el paso ${k + 1} no deja de moverse` }]);
        const c = comprobar(x, esperado, idioma);
        pasosMedidos++;
        if (c.desliza) conDeslizar++;
        if (c.respaldo) respaldos++;
        anotar(`${donde} paso ${k + 1} (${x.paso})`, c.fallos);
        resultados.push({ donde, k: k + 1, ...x, fallos: c.fallos });
        if (fotos) {
          fs.mkdirSync(CONF.fotos, { recursive: true });
          const foto = await cdp('Page.captureScreenshot', { format: 'png' });
          fs.writeFileSync(path.join(CONF.fotos, `${escena}-${idioma}-${t.clave}-paso${String(k + 1).padStart(2, '0')}-${x.paso}.png`), Buffer.from(foto.data, 'base64'));
        }
        // La página movida por otro camino que la rueda: el marco y el diálogo siguen al destino.
        if (DESPLAZAR_EN.has(t.clave) && !p.reducido) {
          await ev(`window.scrollBy({ top: 60, behavior: 'instant' }); true`);
          await ev(QUIETO);
          const y = await ev(MEDIR);
          if (y.abierto) anotar(`${donde} paso ${k + 1} (${y.paso}) +60 px`, comprobar(y, esperado, idioma).fallos);
          await ev(`window.scrollBy({ top: -60, behavior: 'instant' }); true`);
          await ev(QUIETO);
        }
        await ev(`document.querySelector('.bvt-primario')?.click(); true`);
      }
      await esperar(300);
      const fin = await ev(`({ abierta: !!document.querySelector('.bvt'), inert: document.querySelectorAll('[inert]').length, ancho: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth })`);
      if (fin.abierta || fin.inert) anotar(donde, [{ cat: 'cierre', msg: `al terminar: ${fin.abierta ? 'sigue abierta' : ''} ${fin.inert ? `${fin.inert} nodos inert` : ''}` }]);
      process.stdout.write(fallos.some((f) => f.donde.startsWith(donde)) ? 'F' : '.');
    }
    process.stdout.write('\n');

    // CAMBIAR LA VENTANA A MITAD DE CADA PASO, y volver: la regla en las dos, y el mismo paso.
    let redimensionados = 0;
    if (CONF.redimension && CONF.escenas.includes('pro-owner')) {
      for (const [de, a] of REDIMENSIONES) {
        const t1 = tamano(de), t2 = tamano(a);
        const donde = `redimension pro-owner es ${de}→${a}`;
        const esperado = ESCENAS['pro-owner'].pasos;
        await ventana(t1);
        if (!(await cargar('pro-owner', 'es'))) { anotar(donde, [{ cat: 'carga', msg: 'el panel no llegó a pintarse' }]); continue; }
        if (!(await esperarGuia(1500))) await ev(`document.querySelector('[data-tour="tour-launch"]').click(); true`);
        if (!(await esperarGuia(3000))) { anotar(donde, [{ cat: 'cierre', msg: 'la guía no se abre' }]); continue; }
        for (let k = 0; k < esperado.length; k++) {
          await ev(QUIETO);
          const antes = await ev(MEDIR);
          if (!antes.abierto) { anotar(donde, [{ cat: 'redimension', msg: `la guía se cerró en el paso ${k + 1}` }]); break; }
          await ventana(t2); await ev(QUIETO);
          const ida = await ev(MEDIR);
          await ventana(t1); await ev(QUIETO);
          const vuelta = await ev(MEDIR);
          for (const [x, cual] of [[ida, a], [vuelta, de]]) {
            if (!x.abierto) { anotar(`${donde} paso ${k + 1}`, [{ cat: 'redimension', msg: `en ${cual} la guía se cerró` }]); continue; }
            if (x.paso !== antes.paso) anotar(`${donde} paso ${k + 1}`, [{ cat: 'redimension', msg: `en ${cual} el paso pasó de «${antes.paso}» a «${x.paso}»` }]);
            anotar(`${donde} paso ${k + 1} (${x.paso}) en ${cual}`, comprobar(x, esperado, 'es').fallos);
            redimensionados++;
          }
          await ev(`document.querySelector('.bvt-primario')?.click(); true`);
        }
        await ev(`document.querySelector('.bvt-cerrar')?.click(); true`);
        process.stdout.write(fallos.some((f) => f.donde.startsWith(donde)) ? 'F' : '.');
      }
      process.stdout.write('\n');
    }

    // UN RESUMEN LENTO (1,5 s tras el esqueleto): la primera vez se abre sola, y «Ver tour» desde otra ruta llega.
    if (CONF.lento && CONF.escenas.includes('pro-owner')) {
      const donde = 'lento pro-owner es 1288x641';
      await ventana(tamano('1288x641'));
      await cdp('Storage.clearDataForOrigin', { origin: origen, storageTypes: 'local_storage,session_storage' });
      if (!(await cargar('pro-owner', 'es', 'dashboard', { lento: 1500 }))) anotar(donde, [{ cat: 'carga', msg: 'el panel no llegó a pintarse' }]);
      else if (!(await esperarGuia(8000))) anotar(donde, [{ cat: 'lento', msg: 'la primera vez, con el Resumen lento, la guía no se abrió sola' }]);
      else if ((await ev(`document.querySelector('.bvt').dataset.bvtTotal`)) !== String(ESCENAS['pro-owner'].pasos.length)) anotar(donde, [{ cat: 'lento', msg: 'se abrió sin todos sus pasos' }]);
      await ev(`document.querySelector('.bvt-cerrar')?.click(); true`);
      // «Ver tour» en Prueba: navega al Resumen (lento) y la guía se abre allí, con la petición consumida.
      if (!(await cargar('pro-owner', 'es', 'dashboard/proof', { lento: 1500, conTitular: false }))) anotar(donde, [{ cat: 'carga', msg: 'Prueba no llegó a pintarse' }]);
      else {
        await ev(`document.querySelector('[data-tour="tour-launch"]').click(); true`);
        const llego = await esperarGuia(9000);
        const estado = await ev(`({ ruta: location.pathname, pendiente: sessionStorage.getItem('bvsala.tour.pendiente'), total: document.querySelector('.bvt')?.dataset.bvtTotal ?? null })`);
        if (!llego) anotar(donde, [{ cat: 'lento', msg: `«Ver tour» desde Prueba no abrió la guía (${JSON.stringify(estado)})` }]);
        else if (estado.pendiente !== null) anotar(donde, [{ cat: 'lento', msg: 'la guía se abrió pero la petición sigue pendiente' }]);
        else if (estado.total !== String(ESCENAS['pro-owner'].pasos.length)) anotar(donde, [{ cat: 'lento', msg: `desde Prueba se abrió con ${estado.total} pasos` }]);
        await ev(`document.querySelector('.bvt-cerrar')?.click(); true`);
      }
      await cdp('Network.deleteCookies', { name: 'bvsala-lento', url: base });
      process.stdout.write(fallos.some((f) => f.donde.startsWith(donde)) ? 'F\n' : '.\n');
    }

    if (CONF.json) fs.writeFileSync(CONF.json, JSON.stringify({ resultados, fallos }, null, 1));
    const pasadasN = pasadas.length;
    console.log(`tour-encaje: ${pasadasN} pasadas (${CONF.escenas.length} escenas × ${CONF.idiomas.length} idiomas × ${CONF.tamanos.length} tamaños, más ${CONF.idiomasExtra.join(' y ') || 'ningún idioma'} en ${CONF.escenasExtra.join(', ')}${CONF.reducido ? ', más 2 con movimiento reducido' : ''}), ${pasosMedidos} pasos medidos; ${conDeslizar} con texto que se desliza dentro del diálogo; ${respaldos} con el titular o la tarjeta de Measure explicados desde «Resumen» porque no caben con su texto al lado; ${redimensionados} medidas tras cambiar la ventana a mitad de paso.`);
    if (fallos.length === 0) { console.log('tour-encaje: LA REGLA SE CUMPLE en todos los pasos.'); return 0; }
    const porCat = {};
    for (const f of fallos) (porCat[f.cat] ??= []).push(f);
    for (const [cat, l] of Object.entries(porCat)) {
      console.log(`\n✗ ${cat} (${l.length})`);
      for (const f of l.slice(0, 25)) console.log(`   ${f.donde}: ${f.msg}`);
      if (l.length > 25) console.log(`   … y ${l.length - 25} más`);
    }
    return 1;
  } finally {
    limpiar();
  }
}

main().then((c) => process.exit(c), (e) => { console.error(`tour-encaje: ${e.stack || e.message}`); process.exit(1); });
