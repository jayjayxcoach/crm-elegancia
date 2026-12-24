/**
 * Ventas › Retirado (Elegancia, 14-dic-2026, pedido de Jay): por cuenta, lo que entró, lo que ya se
 * retiró y se reportó, y lo que FALTA REPORTAR. Abajo, cada retiro anotado. Toda la historia, sin
 * el filtro de fechas: lo que no se reportó en noviembre sigue faltando. Sin lecturas.
 */
import { Card } from "@/components/ui/card";
import { AdjuntarComprobante, AnularRetiro, RegistrarRetiro } from "@/components/elegancia/finanzas/RegistrarRetiro";
import { VerComprobante } from "@/components/elegancia/finanzas/VerComprobante";
import { dinero } from "@/lib/elegancia/datos";
import { METODOS, type Cobro } from "@/lib/elegancia/finanzas";
import { cuentasPorReportar, type Retiro } from "@/lib/elegancia/retiros";

function plata(cents: number, moneda: string): string {
  return dinero(cents, moneda, moneda === "USD" ? 2 : 0);
}

const DIA = new Intl.DateTimeFormat("es-EC", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });

export function Retirado({ cobros, retiros, comprobantes = {} }: { cobros: Cobro[]; retiros: Retiro[]; comprobantes?: Record<string, string> }) {
  const filas = cuentasPorReportar(cobros, retiros);
  const vivos = retiros.filter((r) => !r.anulado).sort((a, b) => b.retirado_at.localeCompare(a.retirado_at));

  return (
    <>
      <Card className="overflow-hidden p-0">
        <div className="px-3 pb-1 pt-3">
          <h2 className="text-[15px] font-semibold">Falta reportar</h2>
          <p className="text-xs text-text-muted">
            Lo que entró a cada cuenta (ya sin la comisión de PayPhone o de Whop) menos lo que se retiró y se reportó. Cuenta toda la historia, sin importar las
            fechas de arriba. Nequi va en pesos.
          </p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] font-semibold text-text-subtle">
              <th className="px-3 py-2.5 font-semibold">Cuenta</th>
              <th className="py-2.5 pr-3 text-right font-semibold">Entró</th>
              <th className="py-2.5 pr-3 text-right font-semibold">Retirado</th>
              <th className="py-2.5 pr-3 text-right font-semibold">Falta reportar</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={`${f.metodo}|${f.moneda}`} className="border-t border-border align-top">
                <td className="px-3 py-3">
                  <span className="flex items-center gap-2 font-semibold">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: METODOS[f.metodo].color }} />
                    {METODOS[f.metodo].titular.split(" · ")[0]}
                  </span>
                  <div className="pl-[18px] text-xs text-text-muted">
                    {f.pagos} {f.pagos === 1 ? "pago" : "pagos"} · {f.retiros} {f.retiros === 1 ? "retiro" : "retiros"}
                  </div>
                </td>
                <td className="whitespace-nowrap py-3 pr-3 text-right">{plata(f.entro, f.moneda)}</td>
                <td className="whitespace-nowrap py-3 pr-3 text-right text-text-muted">{plata(f.retirado, f.moneda)}</td>
                <td className={`whitespace-nowrap py-3 pr-3 text-right font-semibold ${f.falta < 0 ? "text-error" : ""}`}>
                  {plata(f.falta, f.moneda)}
                  {f.falta < 0 && <div className="text-[11px] font-normal">se retiró más de lo que entró</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold">Retiros anotados</h2>
            <p className="text-xs text-text-muted">Cada vez que se saca plata de una cuenta y se transfiere al jefe, se anota aquí con el comprobante de la transferencia.</p>
          </div>
          <RegistrarRetiro />
        </div>
        {vivos.length === 0 ? (
          <p className="py-3 text-sm text-text-muted">Todavía no hay retiros anotados.</p>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {vivos.map((r) => (
                <tr key={r.id} className="border-t border-border align-top">
                  <td className="py-2 pr-2">
                    <span className="flex items-center gap-2 font-semibold">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: METODOS[r.metodo].color }} />
                      {METODOS[r.metodo].titular.split(" · ")[0]}
                    </span>
                    <div className="text-xs text-text-muted first-letter:uppercase">
                      {DIA.format(new Date(`${r.retirado_at}T12:00:00Z`))}
                      {r.destino ? ` · a ${r.destino}` : ""}
                    </div>
                    {r.nota && <div className="text-[11px] text-text-subtle">{r.nota}</div>}
                  </td>
                  <td className="whitespace-nowrap py-2 text-right">
                    <span className="font-semibold">{plata(r.monto_cents, r.moneda)}</span>
                    {!r.comprobante_path && <div className="text-[11px] font-semibold text-error">Falta el comprobante</div>}
                    <div className="mt-1 flex flex-wrap items-center justify-end gap-2">
                      <AnularRetiro id={r.id} />
                      <AdjuntarComprobante id={r.id} tiene={Boolean(r.comprobante_path)} />
                      {r.comprobante_path && (
                        <VerComprobante
                          url={comprobantes[r.comprobante_path] ?? null}
                          titulo={`Retiro ${METODOS[r.metodo].titular.split(" · ")[0]} · ${plata(r.monto_cents, r.moneda)}`}
                          pdf={r.comprobante_path.endsWith(".pdf")}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
