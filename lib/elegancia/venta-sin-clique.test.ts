import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { atribuicaoPeloTelefone } from "./venta-sin-clique";

function adminFalso(conexao: unknown, contato: unknown): SupabaseClient {
  const tabela = (nome: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      maybeSingle: async () => ({
        data: nome === "ad_platform_connections" ? conexao : contato,
        error: null,
      }),
    };
    return q;
  };
  return { from: tabela } as unknown as SupabaseClient;
}

const ORG = "00000000-0000-0000-0000-000000000001";
const CONTATO = "00000000-0000-0000-0000-000000000002";

describe("atribuicaoPeloTelefone (Elegancia)", () => {
  it("con Meta conectada y teléfono real, sale sin clic y con el teléfono", async () => {
    const r = await atribuicaoPeloTelefone(
      adminFalso({ enabled: true, dataset_id: "123" }, { phone_number: "+57 316 821 0000" }),
      ORG,
      CONTATO,
    );
    expect(r).toEqual({ plataforma: "meta_ads", cliqueDeOrigem: "", telefone: "573168210000" });
  });

  it("sin conexión de Meta no hace nada", async () => {
    expect(
      await atribuicaoPeloTelefone(adminFalso(null, { phone_number: "573168210000" }), ORG, CONTATO),
    ).toBeNull();
  });

  it("con la conexión apagada no hace nada", async () => {
    expect(
      await atribuicaoPeloTelefone(
        adminFalso({ enabled: false, dataset_id: "123" }, { phone_number: "573168210000" }),
        ORG,
        CONTATO,
      ),
    ).toBeNull();
  });

  it("sin teléfono (Messenger) no hace nada", async () => {
    expect(
      await atribuicaoPeloTelefone(
        adminFalso({ enabled: true, dataset_id: "123" }, { phone_number: null }),
        ORG,
        CONTATO,
      ),
    ).toBeNull();
  });

  it("sin contacto no hace nada", async () => {
    expect(
      await atribuicaoPeloTelefone(adminFalso({ enabled: true, dataset_id: "1" }, null), ORG, null),
    ).toBeNull();
  });
});
