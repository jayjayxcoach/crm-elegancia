import { describe, expect, it } from "vitest";

import { linkPublicoDaMidiaEnviada } from "@/lib/messaging/media/link-publico-da-midia";

const FOTO = "https://eleganciadeamor.com/catalogo/confirmaciones/formulario.jpg";

function enviada(over: Record<string, unknown> = {}) {
  return {
    direction: "outbound",
    sent_via: "system",
    media_url: FOTO,
    media_storage_path: null,
    ...over,
  };
}

describe("linkPublicoDaMidiaEnviada", () => {
  it("foto enviada pelo CRM por link público: devolve o link", () => {
    expect(linkPublicoDaMidiaEnviada(enviada())).toBe(FOTO);
  });

  it("link do Drive (uc?export=download) também vale", () => {
    const drive = "https://drive.google.com/uc?export=download&id=abc";
    expect(linkPublicoDaMidiaEnviada(enviada({ media_url: drive }))).toBe(drive);
  });

  it("com cópia no Storage, a cópia manda (null)", () => {
    expect(linkPublicoDaMidiaEnviada(enviada({ media_storage_path: "org/conv/m.jpg" }))).toBeNull();
  });

  it("recebida: o media_url é do canal, não é público (null)", () => {
    expect(linkPublicoDaMidiaEnviada(enviada({ direction: "inbound", sent_via: "external_device" }))).toBeNull();
  });

  it("enviada pelo celular: o media_url é do canal (null)", () => {
    expect(linkPublicoDaMidiaEnviada(enviada({ sent_via: "external_device" }))).toBeNull();
  });

  it("http, host privado, localhost e credencial na URL: null", () => {
    for (const u of [
      "http://eleganciadeamor.com/a.jpg",
      "https://localhost:3000/api/files/a.jpg",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.5/a.jpg",
      "https://user:senha@eleganciadeamor.com/a.jpg",
      "javascript:alert(1)",
      "nao é url",
    ]) {
      expect(linkPublicoDaMidiaEnviada(enviada({ media_url: u })), u).toBeNull();
    }
  });
});
