/**
 * Elegancia: la venta que no trae el clic del anuncio también llega a Meta.
 *
 * El CRM solo reportaba la compra cuando el contacto tenía `ad_source_id`
 * (ctwa_clid). Las clientas que escriben por WhatsApp sin pasar por el botón del
 * anuncio (o cuyo clic WAHA no capturó) quedaban fuera: Meta nunca se enteraba
 * de esa venta y no podía aprender de ella.
 *
 * Aquí, si la organización TIENE la conexión directa de Meta activa y el
 * contacto tiene teléfono, la compra sale igual por el camino que el transporte
 * ya conoce para "sin clic": `action_source: system_generated` + teléfono en
 * hash. Meta la casa con la persona si la reconoce; si no, la guarda como
 * compra sin atribuir. El `event_id` sigue siendo `<negocio>:Purchase`, así que
 * no se duplica.
 *
 * Solo para la compra (no eventos de etapa) y solo con conexión directa: una
 * organización sin Meta conectada no ve filas nuevas en el libro-razón.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { AtribuicaoParaEnvio } from "@/lib/conversoes/leitura-da-atribuicao";

export async function atribuicaoPeloTelefone(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string | null,
): Promise<AtribuicaoParaEnvio | null> {
  if (!contactId) return null;

  const { data: conexao, error: erroConexao } = await admin
    .from("ad_platform_connections")
    .select("enabled, dataset_id")
    .eq("organization_id", organizationId)
    .eq("platform", "meta_ads")
    .maybeSingle();
  if (erroConexao) throw new Error("Não foi possível ler a conexão da Meta.");
  const c = conexao as { enabled: boolean; dataset_id: string | null } | null;
  if (!c || !c.enabled || !c.dataset_id) return null;

  const { data, error } = await admin
    .from("contacts")
    .select("phone_number")
    .eq("id", contactId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) throw new Error("Não foi possível ler o telefone do contato.");
  const bruto = (data as { phone_number: string | null } | null)?.phone_number ?? null;
  const telefone = bruto ? bruto.replace(/\D/g, "") : "";
  // Un teléfono real (código de país + número). Los ids internos de WhatsApp
  // (@lid) no se guardan aquí, pero por si acaso: menos de 8 dígitos no vale.
  if (telefone.length < 8 || telefone.length > 15) return null;

  return { plataforma: "meta_ads", cliqueDeOrigem: "", telefone };
}
