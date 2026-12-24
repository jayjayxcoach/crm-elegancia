"use client";

/**
 * Corregir un cobro en Finanzas (Elegancia, 11-dic-2026): «es el mismo pago»,
 * «es otro pago», y editar método, monto, día del pago, país y comprobante.
 * Guarda por `PATCH /api/v1/elegancia/cobros/<id>` y recarga la pantalla.
 */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { METODOS, ORDEN_METODOS, type EstadoCobro, type Metodo } from "@/lib/elegancia/finanzas";

interface Props {
  id: string;
  estado: EstadoCobro;
  metodo: Metodo;
  usdCents: number;
  montoCents: number;
  moneda: string;
  pagadoAt: string;
  pais: string | null;
  comprobante: string | null;
  /** Mostrar los botones de «¿es el mismo pago?» */
  preguntaDuplicado?: boolean;
}

async function guardar(id: string, cambios: Record<string, unknown>): Promise<string | null> {
  const r = await fetch(`/api/v1/elegancia/cobros/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cambios),
  });
  if (r.ok) return null;
  const j = (await r.json().catch(() => null)) as { error?: { message?: string } } | null;
  return j?.error?.message ?? "No se pudo guardar";
}

/** «172.000» → 172000 · «49,50» → 49.5 · «49.5» → 49.5 (punto de miles solo si va en grupos de 3). */
function numero(t: string): number {
  const s = t.trim().replace(/\s/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replace(/\./g, "").replace(",", "."));
  return Number(s.replace(",", "."));
}

/** «2026-12-09T23:29:00Z» → «2026-12-09T18:29» (hora de Ecuador, para el campo de fecha). */
function aCampoLocal(iso: string): string {
  return new Date(new Date(iso).getTime() - 5 * 3600 * 1000).toISOString().slice(0, 16);
}

export function CorregirCobro(p: Props) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  const enviar = (cambios: Record<string, unknown>) =>
    empezar(async () => {
      setError(null);
      const e = await guardar(p.id, cambios);
      if (e) setError(e);
      else {
        setAbierto(false);
        router.refresh();
      }
    });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {p.preguntaDuplicado && (
          <>
            <button
              type="button"
              disabled={pendiente}
              onClick={() => enviar({ estado: "anulado", motivo: "Es el mismo pago que otro cobro (registrado dos veces)." })}
              className="rounded-full bg-error/10 px-3 py-1.5 text-xs font-semibold text-error disabled:opacity-50"
            >
              Es el mismo pago (no contar)
            </button>
            <button
              type="button"
              disabled={pendiente}
              onClick={() => enviar({ estado: "ok" })}
              className="rounded-full bg-[var(--color-success)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--color-success)] disabled:opacity-50"
            >
              Es otro pago (contar)
            </button>
          </>
        )}
        {!p.preguntaDuplicado && (p.estado === "anulado" || p.estado === "por_confirmar") && (
          <button
            type="button"
            disabled={pendiente}
            onClick={() => enviar({ estado: "ok" })}
            className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            Volver a contar
          </button>
        )}
        <button
          type="button"
          onClick={() => setAbierto((x) => !x)}
          className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold"
        >
          {abierto ? "Cerrar" : "Corregir"}
        </button>
      </div>

      {abierto && (
        <form
          className="grid grid-cols-2 gap-2 rounded-2xl border border-border p-3 text-xs md:grid-cols-3"
          onSubmit={(ev) => {
            ev.preventDefault();
            const f = new FormData(ev.currentTarget);
            const usd = Math.round(numero(String(f.get("usd"))) * 100);
            const monto = Math.round(numero(String(f.get("monto"))) * 100);
            const fecha = String(f.get("fecha"));
            enviar({
              metodo: f.get("metodo"),
              usd_cents: usd,
              monto_cents: monto,
              moneda: String(f.get("moneda")).toUpperCase(),
              pagado_at: new Date(`${fecha}:00-05:00`).toISOString(),
              pais: String(f.get("pais") || "") || null,
              comprobante: String(f.get("comprobante") || "") || null,
              ...(p.estado === "revisar" ? { estado: "ok" } : {}),
            });
          }}
        >
          <label className="flex flex-col gap-1">
            Método
            <select name="metodo" defaultValue={p.metodo} className="rounded-lg border border-border bg-surface px-2 py-1.5">
              {ORDEN_METODOS.map((m) => (
                <option key={m} value={m}>{METODOS[m].nombre}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Día y hora del pago (Ecuador)
            <input name="fecha" type="datetime-local" required defaultValue={aCampoLocal(p.pagadoAt)} className="rounded-lg border border-border bg-surface px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">
            Dólares cobrados
            <input name="usd" inputMode="decimal" required defaultValue={(p.usdCents / 100).toFixed(2)} className="rounded-lg border border-border bg-surface px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">
            Monto en su moneda
            <input name="monto" inputMode="decimal" required defaultValue={String(p.montoCents / 100)} className="rounded-lg border border-border bg-surface px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">
            Moneda
            <input name="moneda" maxLength={3} required defaultValue={p.moneda} className="rounded-lg border border-border bg-surface px-2 py-1.5 uppercase" />
          </label>
          <label className="flex flex-col gap-1">
            País
            <input name="pais" defaultValue={p.pais ?? ""} className="rounded-lg border border-border bg-surface px-2 py-1.5" />
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            Comprobante
            <input name="comprobante" defaultValue={p.comprobante ?? ""} className="rounded-lg border border-border bg-surface px-2 py-1.5" />
          </label>
          <div className="flex items-end">
            <button type="submit" disabled={pendiente} className="w-full rounded-full bg-accent px-3 py-2 font-semibold text-accent-foreground disabled:opacity-50">
              {pendiente ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </form>
      )}
      {error && <p className="text-xs text-error">{error}</p>}
    </div>
  );
}
