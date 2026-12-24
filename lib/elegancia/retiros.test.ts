import { describe, expect, it } from "vitest";

import type { Cobro } from "./finanzas";
import { cuentasPorReportar, netoEnSuMoneda, type Retiro } from "./retiros";

function cobro(p: Partial<Cobro>): Cobro {
  return {
    id: "c", contact_id: "k", clienta: "Gloria", captura_id: "m", pagado_at: "2026-12-09T23:29:00Z", metodo: "nequi", monto_cents: 17200000, moneda: "COP",
    usd_cents: 4917, comision_cents: 0, pais: "Colombia", comprobante: null, nota: null, estado: "ok", motivo: null, partes: [],
    ...p,
  };
}
function retiro(p: Partial<Retiro>): Retiro {
  return { id: "r", metodo: "nequi", monto_cents: 10000000, moneda: "COP", retirado_at: "2026-12-10", nota: null, anulado: false, ...p };
}

describe("finanzas · retiros y lo que falta reportar", () => {
  it("Nequi se lleva en pesos: entró − retirado = falta reportar", () => {
    const [, nequi] = cuentasPorReportar([cobro({}), cobro({ id: "d", monto_cents: 34900000 })], [retiro({})]);
    expect(nequi).toMatchObject({ metodo: "nequi", moneda: "COP", entro: 52100000, retirado: 10000000, falta: 42100000, pagos: 2, retiros: 1 });
  });

  it("PayPhone cuenta lo que llega a la cuenta (sin la comisión), en dólares", () => {
    expect(netoEnSuMoneda(cobro({ metodo: "payphone", moneda: "USD", monto_cents: 4900, usd_cents: 4900, comision_cents: 282 }))).toBe(4618);
    const fs = cuentasPorReportar([cobro({ metodo: "payphone", moneda: "USD", monto_cents: 4900, usd_cents: 4900, comision_cents: 282 })], []);
    expect(fs.find((f) => f.metodo === "payphone")).toMatchObject({ entro: 4618, falta: 4618 });
  });

  it("Whop cuenta lo que llega a la cuenta y se puede retirar, en dólares", () => {
    const c = cobro({ metodo: "whop", moneda: "USD", monto_cents: 5900, usd_cents: 5900, comision_cents: 243 });
    const fs = cuentasPorReportar([c], [retiro({ metodo: "whop", moneda: "USD", monto_cents: 5000 })]);
    expect(fs.find((f) => f.metodo === "whop")).toMatchObject({ moneda: "USD", entro: 5657, retirado: 5000, falta: 657 });
  });

  it("un retiro anulado y un cobro que no cuenta no restan ni suman", () => {
    const [, nequi] = cuentasPorReportar([cobro({ estado: "anulado" })], [retiro({ anulado: true })]);
    expect(nequi).toMatchObject({ entro: 0, retirado: 0, falta: 0 });
  });

  it("las cuatro cuentas de siempre salen aunque estén en 0", () => {
    expect(cuentasPorReportar([], []).map((f) => f.metodo)).toEqual(["transferencia_ec", "nequi", "payphone", "whop"]);
  });
});
