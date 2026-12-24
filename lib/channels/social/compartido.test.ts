import { describe, expect, it } from "vitest";
import { parseSocialMessage } from "./parser";
import { corpoComAnexos, lerAnexosSociais } from "./compartido";

/**
 * Caso de 02/12/2026: a cliente compartilhou por DM um reel da própria conta
 * (instagram.com/reel/De_WXkjN8ev). O anexo não trazia `url` válida e o parser
 * devolvia `null` para a mensagem inteira — o CRM nunca soube que ela existiu.
 */
function dm(attachments: unknown, text: string | null = null, platform = "instagram") {
  return {
    event: "message.received",
    account: { id: "conta", platform },
    message: {
      id: "mid-1",
      platformMessageId: "aWdfZAG1faXRlbToxOklHTWVzc2FnZA",
      conversationId: "thread-1",
      platform,
      direction: "incoming",
      text,
      sentAt: "2026-12-02T15:26:33.000Z",
      sender: { id: "17841400000000000", name: "Cliente", username: "cliente" },
      attachments,
    },
    conversation: { participantId: "17841400000000000" },
  };
}
const ler = (payload: unknown, platform = "instagram") => parseSocialMessage(payload, "conta", platform);

describe("post ou reel compartilhado por DM", () => {
  it("reel compartilhado SEM url não derruba a mensagem e vira texto com o link", () => {
    const msg = ler(
      dm([
        {
          type: "share",
          originalType: "ig_reel",
          url: null,
          payload: {
            reel_video_id: "18000000000000000",
            title: "Invitación con sobre que se abre ✨",
            permalink: "https://www.instagram.com/reel/De_WXkjN8ev/",
          },
        },
      ]),
    );
    expect(msg).not.toBeNull();
    expect(msg?.direction).toBe("inbound");
    expect(msg?.attachments).toEqual([]);
    expect(msg?.text).toBe(
      '[Compartió un reel de Instagram: https://www.instagram.com/reel/De_WXkjN8ev/ — "Invitación con sobre que se abre ✨"]',
    );
  });

  it("forma crua da Meta (ig_reel com o vídeo em payload.url) grava o vídeo e avisa o que é", () => {
    const msg = ler(
      dm([
        {
          type: "ig_reel",
          payload: {
            reel_video_id: "18000000000000000",
            title: "Nuestro sobre",
            url: "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1&signature=x",
          },
        },
      ]),
    );
    expect(msg?.attachments).toEqual([
      { type: "video", url: "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1&signature=x" },
    ]);
    // O CDN expira e não abre fora: nunca é dado como "o link" da publicação.
    expect(msg?.text).toContain("[Compartió un reel de Instagram — \"Nuestro sobre\". El enlace no llegó");
    expect(msg?.text).toContain("abajo quedó una copia");
  });

  it("post compartilhado sem nada além do tipo ainda entra, legível", () => {
    const msg = ler(dm([{ type: "unsupported_type" }], "Quiero que el inicio sea así"));
    expect(msg?.text).toBe(
      "Quiero que el inicio sea así\n[Compartió una publicación de Instagram. El enlace no llegó: ábrela en la app de Instagram para verla]",
    );
    expect(msg?.attachments).toEqual([]);
  });

  it("story mencionada vira 'una historia'", () => {
    const msg = ler(
      dm([{ type: "share", originalType: "story_mention", payload: { link: "https://www.instagram.com/stories/x/1/" } }]),
    );
    expect(msg?.text).toBe("[Compartió una historia de Instagram: https://www.instagram.com/stories/x/1/]");
  });

  it("anexo estranho no meio de anexos bons não derruba os bons", () => {
    const msg = ler(
      dm([
        { type: "image", url: "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=2" },
        { type: "sticker" },
        "lixo",
        null,
      ]),
    );
    expect(msg?.attachments).toEqual([
      { type: "image", url: "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=2" },
    ]);
    expect(msg?.text).toBe("[Mandó un adjunto (sticker) que no se pudo abrir aquí: míralo en la app de Instagram]");
  });

  it("attachments nulo ou objeto solto não derruba a mensagem", () => {
    expect(ler(dm(null, "hola"))?.text).toBe("hola");
    expect(ler(dm({ type: "share", payload: { url: "https://www.instagram.com/p/ABC/" } }))?.text).toBe(
      "[Compartió una publicación de Instagram: https://www.instagram.com/p/ABC/]",
    );
  });
});

describe("o que já funcionava continua igual", () => {
  it("foto e vídeo comuns: só o anexo, sem linha extra no corpo", () => {
    const msg = ler(dm([{ type: "video", url: "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=3" }]));
    expect(msg?.text).toBeNull();
    expect(msg?.attachments).toEqual([
      { type: "video", url: "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=3" },
    ]);
  });

  it("link compartilhado no Facebook que já vem no texto não é repetido", () => {
    const msg = ler(
      dm(
        [
          {
            type: "share",
            url: "https://l.facebook.com/l.php?u=https%3A%2F%2Fyoutube.com%2Fwatch%3Fv%3DXYKAwCD0tkQ&h=AT0",
          },
        ],
        "https://youtube.com/watch?v=XYKAwCD0tkQ",
        "facebook",
      ),
      "facebook",
    );
    expect(msg?.text).toBe("https://youtube.com/watch?v=XYKAwCD0tkQ");
    expect(msg?.attachments).toHaveLength(1);
  });
});

describe("lerAnexosSociais e corpoComAnexos (puros)", () => {
  it("nunca lança, qualquer que seja a entrada", () => {
    for (const bruto of [undefined, null, 1, "x", [], [1, "a", {}], { payload: 5 }, [{ url: "javascript:alert(1)" }]]) {
      expect(() => lerAnexosSociais(bruto, "instagram", null)).not.toThrow();
    }
    expect(lerAnexosSociais([{ type: "file", url: "javascript:alert(1)" }], "instagram", null).attachments).toEqual([]);
  });
  it("corpo vazio continua nulo", () => {
    expect(corpoComAnexos(null, [])).toBeNull();
    expect(corpoComAnexos("", [])).toBeNull();
  });
});
