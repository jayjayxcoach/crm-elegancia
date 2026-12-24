import { describe, expect, it } from "vitest";

import { filasDeGastos, sumar, type RubroDeGasto } from "./gastos-rubros";

function rubro(p: Partial<RubroDeGasto>): RubroDeGasto {
  return { id: "r", nombre: "Rubro", tipo: "fijo", valor_mensual_cents: 0, graba_iva: true, tope_mensual_cents: null, fuente: null, nota: null, orden: 0, ...p };
}

describe("finanzas · rubros de gasto", () => {
  it("un fijo vale lo mismo cada mes y suma el 15 % de IVA si lo graba", () => {
    const [f] = filasDeGastos([rubro({ valor_mensual_cents: 20000 })], { meta: 0, iaCrm: 0 }, 1);
    expect(f).toMatchObject({ valor: 20000, iva: 3000, total: 23000 });
    const [tres] = filasDeGastos([rubro({ valor_mensual_cents: 20000 })], { meta: 0, iaCrm: 0 }, 3);
    expect(tres!.valor).toBe(60000);
  });

  it("sin IVA el total es el valor", () => {
    const [f] = filasDeGastos([rubro({ valor_mensual_cents: 4000, graba_iva: false })], { meta: 0, iaCrm: 0 }, 1);
    expect(f).toMatchObject({ valor: 4000, iva: 0, total: 4000 });
  });

  it("la publicidad se alimenta de lo gastado en Meta y el tope va por mes", () => {
    const [f] = filasDeGastos([rubro({ tipo: "variable", fuente: "meta", tope_mensual_cents: 20000 })], { meta: 9748, iaCrm: 0 }, 2);
    expect(f).toMatchObject({ valor: 9748, iva: 1462, total: 11210, tope: 40000, enVivo: true });
  });

  it("Meta sin conectar cuenta 0 y la IA del CRM sale de lo gastado", () => {
    const fs = filasDeGastos(
      [rubro({ id: "m", fuente: "meta" }), rubro({ id: "i", fuente: "ia_crm", graba_iva: false })],
      { meta: null, iaCrm: 690 },
      1,
    );
    expect(fs.map((f) => f.valor)).toEqual([0, 690]);
    expect(sumar(fs)).toEqual({ valor: 690, iva: 0, total: 690 });
  });
});
