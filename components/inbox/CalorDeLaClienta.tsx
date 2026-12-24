"use client";
/**
 * 🔥 CALOR de la clienta en la Bandeja y el Embudo (pedido de Jay, 8-dic-2026).
 *
 * - `ChipDeCalor`: «🔥🔥🔥 Caliente» junto a la etapa. 3 = quiere pagar ya.
 * - `MenuDeCalor`: clic derecho en la fila → Jay pone el nivel a mano
 *   (🔥🔥🔥 / 🔥🔥 / 🔥 / sin fuego) o lo devuelve a «Automático» (lo decide Vale).
 *
 * Graba en las etiquetas del pedido principal (`lib/elegancia/calor.ts`) con
 * `tags_adicionar` / `tags_remover`, así no pisa las otras etiquetas.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { apiClient } from "@/lib/api/client";
import { cambioDeCalor, FUEGOS, nivelGuardado, calorAMano, type NivelDeCalor } from "@/lib/elegancia/calor";

const ESTILO: Record<1 | 2 | 3, string> = {
  1: "border-[#ff8a3d55] bg-[#ff8a3d1f] text-text",
  2: "border-[#f0601a88] bg-[#f0601a38] text-text",
  3: "border-transparent bg-gradient-to-r from-[#e8590c] to-[#e03131] text-white shadow-[0_0_8px_#e0313155]",
};

export function ChipDeCalor({ calor, aMano }: { calor?: number | null; aMano?: boolean }) {
  if (!calor || calor < 1 || calor > 3) return null;
  const n = calor as 1 | 2 | 3;
  return (
    <span
      data-testid="calor-de-la-clienta"
      data-calor={n}
      className={`inline-flex h-4 shrink-0 items-center gap-0.5 rounded-full border px-1.5 text-[10px] font-semibold leading-4 ${ESTILO[n]}`}
      title={`${n === 3 ? "Quiere pagar ya" : n === 2 ? "Le gusta y está metida" : "Interés real"}${aMano ? " · puesto a mano" : " · lo decide Vale"}`}
    >
      <span className="tracking-[-0.15em]">{FUEGOS[n]}</span>
      <span className="ml-0.5">Caliente</span>
    </span>
  );
}

const OPCIONES: { valor: string; texto: string }[] = [
  { valor: "3", texto: "🔥🔥🔥 Caliente · quiere pagar ya" },
  { valor: "2", texto: "🔥🔥 Caliente · le gusta y está metida" },
  { valor: "1", texto: "🔥 Caliente · interés real" },
  { valor: "0", texto: "Sin fuego" },
];

interface Props {
  leadId: string;
  tags: readonly string[];
  /** Dónde se hizo el clic derecho, relativo a la fila. `null` = cerrado. */
  posicion: { x: number; y: number } | null;
  onCerrar: () => void;
}

export function MenuDeCalor({ leadId, tags, posicion, onCerrar }: Props) {
  const qc = useQueryClient();
  const guardar = useMutation({
    mutationFn: (nivel: NivelDeCalor | null) => apiClient.patch(`/api/v1/leads/${leadId}`, cambioDeCalor(tags, nivel)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["board"] });
    },
  });
  const actual = calorAMano(tags) ? String(nivelGuardado(tags)) : "auto";

  return (
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <DropdownMenu open={posicion !== null} onOpenChange={(abierto) => !abierto && onCerrar()}>
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden
            className="pointer-events-none absolute h-px w-px"
            style={{ left: posicion?.x ?? 0, top: posicion?.y ?? 0 }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={2} onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenuLabel>Intención de compra</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={actual}
            onValueChange={(v) => {
              guardar.mutate(v === "auto" ? null : (Number(v) as NivelDeCalor));
              onCerrar();
            }}
          >
            {OPCIONES.map((o) => (
              <DropdownMenuRadioItem key={o.valor} value={o.valor} data-testid={`calor-opcion-${o.valor}`}>
                {o.texto}
              </DropdownMenuRadioItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuRadioItem value="auto" data-testid="calor-opcion-auto">
              Automático (lo decide Vale)
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
