import { beforeEach, describe, expect, it, vi } from "vitest";

import { parseSocialMessage } from "@/lib/channels/social/parser";

/**
 * Ponta a ponta (parser → ingestão): o reel compartilhado por DM de 02/12/2026
 * agora vira uma LINHA em `messages`, com o texto legível que a IA lê e o link
 * que o time abre. Antes o parser devolvia `null` e nada era gravado.
 */

vi.mock("@/lib/channels/pos-entrada", () => ({ aplicarEfeitosPosEntrada: vi.fn(async () => {}) }));
vi.mock("@/lib/channels/marcar-conversa", () => ({ marcarConversaComMensagem: vi.fn(async () => {}) }));
vi.mock("@/lib/leads/atribuicao-de-anuncio", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/leads/atribuicao-de-anuncio")>()),
  estamparAtribuicaoDoContato: vi.fn(async () => {}),
}));
vi.mock("@/lib/plataformas-de-anuncio/google/atribuicao", () => ({
  extrairEEstamparAtribuicaoGoogle: vi.fn(async () => {}),
}));
vi.mock("@/lib/escalacao/atendimento-manual", () => ({
  pausarIaPorAtendimentoManual: vi.fn(async () => {}),
}));

let mensagensGravadas: Record<string, unknown>[] = [];

function chain(tabela: string, op: string): Record<string, unknown> {
  const proxy: Record<string, unknown> = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "maybeSingle" || prop === "single") {
          if (tabela === "contact_identities") return async () => ({ data: { contact_id: "ficha-1", contacts: { id: "ficha-1" } }, error: null });
          if (tabela === "conversations") return async () => ({ data: null, error: null });
          if (tabela === "contacts" && op === "select") return async () => ({ data: null, error: null });
          return async () => ({ data: { id: "msg-1" }, error: null });
        }
        if (prop === "then") return (ok: (v: unknown) => unknown) => ok({ data: [], error: null });
        return () => proxy;
      },
    },
  ) as Record<string, unknown>;
  return proxy;
}

const admin = {
  rpc: async (nome: string) => (nome === "fn_upsert_wa_conversation" ? { data: "conv-1", error: null } : { data: null, error: null }),
  from: (tabela: string) => ({
    select: () => chain(tabela, "select"),
    insert: (linha: Record<string, unknown>) => {
      if (tabela === "messages") mensagensGravadas.push(linha);
      return chain(tabela, "insert");
    },
    update: () => chain(tabela, "update"),
  }),
} as never;

const payloadDoReel = {
  event: "message.received",
  account: { id: "conta-1", platform: "instagram" },
  message: {
    id: "mid-reel",
    platformMessageId: "aWdfZAG1faXRlbToxOklHTWVzc2FnZA-reel",
    conversationId: "thread-1",
    platform: "instagram",
    direction: "incoming",
    text: null,
    sentAt: "2026-12-02T15:26:33.000Z",
    sender: { id: "17841400000000000", name: "Cliente" },
    attachments: [
      {
        type: "share",
        originalType: "ig_reel",
        payload: { reel_video_id: "18000000000000000", permalink: "https://www.instagram.com/reel/De_WXkjN8ev/" },
      },
    ],
  },
};

beforeEach(() => {
  mensagensGravadas = [];
});

describe("reel compartilhado por DM chega ao histórico", () => {
  it("grava a mensagem como texto legível com o link do reel", async () => {
    const social = parseSocialMessage(payloadDoReel, "conta-1", "instagram");
    expect(social).not.toBeNull();
    const { ingestZernioInbound } = await import("@/lib/channels/zernio/ingest");
    const r = await ingestZernioInbound(admin, {
      organizationId: "org-1",
      channelSessionId: "sess-1",
      payload: payloadDoReel,
      socialMessage: social!,
    });
    expect(r.status).toBe("ingested");
    expect(mensagensGravadas).toHaveLength(1);
    expect(mensagensGravadas[0]).toMatchObject({
      direction: "inbound",
      type: "text",
      body: "[Compartió un reel de Instagram: https://www.instagram.com/reel/De_WXkjN8ev/]",
    });
    expect(mensagensGravadas[0]).not.toHaveProperty("media_url");
  });
});
