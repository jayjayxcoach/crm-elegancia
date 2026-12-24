/**
 * Rubros de gasto de Finanzas › Gastos (Elegancia, 14-dic-2026, pedido de Jay): una tabla con los
 * gastos FIJOS y los VARIABLES, su valor, el IVA de los que lo graban y el total. Los variables
 * con `fuente` se alimentan solos con lo gastado (Meta en vivo, IA del CRM de llm_calls); los demás
 * llevan un valor al mes escrito a mano. Puro: sin lecturas, para poder probarlo.
 */

/** IVA de Ecuador desde abril de 2024. */
export const TASA_IVA = 0.15;

export type TipoRubro = "fijo" | "variable";
export type FuenteRubro = "meta" | "ia_crm";

export interface RubroDeGasto {
  id: string;
  nombre: string;
  tipo: TipoRubro;
  valor_mensual_cents: number;
  graba_iva: boolean;
  tope_mensual_cents: number | null;
  fuente: FuenteRubro | null;
  nota: string | null;
  orden: number;
}

export interface FilaDeGasto extends RubroDeGasto {
  /** Valor sin IVA en el rango elegido. */
  valor: number;
  iva: number;
  total: number;
  /** Tope del rango (tope al mes × meses), si tiene. */
  tope: number | null;
  /** El valor sale en vivo (Meta o IA del CRM) y no de un número escrito a mano. */
  enVivo: boolean;
}

export interface SumaDeGastos {
  valor: number;
  iva: number;
  total: number;
}

export function ivaDe(valorCents: number, graba: boolean): number {
  return graba ? Math.round(valorCents * TASA_IVA) : 0;
}

/**
 * Valor de cada rubro en el rango: con fuente, lo gastado de verdad; sin fuente, el valor al mes por
 * los meses del rango. `meta` es null cuando la cuenta de anuncios no está conectada.
 */
export function filasDeGastos(
  rubros: RubroDeGasto[],
  vivo: { meta: number | null; iaCrm: number },
  meses: number,
): FilaDeGasto[] {
  return rubros.map((r) => {
    const valor =
      r.fuente === "meta" ? (vivo.meta ?? 0) : r.fuente === "ia_crm" ? vivo.iaCrm : r.valor_mensual_cents * Math.max(1, meses);
    const iva = ivaDe(valor, r.graba_iva);
    return {
      ...r,
      valor,
      iva,
      total: valor + iva,
      tope: r.tope_mensual_cents == null ? null : r.tope_mensual_cents * Math.max(1, meses),
      enVivo: r.fuente !== null,
    };
  });
}

export function sumar(filas: Array<{ valor: number; iva: number; total: number }>): SumaDeGastos {
  return filas.reduce((a, f) => ({ valor: a.valor + f.valor, iva: a.iva + f.iva, total: a.total + f.total }), { valor: 0, iva: 0, total: 0 });
}
