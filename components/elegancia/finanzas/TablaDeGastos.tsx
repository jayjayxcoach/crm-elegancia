/**
 * Tabla de gastos de Finanzas › Gastos (Elegancia, 14-dic-2026, pedido de Jay): rubros FIJOS y
 * VARIABLES con su valor, el IVA de los que lo graban y el valor total, como la tabla de métodos de
 * pago de Ventas. Los variables en vivo (publicidad, IA del CRM) se alimentan de lo gastado y
 * muestran cuánto llevan de su tope. Sin lecturas: recibe todo hecho.
 */
import { Card } from "@/components/ui/card";
import { EditarRubro } from "@/components/elegancia/finanzas/EditarRubro";
import { usd } from "@/components/elegancia/finanzas/Ventas";
import { sumar, type FilaDeGasto } from "@/lib/elegancia/gastos-rubros";

function Grupo({ titulo, filas }: { titulo: string; filas: FilaDeGasto[] }) {
  const s = sumar(filas);
  return (
    <tbody>
      <tr className="border-t border-border bg-surface-elevated">
        <td className="px-3 py-2 font-semibold">{titulo}</td>
        <td className="whitespace-nowrap py-2 pr-3 text-right font-semibold">{usd(s.valor)}</td>
        <td className="whitespace-nowrap py-2 pr-3 text-right font-semibold">{usd(s.iva)}</td>
        <td className="whitespace-nowrap py-2 pr-3 text-right font-semibold">{usd(s.total)}</td>
      </tr>
      {filas.length === 0 && (
        <tr>
          <td colSpan={4} className="px-3 py-3 text-text-muted">
            Sin rubros.
          </td>
        </tr>
      )}
      {filas.map((f) => {
        const usado = f.tope ? Math.round((f.valor / f.tope) * 100) : null;
        return (
          <tr key={f.id} className="border-t border-border align-top">
            <td className="px-3 py-3">
              <div className="font-semibold">{f.nombre}</div>
              <div className="text-xs text-text-muted">
                {f.enVivo ? "Se alimenta de lo gastado" : f.tipo === "fijo" ? `${usd(f.valor_mensual_cents)} al mes` : `${usd(f.valor_mensual_cents)} al mes, estimado`}
                {!f.graba_iva && " · sin IVA"}
                {f.nota && ` · ${f.nota}`}
              </div>
              {f.tope != null && usado != null && (
                <div className="mt-1.5 max-w-xs">
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-elevated">
                    <div className={`h-full rounded-full ${usado > 100 ? "bg-error" : "bg-accent"}`} style={{ width: `${Math.min(100, usado)}%` }} />
                  </div>
                  <div className={`mt-0.5 text-[11px] ${usado > 100 ? "font-semibold text-error" : "text-text-muted"}`}>
                    Tope {usd(f.tope)} · va {usado} %{usado > 100 ? " · pasó el tope" : ` · quedan ${usd(f.tope - f.valor)}`}
                  </div>
                </div>
              )}
              <EditarRubro
                id={f.id}
                enVivo={f.enVivo}
                variable={f.tipo === "variable"}
                valorMensualCents={f.valor_mensual_cents}
                grabaIva={f.graba_iva}
                topeMensualCents={f.tope_mensual_cents}
              />
            </td>
            <td className="whitespace-nowrap py-3 pr-3 text-right">{usd(f.valor)}</td>
            <td className="whitespace-nowrap py-3 pr-3 text-right text-text-muted">{usd(f.iva)}</td>
            <td className="whitespace-nowrap py-3 pr-3 text-right font-semibold">{usd(f.total)}</td>
          </tr>
        );
      })}
    </tbody>
  );
}

export function TablaDeGastos({ filas, meses }: { filas: FilaDeGasto[]; meses: number }) {
  const fijos = filas.filter((f) => f.tipo === "fijo");
  const variables = filas.filter((f) => f.tipo === "variable");
  const t = sumar(filas);
  return (
    <Card className="overflow-hidden p-0">
      <div className="px-3 pb-1 pt-3">
        <h2 className="text-[15px] font-semibold">Gastos del negocio</h2>
        <p className="text-xs text-text-muted">
          Fijos: el mismo valor cada mes{meses > 1 ? ` (× ${meses} meses)` : ""}. Variables: la publicidad y la IA del CRM se alimentan de lo gastado; los
          demás van estimados. IVA 15 % en los que lo graban.
        </p>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] font-semibold text-text-subtle">
            <th className="px-3 py-2.5 font-semibold">Rubro</th>
            <th className="py-2.5 pr-3 text-right font-semibold">Valor</th>
            <th className="py-2.5 pr-3 text-right font-semibold">IVA</th>
            <th className="py-2.5 pr-3 text-right font-semibold">Valor total</th>
          </tr>
        </thead>
        <Grupo titulo="Gastos fijos" filas={fijos} />
        <Grupo titulo="Gastos variables" filas={variables} />
        <tfoot>
          <tr className="border-t-2 border-border font-semibold">
            <td className="px-3 py-3">Total</td>
            <td className="whitespace-nowrap py-3 pr-3 text-right">{usd(t.valor)}</td>
            <td className="whitespace-nowrap py-3 pr-3 text-right">{usd(t.iva)}</td>
            <td className="whitespace-nowrap py-3 pr-3 text-right">{usd(t.total)}</td>
          </tr>
        </tfoot>
      </table>
    </Card>
  );
}
