/**
 * Mídia ENVIADA por endereço público (elegancia, 8-dic-2026).
 *
 * O envio por `media_url` (API pública, MCP, a assistente da organização)
 * entrega ao canal um link `https://…` e grava só ele: não há cópia no
 * Storage, porque quem baixa o arquivo é o gateway, não o CRM. A rota de mídia
 * só sabia servir a cópia ou pedir os bytes ao canal, e o canal não guarda o
 * que nós mesmos mandamos — a bolha caía em "Mídia indisponível" (150 envios
 * em 60 dias só em Invitaciones: fotos do formulário, PDFs do catálogo,
 * vídeos do recorrido).
 *
 * O link já é público e foi aceito pela guarda anti-SSRF na hora do envio
 * (`url-de-midia-externa.ts`). A rota NÃO o baixa: devolve 302 e quem busca é
 * o navegador do atendente — o servidor não toca o endereço, então não há
 * superfície de SSRF nova. Mesmo assim a guarda de host privado roda aqui
 * também: uma linha antiga gravada antes da guarda não vira redirecionamento
 * para a rede interna.
 *
 * Só para o que SAIU pelo CRM. Recebido e "enviado pelo celular" têm o
 * `media_url` do canal (WAHA em `localhost`, CDN da Meta com credencial): esse
 * continua pelo caminho do adapter.
 */
import { assertSafeOutboundUrl } from "@/lib/automation/outbound-url";

export type LinhaDeMidiaEnviada = {
  direction?: string | null;
  sent_via?: string | null;
  media_url: string | null;
  media_storage_path: string | null;
};

export function linkPublicoDaMidiaEnviada(msg: LinhaDeMidiaEnviada): string | null {
  if (msg.media_storage_path || !msg.media_url) return null;
  if (msg.direction !== "outbound" || msg.sent_via === "external_device") return null;
  let url: URL;
  try {
    url = new URL(msg.media_url);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  try {
    assertSafeOutboundUrl(url.toString());
  } catch {
    return null;
  }
  return url.toString();
}
