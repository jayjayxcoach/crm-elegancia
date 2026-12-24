"use client";

/**
 * «Ver comprobante» (12-dic-2026): abre la captura del pago DENTRO del CRM, en una ventana
 * encima de la tabla. Antes era un enlace a /api/v1/messages/<id>/media en otra pestaña, y en
 * el celular esa pestaña no lleva la sesión: respondía {"error":"unauthenticated"}. Ahora la
 * imagen es un enlace firmado (vale 1 h, sin cookie), y «Abrir aparte» usa el mismo enlace.
 */
import { useEffect, useRef, useState } from "react";

export function VerComprobante({ url, titulo, pdf = false }: { url: string | null; titulo: string; pdf?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const dialogo = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    if (abierto && !d.open) d.showModal();
    if (!abierto && d.open) d.close();
  }, [abierto]);

  if (!url) return <span className="text-[11px] text-text-subtle">Sin captura</span>;

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="inline-flex min-h-8 items-center whitespace-nowrap rounded-full border border-accent/40 bg-accent/10 px-2 text-[10.5px] font-semibold leading-none text-accent max-[380px]:w-[74px] max-[380px]:justify-center max-[380px]:whitespace-normal max-[380px]:py-1 max-[380px]:text-center max-[380px]:leading-tight"
      >
        Ver comprobante
      </button>
      <dialog
        ref={dialogo}
        onClose={() => setAbierto(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setAbierto(false);
        }}
        className="m-auto max-h-[92dvh] w-[min(92vw,520px)] rounded-2xl border border-border bg-surface p-0 text-text backdrop:bg-black/70"
        aria-label={`Comprobante de ${titulo}`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
          <span className="truncate text-sm font-semibold">{titulo}</span>
          <button
            type="button"
            onClick={() => setAbierto(false)}
            className="min-h-9 rounded-full px-3 text-sm font-semibold text-text-muted"
            aria-label="Cerrar"
          >
            Cerrar
          </button>
        </div>
        {abierto && pdf && <iframe src={url} title={`Comprobante de ${titulo}`} className="block h-[70dvh] w-full" />}
        {abierto && !pdf && (
          // eslint-disable-next-line @next/next/no-img-element -- enlace firmado del Storage; next/image no aplica
          <img src={url} alt={`Captura del pago de ${titulo}`} className="block max-h-[78dvh] w-full object-contain" />
        )}
        <div className="px-4 py-2.5 text-right">
          <a href={url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-accent underline-offset-2 hover:underline">
            Abrir aparte
          </a>
        </div>
      </dialog>
    </>
  );
}
