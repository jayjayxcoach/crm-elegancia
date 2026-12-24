/**
 * PATCH /api/v1/elegancia/gastos/[id] — corregir un rubro de gasto desde Finanzas › Gastos
 * (Elegancia de Amor, 14-dic-2026): su valor al mes, si graba IVA y su tope.
 *
 * Solo gerente o administrador (son números de dinero). El rubro se busca por id DENTRO de la
 * organización de la sesión: el service role nunca confía en el body para la organización.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { mfaEmDivida } from "@/lib/auth/server";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const cuerpoSchema = z
  .object({
    valor_mensual_cents: z.number().int().min(0).max(10_000_000).optional(),
    graba_iva: z.boolean().optional(),
    tope_mensual_cents: z.number().int().min(1).max(10_000_000).nullable().optional(),
  })
  .strict()
  .refine((c) => Object.keys(c).length > 0, { message: "Nada que cambiar" });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = await requireSupportWrite();
  if (denied) return denied;
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "elegancia_gastos_rubros" });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida()) return fail("mfa_required", "Confirma la verificación en dos pasos.", 403, { requestId });

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", "Rubro no encontrado", 404, { requestId });

  const cuerpo = cuerpoSchema.safeParse(await req.json().catch(() => null));
  if (!cuerpo.success) {
    return fail("validation_failed", "Revisa los datos del gasto", 400, { requestId, details: cuerpo.error.flatten() });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("elegancia_gastos_rubros")
    .update({ ...cuerpo.data, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", auth.org.orgId)
    .select("id, nombre, valor_mensual_cents, graba_iva, tope_mensual_cents")
    .maybeSingle();
  if (error) return fail("internal_error", "No se pudo guardar el gasto", 500, { requestId });
  if (!data) return fail("not_found", "Rubro no encontrado", 404, { requestId });

  void audit({
    action: "elegancia.gasto_corregido",
    actorUserId: auth.user.id,
    organizationId: auth.org.orgId,
    resourceType: "elegancia_gasto_rubro",
    resourceId: id,
    requestId,
    bypassedRls: true,
    metadata: { campos: Object.keys(cuerpo.data) },
  });
  return ok(data, { requestId });
}
