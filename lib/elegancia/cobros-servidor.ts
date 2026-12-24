/**
 * Elegancia — LA fuente única del dinero que entró (12-dic-2026).
 *
 * Finanzas, el Resumen de inicio y «Lo que entra y lo que sale» leen de aquí. El error que esto
 * corrige: el Resumen sumaba `crm_leads.value_cents` de los negocios en Pagado (un número que
 * cualquiera puede inflar: un adicional registrado dos veces, un valor de 101 en vez de 50) y
 * Finanzas sumaba capturas de pago. Dos cálculos para la misma pregunta dieron 692 contra 561.
 * Regla: el dinero vendido SOLO sale de `elegancia_cobros` (una fila = una captura) con
 * `totales()`. Nadie vuelve a sumar `value_cents` para decir cuánto se vendió.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { eventoDe, gastoDeIa, gastoDiarioDeFacebook } from "@/lib/elegancia/datos";
import { diasDelRango, esMetodo, limitesUtc, totales, type Cobro, type Rango } from "@/lib/elegancia/finanzas";

interface FilaCobro {
  id: string;
  contact_id: string | null;
  comprobante_mensaje_id: string | null;
  pagado_at: string;
  metodo: string;
  monto_cents: number;
  moneda: string;
  usd_cents: number;
  comision_cents: number;
  pais: string | null;
  comprobante: string | null;
  nota: string | null;
  estado: Cobro["estado"];
  motivo: string | null;
  contacts: { name: string | null } | null;
  elegancia_cobro_ventas: Array<{
    lead_id: string;
    usd_cents: number;
    es_adicional: boolean;
    crm_leads: { title: string | null; tags: string[] | null } | null;
  }>;
}

/** Todos los cobros de la organización (son pocos), del más nuevo al más viejo. */
export async function leerCobros(supabase: SupabaseClient, orgId: string): Promise<{ cobros: Cobro[]; error: string | null }> {
  const { data, error } = await supabase
    .from("elegancia_cobros")
    .select(
      "id, contact_id, comprobante_mensaje_id, pagado_at, metodo, monto_cents, moneda, usd_cents, comision_cents, pais, comprobante, nota, estado, motivo, contacts(name), elegancia_cobro_ventas(lead_id, usd_cents, es_adicional, crm_leads(title, tags))",
    )
    .eq("organization_id", orgId)
    .order("pagado_at", { ascending: false })
    .limit(5000);
  const cobros = ((data ?? []) as unknown as FilaCobro[]).map(({ contacts, comprobante_mensaje_id, elegancia_cobro_ventas, ...f }) => ({
    ...f,
    clienta: contacts?.name ?? null,
    captura_id: comprobante_mensaje_id,
    metodo: esMetodo(f.metodo) ? f.metodo : "sin_dato",
    monto_cents: Number(f.monto_cents),
    partes: (elegancia_cobro_ventas ?? [])
      .map((p) => ({
        lead_id: p.lead_id,
        usd_cents: p.usd_cents,
        es_adicional: p.es_adicional,
        titulo: p.crm_leads?.title ?? null,
        evento: eventoDe(p.crm_leads?.tags ?? null),
      }))
      .sort((a, b) => Number(a.es_adicional) - Number(b.es_adicional)),
  }));
  return { cobros, error: error?.message ?? null };
}

export function cobrosDelRango(cobros: Cobro[], rango: Rango): Cobro[] {
  const lim = limitesUtc(rango);
  return cobros.filter((c) => c.pagado_at >= lim.desde && c.pagado_at < lim.hasta);
}

/** Gastos del rango: Meta día por día (null si no está conectado) e IA del CRM, por mes. */
export async function leerGastos(admin: SupabaseClient, orgId: string, rango: Rango, meses: string[]) {
  const dias = diasDelRango(rango);
  const [porDia, ia] = await Promise.all([
    gastoDiarioDeFacebook(admin, orgId, dias.desde, dias.hasta),
    gastoDeIa(admin, orgId, [...meses].reverse()),
  ]);
  const metaPorMes = new Map(meses.map((m) => [m, 0]));
  for (const [dia, c] of Object.entries(porDia ?? {})) {
    const m = dia.slice(0, 7);
    if (metaPorMes.has(m)) metaPorMes.set(m, (metaPorMes.get(m) ?? 0) + c);
  }
  const meta = [...metaPorMes.values()].reduce((a, b) => a + b, 0);
  const iaTotal = ia.reduce((a, m) => a + m.centavos, 0);
  return { porDia, conectado: porDia !== null, metaPorMes, meta, ia, iaTotal, dias };
}

/** Lo que entra y lo que sale en el rango: el MISMO número en Finanzas y en el Resumen. */
export function balance(enRango: Cobro[], gastos: { meta: number; iaTotal: number }) {
  const t = totales(enRango);
  const sale = gastos.meta + gastos.iaTotal + t.comision;
  return { ...t, gastos: gastos.meta + gastos.iaTotal, sale, queda: t.bruto - sale };
}

/**
 * Enlaces firmados (1 h) a las capturas, para verlas desde cualquier aparato: el enlace no
 * depende de la cookie de sesión (en el celular, «abrir en otra pestaña» pierde la sesión y la
 * ruta /api/v1/messages/<id>/media respondía «Auth required»). Solo las capturas de ESTA
 * organización: se filtra por organization_id y por el prefijo de la ruta en el Storage.
 */
export async function enlacesDeCapturas(admin: SupabaseClient, orgId: string, ids: string[]): Promise<Record<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))];
  if (unicos.length === 0) return {};
  const { data } = await admin
    .from("messages")
    .select("id, media_storage_path")
    .eq("organization_id", orgId)
    .in("id", unicos);
  const filas = ((data ?? []) as Array<{ id: string; media_storage_path: string | null }>).filter(
    (m) => m.media_storage_path && m.media_storage_path.startsWith(`${orgId}/`),
  );
  if (filas.length === 0) return {};
  const { data: firmadas } = await admin.storage
    .from("whatsapp-media")
    .createSignedUrls(
      filas.map((m) => m.media_storage_path!),
      3600,
    );
  const porRuta = new Map((firmadas ?? []).map((f) => [f.path, f.signedUrl]));
  const out: Record<string, string> = {};
  for (const m of filas) {
    const u = porRuta.get(m.media_storage_path!);
    if (u) out[m.id] = u;
  }
  return out;
}

/**
 * Enlaces firmados (1 h) a los comprobantes de los retiros (Elegancia, 14-dic-2026). Solo rutas
 * de ESTA organización (`<organización>/retiros/…`): la ruta viene de la base, pero se vuelve a
 * mirar el prefijo antes de firmar.
 */
export async function enlacesDeRetiros(
  admin: SupabaseClient,
  orgId: string,
  retiros: Array<{ comprobante_path?: string | null }>,
): Promise<Record<string, string>> {
  const rutas = [...new Set(retiros.map((r) => r.comprobante_path ?? "").filter((p) => p.startsWith(`${orgId}/retiros/`)))];
  if (rutas.length === 0) return {};
  const { data } = await admin.storage.from("whatsapp-media").createSignedUrls(rutas, 3600);
  const out: Record<string, string> = {};
  for (const f of data ?? []) if (f.path && f.signedUrl) out[f.path] = f.signedUrl;
  return out;
}
