import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

// Un disco donde `realpath` falla siempre, hasta en la raíz (los hay virtuales en Windows).
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  const realpathSync = Object.assign(() => { throw new Error("EISDIR"); }, { native: () => { throw new Error("EISDIR"); } });
  return { ...fs, realpathSync };
});

it("⛔ sin realpath, `bvsala skill --project` sabe dónde escribe y no acaba en «too many symbolic links»", async () => {
  const { destinoReal } = await import("../gateway/skill.js");
  const dir = mkdtempSync(join(tmpdir(), "bvsala-sin-realpath-"));
  try {
    // En macOS /var es un enlace, y se sigue igual: lo que importa es que termina y conserva el nombre.
    expect(destinoReal(join(dir, "AGENTS.md"))).toMatch(/bvsala-sin-realpath-[^/\\]+[/\\]AGENTS\.md$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
