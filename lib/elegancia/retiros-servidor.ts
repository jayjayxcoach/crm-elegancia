/**
 * Guardar el comprobante de un retiro en el Storage (Elegancia, 14-dic-2026). Lo usan la ruta que
 * anota el retiro y la que adjunta el comprobante a un retiro ya anotado. Bucket privado
 * `whatsapp-media`, bajo `<organización>/retiros/`; se ve con un enlace firmado.
 */
import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

export const MAX_BYTES_COMPROBANTE = 10 * 1024 * 1024;

const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
};

/** Qué tiene de malo el archivo, en palabras para la pantalla; null si sirve. */
export function problemaDelComprobante(archivo: unknown): string | null {
  if (!(archivo instanceof File) || archivo.size === 0) return "Adjunta el comprobante de la transferencia";
  if (!EXTENSION[archivo.type]) return "El comprobante debe ser una foto o un PDF";
  if (archivo.size > MAX_BYTES_COMPROBANTE) return "El comprobante pesa más de 10 MB";
  return null;
}

/** Sube el archivo (ya revisado con `problemaDelComprobante`) y devuelve su ruta, o null si falló. */
export async function subirComprobante(admin: SupabaseClient, orgId: string, archivo: File): Promise<string | null> {
  const ruta = `${orgId}/retiros/${randomUUID()}.${EXTENSION[archivo.type]}`;
  const { error } = await admin.storage
    .from("whatsapp-media")
    .upload(ruta, Buffer.from(await archivo.arrayBuffer()), { contentType: archivo.type, upsert: false });
  return error ? null : ruta;
}

export async function borrarComprobante(admin: SupabaseClient, ruta: string): Promise<void> {
  await admin.storage.from("whatsapp-media").remove([ruta]);
}
