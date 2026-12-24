"use client";

/**
 * Corregir un rubro de gasto en Finanzas › Gastos (Elegancia, 14-dic-2026): valor al mes, si graba
 * IVA y tope al mes. Guarda por `PATCH /api/v1/elegancia/gastos/<id>` y recarga la pantalla.
 */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

interface Props {
  id: string;
  /** El valor sale en vivo (Meta o IA del CRM): no se escribe a mano. */
  enVivo: boolean;
  variable: boolean;
  valorMensualCents: number;
  grabaIva: boolean;
  topeMensualCents: number | null;
}

/** «1.250,50» → 1250.5 · «49,5» → 49.5 · «49.5» → 49.5 */
function numero(t: string): number {
  const s = t.trim().replace(/\s/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, "").replace(",", "."));
  return Number(s.replace(",", "."));
}

export function EditarRubro(p: Props) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  const guardar = (cambios: Record<string, unknown>) =>
    empezar(async () => {
      setError(null);
      const r = await fetch(`/api/v1/elegancia/gastos/${p.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(cambios),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(j?.error?.message ?? "No se pudo guardar");
        return;
      }
      setAbierto(false);
      router.refresh();
    });

  if (!abierto) {
    return (
      <button type="button" onClick={() => setAbierto(true)} className="text-[11px] font-semibold text-accent">
        Editar
      </button>
    );
  }

  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-2 rounded-2xl border border-border p-3 text-xs"
      onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget);
        const cambios: Record<string, unknown> = { graba_iva: f.get("iva") === "on" };
        if (!p.enVivo) {
          const v = numero(String(f.get("valor")));
          if (!Number.isFinite(v) || v < 0) return setError("Escribe el valor en dólares");
          cambios.valor_mensual_cents = Math.round(v * 100);
        }
        if (p.variable) {
          const t = String(f.get("tope") ?? "").trim();
          if (t === "") cambios.tope_mensual_cents = null;
          else {
            const n = numero(t);
            if (!Number.isFinite(n) || n <= 0) return setError("El tope va en dólares, mayor que 0");
            cambios.tope_mensual_cents = Math.round(n * 100);
          }
        }
        guardar(cambios);
      }}
    >
      {!p.enVivo && (
        <label className="flex flex-col gap-1">
          Valor al mes (USD, sin IVA)
          <input name="valor" inputMode="decimal" required defaultValue={(p.valorMensualCents / 100).toFixed(2)} className="w-28 rounded-lg border border-border bg-surface px-2 py-1.5" />
        </label>
      )}
      {p.variable && (
        <label className="flex flex-col gap-1">
          Tope al mes (USD)
          <input name="tope" inputMode="decimal" defaultValue={p.topeMensualCents == null ? "" : (p.topeMensualCents / 100).toFixed(2)} placeholder="Sin tope" className="w-28 rounded-lg border border-border bg-surface px-2 py-1.5" />
        </label>
      )}
      <label className="flex items-center gap-1.5 py-1.5">
        <input name="iva" type="checkbox" defaultChecked={p.grabaIva} />
        Graba IVA (15 %)
      </label>
      <button type="submit" disabled={pendiente} className="rounded-full bg-accent px-3 py-1.5 font-semibold text-accent-foreground disabled:opacity-50">
        {pendiente ? "Guardando…" : "Guardar"}
      </button>
      <button type="button" onClick={() => setAbierto(false)} className="rounded-full border border-border px-3 py-1.5 font-semibold">
        Cancelar
      </button>
      {error && <p className="w-full text-error">{error}</p>}
    </form>
  );
}
