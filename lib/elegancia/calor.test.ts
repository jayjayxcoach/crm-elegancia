import { describe, expect, it } from "vitest";
import { cambioDeCalor, nivelGuardado, nivelVisible } from "./calor";

const AHORA = Date.parse("2026-12-08T12:00:00Z");
const hace = (dias: number) => new Date(AHORA - dias * 86_400_000).toISOString();

describe("calor de la clienta", () => {
  it("lee el nivel de las etiquetas", () => {
    expect(nivelGuardado(["xv", "caliente-3"])).toBe(3);
    expect(nivelGuardado(["caliente-1"])).toBe(1);
    expect(nivelGuardado(["lista-para-pagar"])).toBe(0);
  });

  it("se enfría: 3 días baja uno, 7 días se apaga", () => {
    const p = { status: "open", tags: ["caliente-3"] };
    expect(nivelVisible(p, hace(1), AHORA)).toBe(3);
    expect(nivelVisible(p, hace(4), AHORA)).toBe(2);
    expect(nivelVisible(p, hace(8), AHORA)).toBe(0);
  });

  it("a mano no se enfría; cerrado no tiene fuego", () => {
    expect(nivelVisible({ status: "open", tags: ["caliente-2", "caliente-a-mano"] }, hace(10), AHORA)).toBe(2);
    expect(nivelVisible({ status: "won", tags: ["caliente-3"] }, hace(0), AHORA)).toBe(0);
  });

  it("poner a mano deja un solo nivel y la marca; automático quita la marca", () => {
    expect(cambioDeCalor(["caliente-1", "lista-para-pagar"], 3)).toEqual({
      tags_adicionar: ["caliente-a-mano", "caliente-3"],
      tags_remover: ["caliente-1", "lista-para-pagar"],
    });
    expect(cambioDeCalor(["caliente-2", "caliente-a-mano"], 0)).toEqual({ tags_adicionar: [], tags_remover: ["caliente-2"] });
    expect(cambioDeCalor(["caliente-2", "caliente-a-mano"], null)).toEqual({ tags_adicionar: [], tags_remover: ["caliente-a-mano"] });
  });
});
