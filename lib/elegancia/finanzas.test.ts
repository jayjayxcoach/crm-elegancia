import { describe, expect, it } from "vitest";

import {
  comisionDe,
  crecimiento,
  diaLocal,
  diasDelRango,
  filtrarCobros,
  leerFiltroDeVentas,
  leerRango,
  limitesUtc,
  mesesDelRango,
  montoOriginal,
  opcionesDeFiltro,
  porMetodo,
  proyeccionDelAno,
  totales,
  type Cobro,
} from "./finanzas";

function cobro(p: Partial<Cobro>): Cobro {
  return {
    id: "c", contact_id: "k", clienta: "Gloria", captura_id: "m", pagado_at: "2026-12-09T23:29:00Z", metodo: "nequi", monto_cents: 4900, moneda: "USD",
    usd_cents: 4900, comision_cents: 0, pais: "Colombia", comprobante: null, nota: null, estado: "ok", motivo: null,
    partes: [{ lead_id: "l", usd_cents: 4900, es_adicional: false, titulo: null, evento: "xv" }],
    ...p,
  };
}

describe("finanzas · cobros reales", () => {
  it("un pago con invitación + adicional es UNA venta, y su total es lo cobrado (caso Alba Luz)", () => {
    const t = totales([
      cobro({
        usd_cents: 9976,
        partes: [
          { lead_id: "p", usd_cents: 5031, es_adicional: false, titulo: null, evento: "xv" },
          { lead_id: "a", usd_cents: 4945, es_adicional: true, titulo: null, evento: "xv" },
        ],
      }),
    ]);
    expect(t).toMatchObject({ bruto: 9976, ventas: 1, adicionales: 4945, principal: 5031 });
  });

  it("un posible duplicado o un cobro anulado no suman (caso Gloria)", () => {
    const t = totales([cobro({ usd_cents: 4917 }), cobro({ id: "d", usd_cents: 4917, estado: "posible_duplicado" }), cobro({ id: "x", estado: "anulado" })]);
    expect(t.bruto).toBe(4917);
    expect(t.ventas).toBe(1);
  });

  it("'revisar' sí cuenta (le falta un dato, pero el pago entró)", () => {
    expect(totales([cobro({ estado: "revisar", metodo: "sin_dato" })]).bruto).toBe(4900);
  });

  it("comisión PayPhone: 2,82 en 49 y proporcional en otros montos; Nequi y transferencia 0", () => {
    expect(comisionDe("payphone", 4900)).toBe(282);
    expect(comisionDe("payphone", 8900)).toBe(512);
    expect(comisionDe("nequi", 4900)).toBe(0);
    expect(comisionDe("transferencia_ec", 8900)).toBe(0);
  });

  it("comisión Whop: estimado 0,30 + 3,61 % (2,43 en 59, el primer pago real), sin pasar del monto", () => {
    expect(comisionDe("whop", 5900)).toBe(243);
    expect(comisionDe("whop", 1000)).toBe(66);
    expect(comisionDe("whop", 0)).toBe(0);
    expect(comisionDe("whop", 10)).toBe(10);
  });

  it("neto = bruto − comisiones, y se parte por cuenta", () => {
    const cs = [cobro({ metodo: "payphone", comision_cents: 282 }), cobro({ id: "2", metodo: "transferencia_ec", usd_cents: 8900 })];
    expect(totales(cs)).toMatchObject({ bruto: 13800, comision: 282, neto: 13518 });
    expect(porMetodo(cs).map((m) => m.metodo)).toEqual(["transferencia_ec", "payphone"]);
  });
});

describe("finanzas · fechas en hora de Ecuador", () => {
  it("un pago del 9-dic a las 10:29 p. m. de Ecuador es del 9-dic aunque en UTC ya sea el 10", () => {
    expect(diaLocal("2026-12-10T03:29:00Z")).toBe("2026-12-09");
  });

  it("atajos del filtro", () => {
    const hoy = new Date("2026-12-11T15:00:00Z");
    expect(leerRango({}, hoy)).toMatchObject({ desde: "2026-12", hasta: "2026-12" });
    expect(leerRango({ rango: "mes_pasado" }, hoy)).toMatchObject({ desde: "2026-11", hasta: "2026-11" });
    expect(leerRango({ rango: "ultimos_3" }, hoy)).toMatchObject({ desde: "2026-10", hasta: "2026-12" });
    expect(leerRango({ rango: "este_ano" }, hoy)).toMatchObject({ desde: "2026-01", hasta: "2026-12" });
    expect(leerRango({ desde: "2026-12", hasta: "2026-09" }, hoy)).toMatchObject({ desde: "2026-09", hasta: "2026-12", atajo: "elegir" });
    expect(leerRango({ desde: "basura", hasta: "2026-12" }, hoy).atajo).toBe("este_mes");
  });

  it("meses y límites del rango", () => {
    const r = leerRango({ rango: "ultimos_3" }, new Date("2026-12-11T15:00:00Z"));
    expect(mesesDelRango(r)).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(limitesUtc(r)).toEqual({ desde: "2026-10-01T05:00:00.000Z", hasta: "2027-01-01T05:00:00.000Z" });
    expect(diasDelRango(r, new Date("2026-12-11T15:00:00Z"))).toEqual({ desde: "2026-10-01", hasta: "2026-12-11" });
  });
});

describe("finanzas · indicadores", () => {
  it("crecimiento contra el mes anterior", () => {
    expect(crecimiento(26600, 16530)).toBe(61);
    expect(crecimiento(100, 0)).toBeNull();
  });

  it("proyección: promedio de los meses con ventas por los meses que faltan", () => {
    const p = proyeccionDelAno(new Map([["2026-11", 10000], ["2026-12", 15500]]), new Date("2026-12-31T20:00:00Z"));
    expect(p.vendido).toBe(25500);
    expect(p.proyectado).toBe(25500); // diciembre: ya no faltan meses
  });

  it("monto en la moneda en que pagó", () => {
    expect(montoOriginal({ monto_cents: 17200000, moneda: "COP" })).toBe("172.000 COP");
  });
});

describe("finanzas · filtro por tipo de invitación y país", () => {
  const parte = (evento: string, es_adicional = false) => ({ lead_id: "l", usd_cents: 4900, es_adicional, titulo: null, evento });
  const cs = [
    cobro({ id: "1", pais: "Colombia", partes: [parte("xv")] }),
    cobro({ id: "2", pais: "Colombia", partes: [parte("boda")] }),
    cobro({ id: "3", pais: "Ecuador", partes: [parte("boda")] }),
    cobro({ id: "4", pais: null, partes: [parte("otro")] }),
    cobro({ id: "5", pais: "Ecuador", partes: [], estado: "anulado" }),
  ];
  const ids = (evento: string | null, pais: string | null) => filtrarCobros(cs.slice(0, 4), { evento, pais }).map((c) => c.id);

  it("cada filtro solo y los dos juntos", () => {
    expect(ids("boda", null)).toEqual(["2", "3"]);
    expect(ids(null, "Colombia")).toEqual(["1", "2"]);
    expect(ids("boda", "Colombia")).toEqual(["2"]);
    expect(ids(null, "Sin país")).toEqual(["4"]);
    expect(ids(null, null)).toHaveLength(4);
  });

  it("los números de los botones suman el total y respetan el otro filtro", () => {
    const o = opcionesDeFiltro(cs, { evento: null, pais: null });
    expect(o.tipos.map((t) => [t.tag, t.pagos])).toEqual([["xv", 1], ["boda", 2], ["otro", 1]]);
    expect(o.paises.map((p) => [p.nombre, p.pagos])).toEqual([["Colombia", 2], ["Ecuador", 1], ["Sin país", 1]]);
    expect(opcionesDeFiltro(cs, { evento: null, pais: "Ecuador" }).tipos.map((t) => [t.tag, t.pagos])).toEqual([["xv", 0], ["boda", 1]]);
  });

  it("un tipo inventado en la URL se ignora", () => {
    expect(leerFiltroDeVentas({ evento: "x", pais: " " })).toEqual({ evento: null, pais: null });
    expect(leerFiltroDeVentas({ evento: "boda", pais: "Panamá" })).toEqual({ evento: "boda", pais: "Panamá" });
  });
});
