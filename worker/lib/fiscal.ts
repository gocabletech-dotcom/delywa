import { eq } from "drizzle-orm";
import { configuracionSistema } from "@shared/schema";
import { FISCAL_POR_DEFECTO, validarFiscal, type ConfigFiscal } from "@shared/fiscal";
import type { getDb } from "../db";

export const CLAVE_FISCAL = "fiscal:config";

/** Lee las tasas de Plataforma → Impuestos; si no hay (o están dañadas) usa los valores iniciales. */
export async function leerFiscal(db: ReturnType<typeof getDb>): Promise<ConfigFiscal> {
  const [fila] = await db.select().from(configuracionSistema).where(eq(configuracionSistema.clave, CLAVE_FISCAL));
  if (!fila?.valor) return FISCAL_POR_DEFECTO;
  try {
    const v = JSON.parse(fila.valor);
    const r = validarFiscal(v);
    if ("error" in r) return FISCAL_POR_DEFECTO;
    return { ...r.config, actualizadoPor: v.actualizadoPor ?? null, actualizadoEn: v.actualizadoEn ?? null };
  } catch {
    return FISCAL_POR_DEFECTO;
  }
}
