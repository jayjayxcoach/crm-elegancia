/**
 * DELETE /api/v1/elegancia/retiros/[id] — anular un retiro mal anotado (Elegancia, 14-dic-2026).
 * No se borra: queda `anulado` (deja rastro) y deja de restar. Solo gerente o administrador; el
 * retiro se busca DENTRO de la organización de la sesión.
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

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = await requireSupportWrite();
  if (denied) return denied;
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "elegancia_retiros" });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida()) return fail("mfa_required", "Confirma la verificación en dos pasos.", 403, { requestId });

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", "Retiro no encontrado", 404, { requestId });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("elegancia_retiros")
    .update({ anulado: true, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", auth.org.orgId)
    .select("id")
    .maybeSingle();
  if (error) return fail("internal_error", "No se pudo anular el retiro", 500, { requestId });
  if (!data) return fail("not_found", "Retiro no encontrado", 404, { requestId });

  void audit({
    action: "elegancia.retiro_anulado",
    actorUserId: auth.user.id,
    organizationId: auth.org.orgId,
    resourceType: "elegancia_retiro",
    resourceId: id,
    requestId,
    bypassedRls: true,
    metadata: {},
  });
  return ok(data, { requestId });
}
