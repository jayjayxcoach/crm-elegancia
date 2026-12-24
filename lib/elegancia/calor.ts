/**
 * 🔥 CALOR de una clienta: qué tan cerca está de comprar (pedido de Jay, 8-dic-2026).
 *
 * Reemplaza al «🔥 Lista» de sí/no. Va en las etiquetas del PEDIDO:
 *   - `caliente-1`, `caliente-2`, `caliente-3`: el nivel (uno solo a la vez).
 *     Lo pone el vigilante de Vale (Haiku) leyendo la conversación.
 *   - `caliente-a-mano`: Jay lo puso con clic derecho. El vigilante ya no lo toca
 *     y no se enfría solo; «Automático» quita esta marca y vuelve a decidir Vale.
 *
 * Se enfría solo (si no es a mano): 3 días sin que ella escriba → baja un
 * fueguito; 7 días → se apaga. Cuando vuelve a escribir, Vale lo recalcula.
 */

export const ETIQUETAS_DE_CALOR = ["caliente-1", "caliente-2", "caliente-3"] as const;
export const ETIQUETA_CALOR_A_MANO = "caliente-a-mano";

export type NivelDeCalor = 0 | 1 | 2 | 3;

const DIA = 24 * 60 * 60 * 1000;

/** El nivel guardado en las etiquetas (sin enfriar). */
export function nivelGuardado(tags: readonly string[] | null | undefined): NivelDeCalor {
  const t = tags ?? [];
  if (t.includes("caliente-3")) return 3;
  if (t.includes("caliente-2")) return 2;
  if (t.includes("caliente-1")) return 1;
  return 0;
}

export function calorAMano(tags: readonly string[] | null | undefined): boolean {
  return (tags ?? []).includes(ETIQUETA_CALOR_A_MANO);
}

/**
 * El nivel que se VE: el guardado, enfriado por los días sin que ella escriba
 * (salvo que Jay lo haya puesto a mano). Pedido cerrado = sin fuego.
 */
export function nivelVisible(
  pedido: { status: string | null; tags?: readonly string[] | null },
  ultimoMensajeDeElla: string | null | undefined,
  ahora: number = Date.now(),
): NivelDeCalor {
  if (pedido.status !== "open") return 0;
  const nivel = nivelGuardado(pedido.tags);
  if (nivel === 0 || calorAMano(pedido.tags)) return nivel;
  const ultimo = ultimoMensajeDeElla ? Date.parse(ultimoMensajeDeElla) : NaN;
  if (Number.isNaN(ultimo)) return nivel;
  const dias = (ahora - ultimo) / DIA;
  if (dias >= 7) return 0;
  if (dias >= 3) return (nivel - 1) as NivelDeCalor;
  return nivel;
}

export const FUEGOS: Record<NivelDeCalor, string> = { 0: "", 1: "🔥", 2: "🔥🔥", 3: "🔥🔥🔥" };

/** Etiquetas a sumar/quitar para dejar el pedido en `nivel` puesto a mano (`null` = automático). */
export function cambioDeCalor(
  tags: readonly string[] | null | undefined,
  nivel: NivelDeCalor | null,
): { tags_adicionar: string[]; tags_remover: string[] } {
  const actuales = new Set(tags ?? []);
  if (nivel === null) {
    return { tags_adicionar: [], tags_remover: actuales.has(ETIQUETA_CALOR_A_MANO) ? [ETIQUETA_CALOR_A_MANO] : [] };
  }
  const quiero = nivel > 0 ? `caliente-${nivel}` : null;
  const quitar = ETIQUETAS_DE_CALOR.filter((e) => e !== quiero && actuales.has(e)) as string[];
  if (actuales.has("lista-para-pagar")) quitar.push("lista-para-pagar");
  const sumar = [ETIQUETA_CALOR_A_MANO, ...(quiero ? [quiero] : [])].filter((e) => !actuales.has(e));
  return { tags_adicionar: sumar, tags_remover: quitar };
}
