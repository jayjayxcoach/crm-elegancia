/**
 * POST /api/v1/elegancia/retiros/[id]/comprobante — adjuntar el comprobante de la transferencia a
 * un retiro ya anotado (Elegancia, 14-dic-2026): el retiro se anota en el momento y la foto de la
 * transferencia llega después. multipart/form-data con `comprobante` (foto o PDF, hasta 10 MB).
 * Si ya tenía uno, se reemplaza. Solo gerente o administrador; el retiro se busca DENTRO de la
 * organización de la sesión.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { mfaEmDivida } from "@/lib/auth/server";
import { borrarComprobante, problemaDelComprobante, subirComprobante } from "@/lib/elegancia/retiros-servidor";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = await requireSupportWrite();
  if (denied) return denied;
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "elegancia_retiros" });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida()) return fail("mfa_required", "Confirma la verificación en dos pasos.", 403, { requestId });

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", "Retiro no encontrado", 404, { requestId });

  const form = await req.formData().catch(() => null);
  const archivo = form?.get("comprobante");
  const problema = problemaDelComprobante(archivo);
  if (problema) return fail("validation_failed", problema, 400, { requestId });

  const admin = createAdminClient();
  const { data: actual, error: errLeer } = await admin
    .from("elegancia_retiros")
    .select("id, comprobante_path")
    .eq("id", id)
    .eq("organization_id", auth.org.orgId)
    .maybeSingle();
  if (errLeer) return fail("internal_error", "No se pudo leer el retiro", 500, { requestId });
  if (!actual) return fail("not_found", "Retiro no encontrado", 404, { requestId });

  const ruta = await subirComprobante(admin, auth.org.orgId, archivo as File);
  if (!ruta) return fail("internal_error", "No se pudo guardar el comprobante", 500, { requestId });

  const { error } = await admin
    .from("elegancia_retiros")
    .update({ comprobante_path: ruta, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", auth.org.orgId);
  if (error) {
    await borrarComprobante(admin, ruta);
    return fail("internal_error", "No se pudo guardar el comprobante", 500, { requestId });
  }
  if (actual.comprobante_path) await borrarComprobante(admin, actual.comprobante_path);

  void audit({
    action: "elegancia.retiro_comprobante",
    actorUserId: auth.user.id,
    organizationId: auth.org.orgId,
    resourceType: "elegancia_retiro",
    resourceId: id,
    requestId,
    bypassedRls: true,
    metadata: { reemplazo: Boolean(actual.comprobante_path) },
  });
  return ok({ id }, { requestId });
}
