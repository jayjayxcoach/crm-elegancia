/**
 * Retiros de las cuentas (Elegancia, 14-dic-2026, pedido de Jay): cada vez que alguien saca plata
 * de una cuenta y la reporta, queda anotado. Por cuenta: lo que entró (cobros que cuentan, menos la
 * comisión) − lo retirado = lo que FALTA REPORTAR. Cada cuenta en su moneda: Nequi en pesos,
 * las demás en dólares. Toda la historia, no el rango de fechas: una plata de noviembre que no se
 * reportó sigue faltando en diciembre. Puro: sin lecturas, para poder probarlo.
 */
import { cuenta, ORDEN_METODOS, type Cobro, type Metodo } from "@/lib/elegancia/finanzas";

export type CuentaDeRetiro = Exclude<Metodo, "sin_dato">;
export const CUENTAS_DE_RETIRO: CuentaDeRetiro[] = ["transferencia_ec", "nequi", "payphone", "whop", "paypal"];

/** La moneda en que se lleva cada cuenta. */
export const MONEDA_DE_CUENTA: Record<CuentaDeRetiro, string> = {
  transferencia_ec: "USD",
  nequi: "COP",
  payphone: "USD",
  whop: "USD",
  paypal: "USD",
};

export function esCuentaDeRetiro(x: unknown): x is CuentaDeRetiro {
  return typeof x === "string" && (CUENTAS_DE_RETIRO as string[]).includes(x);
}

export interface Retiro {
  id: string;
  metodo: CuentaDeRetiro;
  monto_cents: number;
  moneda: string;
  /** AAAA-MM-DD */
  retirado_at: string;
  nota: string | null;
  anulado: boolean;
  /** A dónde se transfirió (por defecto, la cuenta del jefe). */
  destino?: string | null;
  /** Ruta del comprobante en el Storage (`<organización>/retiros/…`). */
  comprobante_path?: string | null;
}

export interface CuentaPorReportar {
  metodo: CuentaDeRetiro;
  moneda: string;
  entro: number;
  retirado: number;
  falta: number;
  pagos: number;
  retiros: number;
}

/** Lo que llegó a la cuenta de un cobro, en la moneda del cobro, ya sin la comisión. */
export function netoEnSuMoneda(c: Cobro): number {
  if (c.moneda === "USD") return c.usd_cents - c.comision_cents;
  if (!c.comision_cents || !c.usd_cents) return c.monto_cents;
  return Math.round(c.monto_cents * (1 - c.comision_cents / c.usd_cents));
}

/**
 * Una fila por cuenta (y moneda) con plata o retiros. Las cuatro cuentas de siempre salen aunque
 * estén en 0, para que se vea que no falta nada.
 */
export function cuentasPorReportar(cobros: Cobro[], retiros: Retiro[]): CuentaPorReportar[] {
  const filas = new Map<string, CuentaPorReportar>();
  const fila = (metodo: CuentaDeRetiro, moneda: string) => {
    const k = `${metodo}|${moneda}`;
    let f = filas.get(k);
    if (!f) {
      f = { metodo, moneda, entro: 0, retirado: 0, falta: 0, pagos: 0, retiros: 0 };
      filas.set(k, f);
    }
    return f;
  };
  for (const m of ["transferencia_ec", "nequi", "payphone", "whop"] as CuentaDeRetiro[]) fila(m, MONEDA_DE_CUENTA[m]);
  for (const c of cobros) {
    if (!cuenta(c.estado) || !esCuentaDeRetiro(c.metodo)) continue;
    const f = fila(c.metodo, c.moneda);
    f.entro += netoEnSuMoneda(c);
    f.pagos += 1;
  }
  for (const r of retiros) {
    if (r.anulado) continue;
    const f = fila(r.metodo, r.moneda);
    f.retirado += r.monto_cents;
    f.retiros += 1;
  }
  return [...filas.values()]
    .map((f) => ({ ...f, falta: f.entro - f.retirado }))
    .sort((a, b) => ORDEN_METODOS.indexOf(a.metodo) - ORDEN_METODOS.indexOf(b.metodo) || a.moneda.localeCompare(b.moneda));
}
