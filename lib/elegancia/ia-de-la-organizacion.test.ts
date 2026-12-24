import { describe, expect, it } from "vitest";
import { iaDeLaOrganizacion } from "./ia-de-la-organizacion";

describe("iaDeLaOrganizacion", () => {
  it("Invitaciones de Amor → Vale", () => {
    expect(iaDeLaOrganizacion("6f7cea7b-8afc-4323-a093-7db0f445c5c4")).toBe("Vale");
  });
  it("otras organizaciones o sin organización → null", () => {
    expect(iaDeLaOrganizacion("15fec47d-99e1-4026-bb2d-5ceacc2b2834")).toBeNull();
    expect(iaDeLaOrganizacion(null)).toBeNull();
  });
});
