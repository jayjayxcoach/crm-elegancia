/**
 * PATCH /api/v1/elegancia/cobros/[id] — corregir un cobro desde Finanzas
 * (Elegancia de Amor, 11-dic-2026).
 *
 * Para qué: el total de ventas sale de los cobros, así que quien cuadra las
 * cuentas tiene que poder decir «este adicional es el MISMO pago» (no cuenta),
 * «es otro pago» (cuenta), y arreglar método, monto, día del pago o país.
 *
 * Solo gerente o administrador (son números de dinero). El cobro se busca por
 * id DENTRO de la organización de la sesión: el service role nunca confía en el
 * body para la organización. Lo corregido queda `editado_a_mano` y el
 * disparador de los negocios ya no lo pisa.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { mfaEmDivida } from "@/lib/auth/server";
import { comisionDe, type Metodo } from "@/lib/elegancia/finanzas";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const cuerpoSchema = z
  .object({
    estado: z.enum(["ok", "revisar", "por_confirmar", "posible_duplicado", "anulado"]).optional(),
    motivo: z.string().trim().max(300).nullable().optional(),
    metodo: z.enum(["payphone", "whop", "nequi", "transferencia_ec", "paypal", "sin_dato"]).optional(),
    usd_cents: z.number().int().min(0).max(10_000_000).optional(),
    monto_cents: z.number().int().min(0).max(100_000_000_000).optional(),
    moneda: z.string().regex(/^[A-Z]{3}$/).optional(),
    comision_cents: z.number().int().min(0).max(10_000_000).optional(),
    pagado_at: z.string().datetime({ offset: true }).optional(),
    pais: z.string().trim().max(60).nullable().optional(),
    comprobante: z.string().trim().max(120).nullable().optional(),
    nota: z.string().trim().max(500).nullable().optional(),
  })
  .strict()
  .refine((c) => Object.keys(c).length > 0, { message: "Nada que cambiar" });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = await requireSupportWrite();
  if (denied) return denied;
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "elegancia_cobros" });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida()) return fail("mfa_required", "Confirma la verificación en dos pasos.", 403, { requestId });

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return fail("not_found", "Cobro no encontrado", 404, { requestId });

  const cuerpo = cuerpoSchema.safeParse(await req.json().catch(() => null));
  if (!cuerpo.success) {
    return fail("validation_failed", "Revisa los datos del cobro", 400, { requestId, details: cuerpo.error.flatten() });
  }

  const admin = createAdminClient();
  const { data: actual, error: errLeer } = await admin
    .from("elegancia_cobros")
    .select("id, metodo, usd_cents, estado")
    .eq("id", id)
    .eq("organization_id", auth.org.orgId)
    .maybeSingle();
  if (errLeer) return fail("internal_error", "No se pudo leer el cobro", 500, { requestId });
  if (!actual) return fail("not_found", "Cobro no encontrado", 404, { requestId });

  const c = cuerpo.data;
  const cambios: Record<string, unknown> = { ...c, editado_a_mano: true, updated_at: new Date().toISOString() };
  // La comisión sigue al método y al monto si no la escribieron a mano.
  if (c.comision_cents === undefined && (c.metodo !== undefined || c.usd_cents !== undefined)) {
    cambios.comision_cents = comisionDe((c.metodo ?? actual.metodo) as Metodo, c.usd_cents ?? Number(actual.usd_cents));
  }
  // Al confirmar el estado, el motivo viejo («¿es el mismo pago?») ya no aplica.
  if (c.estado && c.motivo === undefined) cambios.motivo = null;

  const { data, error } = await admin
    .from("elegancia_cobros")
    .update(cambios)
    .eq("id", id)
    .eq("organization_id", auth.org.orgId)
    .select("id, estado, metodo, usd_cents, comision_cents, pagado_at")
    .single();
  if (error || !data) return fail("internal_error", "No se pudo guardar el cobro", 500, { requestId });

  // Una sola venta en el cobro: su parte sigue al monto corregido.
  if (c.usd_cents !== undefined) {
    const { data: partes } = await admin
      .from("elegancia_cobro_ventas")
      .select("lead_id")
      .eq("cobro_id", id)
      .eq("organization_id", auth.org.orgId);
    if ((partes ?? []).length === 1) {
      await admin
        .from("elegancia_cobro_ventas")
        .update({ usd_cents: c.usd_cents })
        .eq("cobro_id", id)
        .eq("organization_id", auth.org.orgId);
    }
  }

  void audit({
    action: "elegancia.cobro_corregido",
    actorUserId: auth.user.id,
    organizationId: auth.org.orgId,
    resourceType: "elegancia_cobro",
    resourceId: id,
    requestId,
    bypassedRls: true,
    metadata: { campos: Object.keys(c), estado_antes: actual.estado, estado: data.estado },
  });
  return ok(data, { requestId });
}
