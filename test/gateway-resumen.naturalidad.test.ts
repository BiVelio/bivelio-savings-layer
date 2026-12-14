import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { CABECERA_ID_DE_PETICION, CABECERA_PIDE_INFORME, ESQUEMA_RESUMEN, type ResumenLocal } from "../gateway/informes-locales.js";
import { costeMedido } from "../gateway/medidor.js";
import { arrancarGateway } from "../gateway/servidor.js";
import { reiniciarAvisos } from "../src/util/warn-once.js";
import { MODELO, SSE_COMPLETO, USO_FINAL, cerrarRecursos, hasta, pedir, servidor, type Recurso } from "./helpers/naturalidad.js";

/**
 * 1.2.9 · EL RESUMEN LOCAL CUENTA TODO EL TRÁFICO MEDIDO.
 *
 * `GET /_bvsala/v1/summary` (lo que lee `bvsala mcp` para el coste por sesión)
 * agregaba solo las peticiones con `x-bvsala-report`. Claude Code no manda esa
 * cabecera, así que tras una sesión real con 4 peticiones medidas devolvía
 * `"window":{"reports":0,…},"sessions":[]` (medido el 14-12-2026): quien
 * instalaba el servidor MCP veía cero y pensaba que no funcionaba.
 *
 * Lo que NO cambia: la forma de la respuesta, que no devuelve ningún id, y que
 * sin `x-bvsala-report` no hay cabecera de vuelta ni informe que pedir.
 */

let recursos: Recurso[] = [];
let warn: MockInstance;
beforeEach(() => {
  reiniciarAvisos();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  warn.mockRestore();
  await cerrarRecursos(recursos);
  recursos = [];
});

const SESION_A = "aaaaaaaa-1111-2222-3333-444444444444";
const SESION_B = "bbbbbbbb-1111-2222-3333-444444444444";

async function montar() {
  const up = await servidor(recursos, (req, res) => {
    if (req.headers["x-estado"] === "529") {
      res.writeHead(529, { "content-type": "application/json" });
      res.end('{"type":"error","error":{"type":"overloaded_error","message":"fake"}}');
      return;
    }
    if (req.url !== "/v1/messages") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"data":[]}');
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(SSE_COMPLETO);
  });
  const gw = await arrancarGateway({ puerto: 0, upstream: `http://127.0.0.1:${up.puerto}`, log: () => {} });
  recursos.push(gw);
  const resumen = async (): Promise<ResumenLocal> =>
    (await (await fetch(`http://127.0.0.1:${gw.puerto}/_bvsala/v1/summary`)).json()) as ResumenLocal;
  return { gw, resumen };
}

describe("1.2.9 · GET /_bvsala/v1/summary agrega todo el tráfico de inferencia, no solo el de x-bvsala-report", () => {
  it("⛔ tres peticiones de Claude Code SIN x-bvsala-report salen en el resumen, por sesión y con su coste", async () => {
    const { gw, resumen } = await montar();
    expect((await resumen()).window.reports).toBe(0);
    for (const sesion of [SESION_A, SESION_A, SESION_B]) {
      const r = await pedir(gw.puerto, { cabeceras: { "x-claude-code-session-id": sesion } });
      expect(r.estado).toBe(200);
      // Sin pedirlo, sigue sin haber cabecera de vuelta: el resumen no abre el buzón de informes.
      expect(r.cabeceras[CABECERA_ID_DE_PETICION]).toBeUndefined();
    }
    expect(await hasta(() => gw.medicion().medidas === 3)).toBe(true);
    const r = await resumen();
    // La misma forma de siempre (el servidor MCP la lee tal cual).
    expect(r.schema).toBe(ESQUEMA_RESUMEN);
    expect(Object.keys(r).sort()).toEqual(["schema", "sessions", "toolOutputCompaction", "window"]);
    expect(r.window).toEqual({ reports: 3, capacity: 1000, maxAgeMinutes: 60 });
    const unCoste = costeMedido(MODELO, USO_FINAL)!.costeUsd;
    const a = r.sessions.find((s) => s.sessionId === SESION_A)!;
    const b = r.sessions.find((s) => s.sessionId === SESION_B)!;
    expect(a.requests).toEqual({ total: 2, metered: 2, notMetered: 0, pending: 0 });
    expect(b.requests).toEqual({ total: 1, metered: 1, notMetered: 0, pending: 0 });
    expect(a.models).toEqual({ [MODELO]: 2 });
    expect(a.costByBasis["measured"]!.requests).toBe(2);
    expect(a.costByBasis["measured"]!.actualUsd).toBeCloseTo(2 * unCoste, 12);
    expect(b.costByBasis["measured"]!.actualUsd).toBeCloseTo(unCoste, 12);
    // Y cuadra con el recuento de salida: es el mismo informe, sumado en dos sitios.
    expect(a.costByBasis["measured"]!.actualUsd + b.costByBasis["measured"]!.actualUsd).toBeCloseTo(gw.medicion().dinero.gastoUsd, 12);
  });

  it("el resumen sigue sin devolver ningún id de petición ni de respuesta, y sin ellos no hay informe", async () => {
    const { gw, resumen } = await montar();
    await pedir(gw.puerto, { cabeceras: { "x-claude-code-session-id": SESION_A } });
    expect(await hasta(() => gw.medicion().medidas === 1)).toBe(true);
    const texto = JSON.stringify(await resumen());
    expect(texto).not.toMatch(/requestId|responseId|msg_naturalidad/);
    // El único UUID que hay es el de la sesión (un id opaco que el informe ya lleva): ninguno de petición.
    expect(texto.replaceAll(SESION_A, "")).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
    // El id de la respuesta del proveedor NO abre un informe que nadie pidió: /reports sigue leyendo solo el buzón.
    const porRespuesta = await fetch(`http://127.0.0.1:${gw.puerto}/_bvsala/v1/reports?response_id=msg_naturalidad`);
    expect(porRespuesta.status).toBe(404);
  });

  it("lo no medido también cuenta, con su motivo; lo que no es inferencia (un GET, una ruta sin dialecto) no entra", async () => {
    const { gw, resumen } = await montar();
    await pedir(gw.puerto, { cabeceras: { "x-estado": "529" } });
    await pedir(gw.puerto, { ruta: "/v1/models", metodo: "GET", cuerpo: "" });
    await pedir(gw.puerto, { ruta: "/api/telemetria" });
    const r = await resumen();
    expect(r.window.reports).toBe(1);
    expect(r.sessions).toHaveLength(1);
    expect(r.sessions[0]!.sessionId).toBeNull();
    expect(r.sessions[0]!.requests).toEqual({ total: 1, metered: 0, notMetered: 1, pending: 0 });
    expect(r.sessions[0]!.notMeteredReasons).toEqual({ "no usage was read from the provider's answer (HTTP 529)": 1 });
  });

  it("una petición que SÍ pidió informe cuenta una vez (no dos), y su informe sigue donde estaba", async () => {
    const { gw, resumen } = await montar();
    const con = await pedir(gw.puerto, { cabeceras: { [CABECERA_PIDE_INFORME]: "1", "x-claude-code-session-id": SESION_A } });
    await pedir(gw.puerto, { cabeceras: { "x-claude-code-session-id": SESION_A } });
    expect(await hasta(() => gw.medicion().medidas === 2)).toBe(true);
    const r = await resumen();
    expect(r.window.reports).toBe(2);
    expect(r.sessions.find((s) => s.sessionId === SESION_A)!.requests.metered).toBe(2);
    const id = con.cabeceras[CABECERA_ID_DE_PETICION] as string;
    const informe = (await (await fetch(`http://127.0.0.1:${gw.puerto}/_bvsala/v1/reports/${id}`)).json()) as { status: string };
    expect(informe.status).toBe("metered");
  });

  it("las guardas de la ruta siguen: solo GET (405) y solo a nombre de loopback (403)", async () => {
    const { gw } = await montar();
    const post = await pedir(gw.puerto, { ruta: "/_bvsala/v1/summary" });
    expect(post.estado).toBe(405);
    const ajeno = await pedir(gw.puerto, { ruta: "/_bvsala/v1/summary", metodo: "GET", cuerpo: "", cabeceras: { host: "evil.example" } });
    expect(ajeno.estado).toBe(403);
  });
});
