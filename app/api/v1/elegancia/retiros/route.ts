/**
 * POST /api/v1/elegancia/retiros — anotar un retiro de una cuenta (Elegancia de Amor, 14-dic-2026).
 *
 * Cada vez que alguien saca plata de una cuenta (Nequi, Santiago, PayPhone, Whop) y la transfiere al
 * jefe, se anota CON el comprobante de esa transferencia (obligatorio: «para que no haya
 * problemas»), para que Finanzas diga cuánto falta reportar. Llega como multipart/form-data:
 * metodo, monto_cents, retirado_at, nota, destino y `comprobante` (imagen o PDF, hasta 10 MB).
 * La moneda la pone el servidor según la cuenta (Nequi en pesos, las demás en dólares). Solo
 * gerente o administrador. La organización sale de la sesión, nunca del body; el archivo se guarda
 * en el bucket privado bajo `<organización>/retiros/`.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { mfaEmDivida } from "@/lib/auth/server";
import { CUENTAS_DE_RETIRO, MONEDA_DE_CUENTA } from "@/lib/elegancia/retiros";
import { borrarComprobante, problemaDelComprobante, subirComprobante } from "@/lib/elegancia/retiros-servidor";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const camposSchema = z.object({
  metodo: z.enum(CUENTAS_DE_RETIRO as [string, ...string[]]),
  monto_cents: z.coerce.number().int().min(1).max(100_000_000_000),
  retirado_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  nota: z.string().trim().max(300).optional(),
  destino: z.string().trim().min(1).max(80).optional(),
});

export async function POST(req: NextRequest): Promise<Response> {
  const denied = await requireSupportWrite();
  if (denied) return denied;
  const requestId = randomUUID();
  const auth = await requireRole("manager", { requestId, resource: "elegancia_retiros" });
  if (!auth.ok) return auth.response;
  if (await mfaEmDivida()) return fail("mfa_required", "Confirma la verificación en dos pasos.", 403, { requestId });

  const form = await req.formData().catch(() => null);
  if (!form) return fail("validation_failed", "Revisa los datos del retiro", 400, { requestId });
  const campos = camposSchema.safeParse({
    metodo: form.get("metodo"),
    monto_cents: form.get("monto_cents"),
    retirado_at: form.get("retirado_at"),
    nota: form.get("nota") ?? undefined,
    destino: form.get("destino") ?? undefined,
  });
  if (!campos.success) {
    return fail("validation_failed", "Revisa los datos del retiro", 400, { requestId, details: campos.error.flatten() });
  }
  const archivo = form.get("comprobante");
  const problema = problemaDelComprobante(archivo);
  if (problema) return fail("validation_failed", problema, 400, { requestId });

  const c = campos.data;
  const admin = createAdminClient();
  const ruta = await subirComprobante(admin, auth.org.orgId, archivo as File);
  if (!ruta) return fail("internal_error", "No se pudo guardar el comprobante", 500, { requestId });

  const { data, error } = await admin
    .from("elegancia_retiros")
    .insert({
      organization_id: auth.org.orgId,
      metodo: c.metodo,
      monto_cents: c.monto_cents,
      moneda: MONEDA_DE_CUENTA[c.metodo as keyof typeof MONEDA_DE_CUENTA],
      retirado_at: c.retirado_at,
      nota: c.nota || null,
      destino: c.destino || "Cuenta del jefe",
      comprobante_path: ruta,
      registrado_por: auth.user.id,
    })
    .select("id, metodo, monto_cents, moneda, retirado_at")
    .single();
  if (error || !data) {
    await borrarComprobante(admin, ruta);
    return fail("internal_error", "No se pudo guardar el retiro", 500, { requestId });
  }

  void audit({
    action: "elegancia.retiro_registrado",
    actorUserId: auth.user.id,
    organizationId: auth.org.orgId,
    resourceType: "elegancia_retiro",
    resourceId: data.id,
    requestId,
    bypassedRls: true,
    metadata: { metodo: data.metodo, moneda: data.moneda, con_comprobante: true },
  });
  return ok(data, { requestId });
}
