import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { paisDelTelefono } from "./pais-del-telefono";

describe("paisDelTelefono", () => {
  it.each([
    ["+50247530225", "gt", "Guatemala"],
    ["593939097369", "ec", "Ecuador"],
    ["+57 316 821 3758", "co", "Colombia"],
    ["+51908566298", "pe", "Perú"],
    ["+5215512345678", "mx", "México"],
    ["+17875551234", "pr", "Puerto Rico"],
    ["+18095551234", "do", "República Dominicana"],
    ["+14165551234", "ca", "Canadá"],
    ["+13055551234", "us", "Estados Unidos"],
    ["0034612345678", "es", "España"],
  ])("%s → %s", (tel, iso, nombre) => {
    expect(paisDelTelefono(tel)).toEqual({ iso, nombre });
  });

  it("sin teléfono o prefijo desconocido → null", () => {
    expect(paisDelTelefono(null)).toBeNull();
    expect(paisDelTelefono("12345")).toBeNull();
    expect(paisDelTelefono("+99912345678")).toBeNull();
  });

  it("cada país tiene su bandera en public/banderas", () => {
    const tels = ["+50247530225", "593939097369", "+17875551234", "+18095551234", "+14165551234", "+13055551234"];
    for (const t of tels) {
      const p = paisDelTelefono(t)!;
      expect(existsSync(join(process.cwd(), "public/banderas", `${p.iso}.svg`))).toBe(true);
    }
  });
});
