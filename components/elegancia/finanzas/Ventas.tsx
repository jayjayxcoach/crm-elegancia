/**
 * Pestaña VENTAS de Finanzas (Elegancia). 12-dic-2026, pedido de Jay: una TABLA por día, una fila
 * por pago (hora, clienta, cuenta, monto y «Ver comprobante»), sin tarjetas grandes. Arriba los
 * tres números del rango y lo que hay que revisar; abajo la tabla. Sin lecturas: recibe todo hecho.
 */
import Link from "next/link";

import { Card } from "@/components/ui/card";
import { CorregirCobro } from "@/components/elegancia/finanzas/CorregirCobro";
import { Retirado } from "@/components/elegancia/finanzas/Retirado";
import { VerComprobante } from "@/components/elegancia/finanzas/VerComprobante";
import { dinero, EVENTOS_ORDEN, nombreDelMes } from "@/lib/elegancia/datos";
import {
  agruparPor,
  cuenta,
  diaLocal,
  eventoDelCobro,
  fechaCorta,
  filtrarCobros,
  mesLocal,
  METODOS,
  montoOriginal,
  opcionesDeFiltro,
  ORDEN_METODOS,
  pasaElFiltro,
  totales,
  type Cobro,
  type FiltroDeVentas,
  type Metodo,
} from "@/lib/elegancia/finanzas";
import { isoDelPais } from "@/lib/elegancia/pais-del-telefono";
import type { Retiro } from "@/lib/elegancia/retiros";

export type ParamsDeFinanzas = { tab?: string; rango?: string; desde?: string; hasta?: string; metodo?: string; vista?: string; evento?: string; pais?: string };

/** Dentro de Ventas (14-dic, pedido de Jay): «Resumen» (bruto, comisión, neto, por método de cobro y por cobrar) y «Por clienta» (la lista de pagos). */
export type VistaDeVentas = "resumen" | "clientas" | "retirado";
type Params = ParamsDeFinanzas;

export function usd(c: number) {
  return dinero(c, "USD", 2);
}

export function Kpi({ titulo, valor, detalle, tono }: { titulo: string; valor: string; detalle?: string; tono?: "bien" | "mal" }) {
  return (
    <Card className="p-4">
      <div className="text-[13px] text-text-muted">{titulo}</div>
      <div className={`mt-1 text-2xl font-semibold tracking-tight ${tono === "bien" ? "text-[var(--color-success)]" : tono === "mal" ? "text-error" : ""}`}>{valor}</div>
      {detalle && <div className="mt-1 text-xs text-text-muted">{detalle}</div>}
    </Card>
  );
}

/** Negocio en Pagado al que le falta dinero: sin ninguna captura, o con menos de lo que vale. */
export interface VentaPendiente {
  id: string;
  titulo: string;
  vale_cents: number;
  cobrado_cents: number;
  cerrado_at: string;
  evento: string | null;
  pais: string | null;
}

const HORA = new Intl.DateTimeFormat("es-EC", { timeZone: "America/Guayaquil", hour: "numeric", minute: "2-digit", hour12: true });
const DIA = new Intl.DateTimeFormat("es-EC", { timeZone: "America/Guayaquil", weekday: "long", day: "numeric", month: "long" });

/** Nombre corto de la cuenta, para que quepa en el celular. */
const CUENTA_CORTA: Record<Metodo, string> = {
  transferencia_ec: "Santiago",
  nequi: "Nequi April",
  payphone: "PayPhone",
  whop: "Whop",
  paypal: "PayPal",
  sin_dato: "Sin cuenta",
};

function clienta(c: Cobro): string {
  const p = c.partes.find((x) => !x.es_adicional) ?? c.partes[0];
  return c.clienta ?? (p?.titulo ?? "Sin nombre").replace(/^Adicional ·\s*/, "").split(" · ")[0] ?? "Sin nombre";
}

/** «XV de Niralys», «XV de … + pases», «Adicional: por familia»… lo que cubre el pago, corto. */
function queCubre(c: Cobro): string {
  const principal = c.partes.find((p) => !p.es_adicional);
  const adicionales = c.partes.filter((p) => p.es_adicional);
  const evento = (t: string | null) => (t ?? "").split(" · ").slice(1).join(" · ");
  const adic = (t: string | null) =>
    (t ?? "").split(" · ").slice(2).join(" · ").replace(/^\d+ USD:\s*/, "").replace(/\s*\(.*\)$/, "") || "adicional";
  if (principal && adicionales.length) return `${evento(principal.titulo)} + ${adicionales.map((a) => adic(a.titulo)).join(", ")}`;
  if (principal) return evento(principal.titulo);
  if (adicionales.length) return `Adicional: ${adicionales.map((a) => adic(a.titulo)).join(", ")}`;
  return EVENTOS_ORDEN.find((e) => e.tag === c.partes[0]?.evento)?.nombre ?? "";
}

function Etiqueta({ c }: { c: Cobro }) {
  const txt =
    c.estado === "anulado"
      ? "No cuenta"
      : c.estado === "posible_duplicado"
        ? "¿Mismo pago?"
        : c.estado === "por_confirmar"
          ? "Sin aprobar"
          : c.estado === "revisar"
            ? "Falta un dato"
            : null;
  if (!txt) return null;
  const malo = c.estado === "anulado" || c.estado === "posible_duplicado";
  return (
    <span className={`ml-1.5 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold ${malo ? "bg-error/10 text-error" : "bg-surface-elevated text-text-muted"}`}>
      {txt}
    </span>
  );
}

const chip = (activo: boolean) =>
  `flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-sm ${activo ? "bg-surface-elevated font-semibold" : "border border-border text-text-muted"}`;

/** Tipo de invitación y país (28-dic, pedido de Jay). Se combinan; tocar el elegido lo quita. */
function FiltrosDeVentas({ cobros, filtro, enlace }: { cobros: Cobro[]; filtro: FiltroDeVentas; enlace: (c: Partial<Params>) => string }) {
  const { tipos, paises } = opcionesDeFiltro(cobros, filtro);
  return (
    <Card className="flex flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar por tipo de invitación">
        <span className="w-full text-xs font-semibold text-text-muted sm:w-20">Invitación</span>
        <Link href={enlace({ evento: undefined })} aria-current={!filtro.evento ? "true" : undefined} className={chip(!filtro.evento)}>
          Todas
        </Link>
        {tipos.map((t) => {
          const activo = filtro.evento === t.tag;
          return (
            <Link key={t.tag} href={enlace({ evento: activo ? undefined : t.tag })} aria-current={activo ? "true" : undefined} className={chip(activo)}>
              <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
              {t.nombre} <span className="text-xs text-text-subtle">{t.pagos}</span>
            </Link>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar por país">
        <span className="w-full text-xs font-semibold text-text-muted sm:w-20">País</span>
        <Link href={enlace({ pais: undefined })} aria-current={!filtro.pais ? "true" : undefined} className={chip(!filtro.pais)}>
          Todos
        </Link>
        {paises.map((p) => {
          const activo = filtro.pais === p.nombre;
          const iso = isoDelPais(p.nombre);
          return (
            <Link key={p.nombre} href={enlace({ pais: activo ? undefined : p.nombre })} aria-current={activo ? "true" : undefined} className={chip(activo)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {iso && <img src={`/banderas/${iso}.svg`} alt="" className="h-3 w-4 rounded-[2px] object-cover" />}
              {p.nombre} <span className="text-xs text-text-subtle">{p.pagos}</span>
            </Link>
          );
        })}
      </div>
    </Card>
  );
}

export function Ventas({
  cobros: delRango,
  meses,
  filtro,
  filtroVentas,
  enlace,
  capturas,
  pendientes: todosLosPendientes = [],
  vista = "resumen",
  historia = [],
  retiros = [],
  comprobantesDeRetiros = {},
}: {
  vista?: VistaDeVentas;
  /** Todos los cobros (sin el filtro de fechas): para lo que falta reportar. */
  historia?: Cobro[];
  retiros?: Retiro[];
  /** ruta del comprobante de un retiro → enlace firmado */
  comprobantesDeRetiros?: Record<string, string>;
  cobros: Cobro[];
  meses: string[];
  filtro: Metodo | null;
  /** Tipo de invitación y país: valen para Resumen y Por clienta; Retirado va por cuenta y no se filtra. */
  filtroVentas: FiltroDeVentas;
  enlace: (c: Partial<Params>) => string;
  /** id del mensaje de la captura → enlace firmado */
  capturas: Record<string, string>;
  pendientes?: VentaPendiente[];
}) {
  const cobros = filtrarCobros(delRango, filtroVentas);
  const pendientes = todosLosPendientes.filter((p) => pasaElFiltro(p, filtroVentas));
  const visibles = (filtro ? cobros.filter((c) => c.metodo === filtro) : cobros)
    .slice()
    .sort((a, b) => b.pagado_at.localeCompare(a.pagado_at));
  const t = totales(visibles);
  // Un pago por revisar que aún no está unido a su venta no tiene tipo: se deja ver con cualquier tipo elegido.
  const porRevisar = delRango.filter((c) => pasaElFiltro({ evento: eventoDelCobro(c) ?? filtroVentas.evento, pais: c.pais }, filtroVentas));
  const revisar = porRevisar.filter((c) => c.estado === "posible_duplicado" || c.estado === "revisar" || c.estado === "por_confirmar");
  const metodosPresentes = ORDEN_METODOS.filter((m) => m === filtro || cobros.some((c) => c.metodo === m));
  // La tabla muestra solo lo que suma: lo anulado no aparece y lo dudoso queda arriba, en «Para revisar».
  const porMes = agruparPor(visibles.filter((c) => cuenta(c.estado)), (c) => mesLocal(c.pagado_at));
  const mesesConPagos = [...meses].reverse().filter((m) => (porMes.get(m) ?? []).length > 0);
  const sinCaptura = pendientes.filter((p) => p.cobrado_cents === 0);
  const saldos = pendientes.filter((p) => p.cobrado_cents > 0);
  const todo = totales(cobros);
  // Las cuatro cuentas de siempre salen aunque estén en 0; PayPal o «sin cuenta» solo si hubo pagos.
  const metodosDelResumen = ORDEN_METODOS.filter(
    (m) => m === "transferencia_ec" || m === "nequi" || m === "payphone" || m === "whop" || cobros.some((c) => c.metodo === m && cuenta(c.estado)),
  );

  return (
    <>
      <nav className="flex gap-2" aria-label="Vistas de Ventas">
        {(
          [
            ["resumen", "Resumen"],
            ["clientas", "Por clienta"],
            ["retirado", "Retirado"],
          ] as Array<[VistaDeVentas, string]>
        ).map(([v, txt]) => (
          <Link
            key={v}
            href={enlace({ vista: v, metodo: undefined })}
            aria-current={v === vista ? "page" : undefined}
            className={`rounded-full px-3 py-1.5 text-sm ${v === vista ? "bg-surface-elevated font-semibold" : "border border-border text-text-muted"}`}
          >
            {txt}
          </Link>
        ))}
      </nav>

      {vista !== "retirado" && <FiltrosDeVentas cobros={delRango} filtro={filtroVentas} enlace={enlace} />}

      {vista === "retirado" && <Retirado cobros={historia} retiros={retiros} comprobantes={comprobantesDeRetiros} />}

      {vista === "resumen" && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Kpi titulo="Entró (bruto)" valor={usd(todo.bruto)} detalle={`${todo.ventas} ${todo.ventas === 1 ? "pago" : "pagos"} con comprobante`} />
            <Kpi titulo="Comisiones" valor={`−${usd(todo.comision)}`} detalle="PayPhone se queda el 5,76 %; Whop, cerca del 3,6 % + 0,30 USD" />
            <Kpi titulo="Neto" valor={usd(todo.neto)} tono="bien" detalle="Lo que queda en las cuentas" />
          </div>

          <Card className="overflow-hidden p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] font-semibold text-text-subtle">
                  <th className="px-3 py-2.5 font-semibold">Método de pago</th>
                  <th className="py-2.5 pr-3 text-right font-semibold">Bruto</th>
                  <th className="py-2.5 pr-3 text-right font-semibold">Comisión</th>
                  <th className="py-2.5 pr-3 text-right font-semibold">Neto</th>
                </tr>
              </thead>
              <tbody>
                {metodosDelResumen.map((m) => {
                  const t = totales(cobros.filter((c) => c.metodo === m));
                  return (
                    <tr key={m} className="border-t border-border align-top">
                      <td className="px-3 py-3">
                        <span className="flex items-center gap-2 font-semibold">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: METODOS[m].color }} />
                          {METODOS[m].titular.split(" · ")[0]}
                        </span>
                        <div className="pl-[18px] text-xs text-text-muted">
                          {METODOS[m].nombre} · {t.ventas} {t.ventas === 1 ? "pago" : "pagos"}
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-3 pr-3 text-right">{usd(t.bruto)}</td>
                      <td className="whitespace-nowrap py-3 pr-3 text-right text-text-muted">{t.comision > 0 ? `−${usd(t.comision)}` : usd(0)}</td>
                      <td className="whitespace-nowrap py-3 pr-3 text-right font-semibold">{usd(t.neto)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border font-semibold">
                  <td className="px-3 py-3">Total</td>
                  <td className="whitespace-nowrap py-3 pr-3 text-right">{usd(todo.bruto)}</td>
                  <td className="whitespace-nowrap py-3 pr-3 text-right">{todo.comision > 0 ? `−${usd(todo.comision)}` : usd(0)}</td>
                  <td className="whitespace-nowrap py-3 pr-3 text-right">{usd(todo.neto)}</td>
                </tr>
              </tfoot>
            </table>
          </Card>
        </>
      )}

      {vista === "clientas" && (
      <div className="flex flex-wrap gap-2">
        <Link href={enlace({ metodo: undefined })} className={`rounded-full px-3 py-1.5 text-sm ${!filtro ? "bg-surface-elevated font-semibold" : "border border-border text-text-muted"}`}>
          Todas las cuentas
        </Link>
        {metodosPresentes.map((m) => (
          <Link
            key={m}
            href={enlace({ metodo: m })}
            className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm ${filtro === m ? "bg-surface-elevated font-semibold" : "border border-border text-text-muted"}`}
          >
            <span className="h-2 w-2 rounded-full" style={{ background: METODOS[m].color }} />
            {METODOS[m].titular.split(" · ")[0]}
          </Link>
        ))}
      </div>
      )}

      {vista === "resumen" && saldos.length > 0 && (
        <Card className="p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-semibold">Por cobrar</h2>
            <span className="font-semibold">{usd(saldos.reduce((a, v) => a + v.vale_cents - v.cobrado_cents, 0))}</span>
          </div>
          <p className="mb-2 text-xs text-text-muted">Clientas que pagaron una parte. Suma al total cuando llegue la captura del resto.</p>
          <table className="w-full text-sm">
            <tbody>
              {saldos.map((v) => (
                <tr key={v.id} className="border-t border-border align-top">
                  <td className="py-2 pr-2">
                    <Link href={`/app/leads/${v.id}`} className="font-semibold underline-offset-2 hover:underline">
                      {v.titulo.split(" · ")[0]}
                    </Link>
                    <div className="text-xs text-text-muted">
                      Vale {usd(v.vale_cents)} · pagó {usd(v.cobrado_cents)}
                    </div>
                  </td>
                  <td className="whitespace-nowrap py-2 text-right">
                    <span className="font-semibold">{usd(v.vale_cents - v.cobrado_cents)}</span>
                    <div className="text-xs text-text-muted">falta</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {vista === "clientas" && (revisar.length > 0 || sinCaptura.length > 0) && (
        <Card className="p-4">
          <h2 className="text-[15px] font-semibold">Para revisar</h2>
          <p className="mb-2 text-xs text-text-muted">Nada de esto suma al total hasta que se aclare, menos «Falta un dato»: ese dinero ya entró.</p>
          <table className="w-full text-sm">
            <tbody>
              {revisar.map((c) => (
                <tr key={c.id} className="border-t border-border align-top">
                  <td className="py-2 pr-2">
                    <span className="font-semibold">{clienta(c)}</span>
                    <Etiqueta c={c} />
                    <div className="text-xs text-text-muted">{c.motivo ?? ""}</div>
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs font-semibold text-accent">Corregir</summary>
                      <div className="mt-2">
                        <CorregirCobro
                          id={c.id}
                          estado={c.estado}
                          metodo={c.metodo}
                          usdCents={c.usd_cents}
                          montoCents={c.monto_cents}
                          moneda={c.moneda}
                          pagadoAt={c.pagado_at}
                          pais={c.pais}
                          comprobante={c.comprobante}
                          preguntaDuplicado={c.estado === "posible_duplicado"}
                        />
                      </div>
                    </details>
                  </td>
                  <td className="whitespace-nowrap py-2 pr-2 text-right">
                    {usd(c.usd_cents)}
                    <div className="text-xs text-text-muted">{fechaCorta(c.pagado_at)}</div>
                  </td>
                  <td className="py-2 text-right">
                    <VerComprobante url={c.captura_id ? (capturas[c.captura_id] ?? null) : null} titulo={clienta(c)} />
                  </td>
                </tr>
              ))}
              {sinCaptura.map((v) => (
                <tr key={v.id} className="border-t border-border align-top">
                  <td className="py-2 pr-2">
                    <Link href={`/app/leads/${v.id}`} className="font-semibold underline-offset-2 hover:underline">
                      {v.titulo}
                    </Link>
                    <span className="ml-1.5 whitespace-nowrap rounded bg-error/10 px-1.5 py-0.5 text-[10px] font-semibold text-error">En Pagado sin comprobante</span>
                    <div className="text-xs text-text-muted">Si el pago sí entró, que la clienta mande la captura por el chat.</div>
                  </td>
                  <td className="whitespace-nowrap py-2 pr-2 text-right text-text-muted">{usd(v.vale_cents)}</td>
                  <td className="py-2 text-right text-xs text-text-muted">{fechaCorta(v.cerrado_at, false)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {vista === "clientas" && (
      <Card className="overflow-hidden p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] font-semibold text-text-subtle">
              <th className="px-3 py-2.5 font-semibold">Clienta</th>
              <th className="py-2.5 pr-2 text-right font-semibold">Monto</th>
              <th className="py-2.5 pr-3 text-right font-semibold">
                <span className="sr-only">Comprobante</span>
              </th>
            </tr>
          </thead>
          {mesesConPagos.length === 0 && (
            <tbody>
              <tr>
                <td colSpan={3} className="px-3 py-6 text-center text-text-muted">
                  {filtroVentas.evento || filtroVentas.pais ? "Sin pagos con este filtro en estas fechas." : "Sin pagos en estas fechas."}
                </td>
              </tr>
            </tbody>
          )}
          {mesesConPagos.map((m) => {
            const delMes = porMes.get(m) ?? [];
            const porDia = agruparPor(delMes, (c) => diaLocal(c.pagado_at));
            return (
              <tbody key={m}>
                {mesesConPagos.length > 1 && (
                  <tr className="bg-surface-elevated">
                    <td className="px-3 py-2 font-semibold capitalize">
                      {nombreDelMes(m)}
                    </td>
                    <td colSpan={2} className="py-2 pr-3 text-right font-semibold">
                      {usd(totales(delMes).bruto)}
                    </td>
                  </tr>
                )}
                {[...porDia.entries()].map(([dia, cs]) => (
                  <DiaDePagos key={dia} cs={cs} capturas={capturas} />
                ))}
              </tbody>
            );
          })}
          <tfoot>
            <tr className="border-t-2 border-border font-semibold">
              <td className="px-3 py-3">
                Total · {t.ventas} {t.ventas === 1 ? "pago" : "pagos"}
              </td>
              <td colSpan={2} className="py-3 pr-3 text-right">
                {usd(t.bruto)}
              </td>
            </tr>
          </tfoot>
        </table>
      </Card>
      )}
    </>
  );
}

function DiaDePagos({ cs, capturas }: { cs: Cobro[]; capturas: Record<string, string> }) {
  return (
    <>
      <tr className="border-t border-border">
        <td className="px-3 pb-1 pt-3 text-xs font-semibold text-text-muted first-letter:uppercase">
          {DIA.format(new Date(cs[0]!.pagado_at))}
        </td>
        <td colSpan={2} className="pb-1 pr-3 pt-3 text-right text-xs font-semibold text-text-muted">
          {usd(totales(cs).bruto)}
        </td>
      </tr>
      {cs.map((c) => {
        const m = METODOS[c.metodo] ?? METODOS.sin_dato;
        const noCuenta = !cuenta(c.estado);
        const cubre = queCubre(c);
        return (
          <tr key={c.id} className={`align-top ${noCuenta ? "text-text-subtle" : ""}`}>
            <td className="py-2 pl-3 pr-1.5">
              <span className="font-semibold">{clienta(c)}</span>
              <Etiqueta c={c} />
              <div className="flex items-center gap-1.5 text-xs text-text-muted">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: m.color }} />
                <span>
                  {HORA.format(new Date(c.pagado_at))} · {CUENTA_CORTA[c.metodo]}
                </span>
              </div>
              {cubre && <div className="line-clamp-1 text-[11px] text-text-subtle">{cubre}</div>}
            </td>
            <td className="whitespace-nowrap py-2 pr-1.5 text-right">
              <span className={noCuenta ? "line-through" : "font-semibold"}>{usd(c.usd_cents)}</span>
              {c.moneda !== "USD" && <div className="text-[11px] text-text-muted">{montoOriginal(c)}</div>}
            </td>
            <td className="w-0 py-2 pr-2 text-right">
              <VerComprobante url={c.captura_id ? (capturas[c.captura_id] ?? null) : null} titulo={`${clienta(c)} · ${usd(c.usd_cents)}`} />
            </td>
          </tr>
        );
      })}
    </>
  );
}
