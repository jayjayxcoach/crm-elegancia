/**
 * Finanzas (Elegancia de Amor), 11-dic-2026 — pedido de Jay del 7-dic
 * (`cerebro/.../procesos/pendiente-finanzas-crm.md`, diagrama aprobado como plano).
 *
 * Las ventas salen de COBROS (`elegancia_cobros`: un pago = un recibo), no de
 * los negocios en Pagado: un pago con invitación + adicional es UN cobro aunque
 * cubra dos negocios, y un negocio con más valor del que se cobró no infla nada.
 * Todo aquí es puro (sin base) para poder probarlo.
 */

export type Metodo = "payphone" | "whop" | "nequi" | "transferencia_ec" | "paypal" | "sin_dato";
/** por_confirmar: llegó la captura pero el pago aún no se aprueba (el negocio no está en Pagado): no suma. */
export type EstadoCobro = "ok" | "revisar" | "por_confirmar" | "posible_duplicado" | "anulado";

/** Método de pago = quién tiene la plata (confirmado por Jay el 8-dic). */
export const METODOS: Record<Metodo, { nombre: string; titular: string; color: string }> = {
  transferencia_ec: { nombre: "Transferencia Ecuador", titular: "Santiago · Banco Guayaquil", color: "#3d8fdb" },
  nequi: { nombre: "Nequi Colombia", titular: "April Grueso · Nequi", color: "#d24f84" },
  payphone: { nombre: "Tarjeta por PayPhone", titular: "Cuenta PayPhone Business", color: "#7d6ee6" },
  whop: { nombre: "Tarjeta por Whop", titular: "Cuenta Whop · Invitaciones de Amor", color: "#e8743b" },
  paypal: { nombre: "PayPal", titular: "Cuenta PayPal", color: "#2e9e8f" },
  sin_dato: { nombre: "Sin método", titular: "Falta saber a qué cuenta llegó", color: "#8e948f" },
};
export const ORDEN_METODOS: Metodo[] = ["transferencia_ec", "nequi", "payphone", "whop", "paypal", "sin_dato"];

export function esMetodo(x: unknown): x is Metodo {
  return typeof x === "string" && x in METODOS;
}

/**
 * Comisión de la plataforma: PayPhone 2,82 USD en 49 → 5,755 % en proporción. Whop (enlace
 * internacional): 0,30 USD fijos + 3,61 %, que da los 2,43 en 59 del primer pago real (24-dic); es
 * solo el ESTIMADO, porque Whop informa la comisión exacta de cada pago por su aviso. El resto
 * llega completo. Igual que `fn_elegancia_comision` en la base.
 */
export function comisionDe(metodo: Metodo, usdCents: number): number {
  if (metodo === "payphone") return Math.round(usdCents * 0.05755);
  if (metodo === "whop") return usdCents > 0 ? Math.min(usdCents, 30 + Math.round(usdCents * 0.0361)) : 0;
  return 0;
}

/** Si el cobro cuenta en las ventas. Un posible duplicado no cuenta hasta que Jay diga que es otro pago. */
export function cuenta(estado: EstadoCobro): boolean {
  return estado === "ok" || estado === "revisar";
}

export interface Cobro {
  id: string;
  contact_id: string | null;
  /** nombre de la clienta (contacto) */
  clienta: string | null;
  /** mensaje del chat con la captura del pago: un cobro = una captura */
  captura_id: string | null;
  pagado_at: string;
  metodo: Metodo;
  monto_cents: number;
  moneda: string;
  usd_cents: number;
  comision_cents: number;
  pais: string | null;
  comprobante: string | null;
  nota: string | null;
  estado: EstadoCobro;
  motivo: string | null;
  partes: Array<{ lead_id: string; usd_cents: number; es_adicional: boolean; titulo: string | null; evento: string }>;
}

// ─── Filtros de Ventas: tipo de invitación y país (28-dic-2026, pedido de Jay) ─
/** Mismas etiquetas que `EVENTOS_ORDEN`; «otro» = primer año, revelación… y lo que no tenga etiqueta. */
export const TIPOS_DE_INVITACION: ReadonlyArray<{ tag: string; nombre: string; color: string }> = [
  { tag: "xv", nombre: "Quinceaños", color: "#e05d8c" },
  { tag: "boda", nombre: "Bodas", color: "#7d6ee6" },
  { tag: "bautizo", nombre: "Bautizos", color: "#3d8fdb" },
  { tag: "primera-comunion", nombre: "Primera comunión", color: "#c99a13" },
  { tag: "otro", nombre: "Otros eventos", color: "#8e948f" },
];
export const SIN_PAIS = "Sin país";

export interface FiltroDeVentas {
  evento: string | null;
  pais: string | null;
}

/** Lee ?evento= y ?pais= de la URL. Un tipo que no existe se ignora. */
export function leerFiltroDeVentas(p: { evento?: string; pais?: string }): FiltroDeVentas {
  return {
    evento: TIPOS_DE_INVITACION.some((t) => t.tag === p.evento) ? p.evento! : null,
    pais: typeof p.pais === "string" && p.pais.trim() ? p.pais.trim() : null,
  };
}

/** El tipo sale de la venta principal del pago (null si el pago todavía no está unido a una venta). */
export function eventoDelCobro(c: Pick<Cobro, "partes">): string | null {
  return (c.partes.find((p) => !p.es_adicional) ?? c.partes[0])?.evento ?? null;
}

/** Los dos filtros se suman: «Bodas» + «Colombia» = bodas de Colombia. Lo que no tiene dato cae en «Otros eventos» / «Sin país». */
export function pasaElFiltro(v: { evento: string | null; pais: string | null }, f: FiltroDeVentas): boolean {
  return (!f.evento || (v.evento ?? "otro") === f.evento) && (!f.pais || (v.pais ?? SIN_PAIS) === f.pais);
}

export function filtrarCobros(cobros: Cobro[], f: FiltroDeVentas): Cobro[] {
  return cobros.filter((c) => pasaElFiltro({ evento: eventoDelCobro(c), pais: c.pais }, f));
}

/**
 * Las opciones de cada filtro con sus pagos, ya aplicado el OTRO filtro (el número del botón es lo
 * que saldrá al tocarlo). Quinceaños y Bodas salen siempre; el resto, si tiene pagos o está elegido.
 */
export function opcionesDeFiltro(cobros: Cobro[], f: FiltroDeVentas) {
  const validos = cobros.filter((c) => cuenta(c.estado));
  const porTipo = agruparPor(filtrarCobros(validos, { evento: null, pais: f.pais }), (c) => eventoDelCobro(c) ?? "otro");
  const delTipo = agruparPor(filtrarCobros(validos, { evento: f.evento, pais: null }), (c) => c.pais ?? SIN_PAIS);
  const paises = new Set(validos.map((c) => c.pais ?? SIN_PAIS));
  if (f.pais) paises.add(f.pais);
  return {
    tipos: TIPOS_DE_INVITACION.map((t) => ({ ...t, pagos: porTipo.get(t.tag)?.length ?? 0 })).filter(
      (t) => t.tag === "xv" || t.tag === "boda" || t.pagos > 0 || t.tag === f.evento,
    ),
    paises: [...paises]
      .map((nombre) => ({ nombre, pagos: delTipo.get(nombre)?.length ?? 0 }))
      .sort((a, b) => b.pagos - a.pagos || a.nombre.localeCompare(b.nombre, "es")),
  };
}

// ─── Rango de fechas ─────────────────────────────────────────────────────────
// Los días se cuentan en hora de Ecuador (UTC−5, sin horario de verano): un pago
// del 9-dic a las 10 p. m. es del 9-dic aunque en UTC ya sea el 10.
const DESFASE_MS = -5 * 3600 * 1000;

/** AAAA-MM-DD del instante, en hora de Ecuador. */
export function diaLocal(iso: string): string {
  return new Date(new Date(iso).getTime() + DESFASE_MS).toISOString().slice(0, 10);
}
export function mesLocal(iso: string): string {
  return diaLocal(iso).slice(0, 7);
}

export type Atajo = "este_mes" | "mes_pasado" | "ultimos_3" | "este_ano" | "elegir";
export interface Rango {
  /** AAAA-MM, inclusive */
  desde: string;
  hasta: string;
  atajo: Atajo;
}

function sumarMeses(aaaamm: string, n: number): string {
  const [a, m] = aaaamm.split("-").map(Number);
  const d = new Date(Date.UTC(a!, m! - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Lee el rango de la URL (?rango=este_mes · ?desde=2026-10&hasta=2026-12). Lo que no se entiende = este mes. */
export function leerRango(p: { rango?: string; desde?: string; hasta?: string }, hoy = new Date()): Rango {
  const actual = mesLocal(hoy.toISOString());
  if (p.desde && p.hasta && RE_MES.test(p.desde) && RE_MES.test(p.hasta)) {
    const [d, h] = p.desde <= p.hasta ? [p.desde, p.hasta] : [p.hasta, p.desde];
    return { desde: d, hasta: h > actual ? actual : h, atajo: "elegir" };
  }
  switch (p.rango) {
    case "mes_pasado": {
      const m = sumarMeses(actual, -1);
      return { desde: m, hasta: m, atajo: "mes_pasado" };
    }
    case "ultimos_3":
      return { desde: sumarMeses(actual, -2), hasta: actual, atajo: "ultimos_3" };
    case "este_ano":
      return { desde: `${actual.slice(0, 4)}-01`, hasta: actual, atajo: "este_ano" };
    default:
      return { desde: actual, hasta: actual, atajo: "este_mes" };
  }
}

/** Los meses del rango, del más reciente al más antiguo. */
export function mesesDelRango(r: Rango): string[] {
  const out: string[] = [];
  for (let m = r.hasta; m >= r.desde && out.length < 60; m = sumarMeses(m, -1)) out.push(m);
  return out;
}

/** Límites en UTC del rango (para la consulta): del 1 del primer mes a fin del último, en hora de Ecuador. */
export function limitesUtc(r: Rango): { desde: string; hasta: string } {
  const ini = new Date(`${r.desde}-01T05:00:00Z`);
  const fin = new Date(`${sumarMeses(r.hasta, 1)}-01T05:00:00Z`);
  return { desde: ini.toISOString(), hasta: fin.toISOString() };
}

/** Primer y último día (AAAA-MM-DD) del rango, sin pasar de hoy: para Meta. */
export function diasDelRango(r: Rango, hoy = new Date()): { desde: string; hasta: string } {
  const [a, m] = r.hasta.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a!, m!, 0)).toISOString().slice(0, 10);
  const hoyLocal = diaLocal(hoy.toISOString());
  return { desde: `${r.desde}-01`, hasta: ultimo > hoyLocal ? hoyLocal : ultimo };
}

// ─── Totales ─────────────────────────────────────────────────────────────────
export interface Totales {
  bruto: number;
  comision: number;
  neto: number;
  ventas: number;
  principal: number;
  adicionales: number;
}

export function totales(cobros: Cobro[]): Totales {
  const t: Totales = { bruto: 0, comision: 0, neto: 0, ventas: 0, principal: 0, adicionales: 0 };
  for (const c of cobros) {
    if (!cuenta(c.estado)) continue;
    t.bruto += c.usd_cents;
    t.comision += c.comision_cents;
    t.ventas += 1;
    const adic = c.partes.filter((p) => p.es_adicional).reduce((a, p) => a + p.usd_cents, 0);
    t.adicionales += Math.min(adic, c.usd_cents);
  }
  t.neto = t.bruto - t.comision;
  t.principal = t.bruto - t.adicionales;
  return t;
}

export function agruparPor<T>(xs: T[], clave: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = clave(x);
    const l = m.get(k);
    if (l) l.push(x);
    else m.set(k, [x]);
  }
  return m;
}

/** Plata que entró por cuenta (método), para cuadrar con cada una. */
export function porMetodo(cobros: Cobro[]): Array<{ metodo: Metodo; bruto: number; neto: number; ventas: number }> {
  const g = agruparPor(cobros.filter((c) => cuenta(c.estado)), (c) => c.metodo);
  return ORDEN_METODOS.filter((m) => g.has(m)).map((m) => {
    const t = totales(g.get(m)!);
    return { metodo: m, bruto: t.bruto, neto: t.neto, ventas: t.ventas };
  });
}

export function porPais(cobros: Cobro[]): Array<{ pais: string; bruto: number; ventas: number }> {
  const g = agruparPor(cobros.filter((c) => cuenta(c.estado)), (c) => c.pais ?? "Sin país");
  return [...g.entries()]
    .map(([pais, cs]) => ({ pais, bruto: totales(cs).bruto, ventas: cs.length }))
    .sort((a, b) => b.bruto - a.bruto);
}

/** Crecimiento en % del último mes contra el anterior (null si el anterior es 0). */
export function crecimiento(actual: number, anterior: number): number | null {
  if (anterior <= 0) return null;
  return Math.round(((actual - anterior) / anterior) * 100);
}

/**
 * Proyección del año: lo vendido en los meses con ventas, en promedio, por los
 * meses que faltan del año. El mes en curso se proyecta a su ritmo diario.
 */
export function proyeccionDelAno(
  porMes: Map<string, number>,
  hoy = new Date(),
): { vendido: number; proyectado: number; promedioMensual: number } {
  const hoyLocal = diaLocal(hoy.toISOString());
  const ano = hoyLocal.slice(0, 4);
  const mesActual = hoyLocal.slice(0, 7);
  const dia = Number(hoyLocal.slice(8, 10));
  const [a, m] = mesActual.split("-").map(Number);
  const diasDelMes = new Date(Date.UTC(a!, m!, 0)).getUTCDate();
  let vendido = 0;
  const completos: number[] = [];
  for (const [mes, v] of porMes) {
    if (!mes.startsWith(ano)) continue;
    vendido += v;
    if (mes < mesActual && v > 0) completos.push(v);
  }
  const ritmoActual = ((porMes.get(mesActual) ?? 0) / Math.max(dia, 1)) * diasDelMes;
  const base = completos.length ? [...completos, ritmoActual] : [ritmoActual];
  const promedioMensual = Math.round(base.reduce((x, y) => x + y, 0) / base.length);
  const mesesQueFaltan = 12 - m!;
  const restoDelMes = Math.max(0, Math.round(ritmoActual) - (porMes.get(mesActual) ?? 0));
  return { vendido, proyectado: vendido + restoDelMes + promedioMensual * mesesQueFaltan, promedioMensual };
}

/** Fecha corta en español (hora de Ecuador): «9 dic, 10:29 p. m.». */
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export function fechaCorta(iso: string, conHora = true): string {
  const d = new Date(new Date(iso).getTime() + DESFASE_MS);
  const base = `${d.getUTCDate()} ${MESES_CORTOS[d.getUTCMonth()]}`;
  if (!conHora) return base;
  const h = d.getUTCHours();
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${base}, ${h % 12 || 12}:${mm} ${h < 12 ? "a. m." : "p. m."}`;
}

/** Monto en la moneda en que pagó: «172.000 COP» · «49,00 USD». */
export function montoOriginal(c: Pick<Cobro, "monto_cents" | "moneda">): string {
  const n = c.monto_cents / 100;
  if (c.moneda === "USD") return `${n.toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
  return `${Math.round(n).toLocaleString("es-EC")} ${c.moneda}`;
}
