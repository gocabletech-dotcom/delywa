import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { configuracionSistema } from "@shared/schema";
import { FISCAL_POR_DEFECTO, validarFiscal, type ConfigFiscal } from "@shared/fiscal";
import type { AppEnv } from "../env";
import { getDb } from "../db";
import { requireAdmin, requireAuth } from "../lib/auth";
import { upsertConfiguracion } from "../storage/catalogos";

// Plataforma → Impuestos: ITBIS y propina editables. Se guarda en configuracion_sistema (clave fiscal:config),
// sin tabla nueva. Cada cambio anota quién y cuándo, y la bitácora de cambios lo registra también.
// IMPORTANTE: esta configuración todavía NO se aplica a los totales de los pedidos.
export const fiscalRoutes = new Hono<AppEnv>();
fiscalRoutes.use("/api/admin/fiscal", requireAuth, requireAdmin);

export const CLAVE_FISCAL = "fiscal:config";

export async function leerFiscal(db: ReturnType<typeof getDb>): Promise<ConfigFiscal> {
  const [fila] = await db.select().from(configuracionSistema).where(eq(configuracionSistema.clave, CLAVE_FISCAL));
  if (!fila?.valor) return FISCAL_POR_DEFECTO;
  try {
    const r = validarFiscal(JSON.parse(fila.valor));
    if ("error" in r) return FISCAL_POR_DEFECTO;
    const v = JSON.parse(fila.valor);
    return { ...r.config, actualizadoPor: v.actualizadoPor ?? null, actualizadoEn: v.actualizadoEn ?? null };
  } catch {
    return FISCAL_POR_DEFECTO;
  }
}

fiscalRoutes.get("/api/admin/fiscal", async (c) => {
  const db = getDb(c.env.DB);
  const [fila] = await db.select().from(configuracionSistema).where(eq(configuracionSistema.clave, CLAVE_FISCAL));
  return c.json({ config: await leerFiscal(db), porDefecto: FISCAL_POR_DEFECTO, personalizada: !!fila });
});

fiscalRoutes.put("/api/admin/fiscal", async (c) => {
  const cuerpo = await c.req.json().catch(() => null);
  const r = validarFiscal(cuerpo);
  if ("error" in r) return c.json({ error: r.error }, 400);
  const u = c.var.user;
  const guardar = { ...r.config, actualizadoPor: u.email ?? u.firstName ?? u.id, actualizadoEn: new Date().toISOString() };
  c.set("bitacoraDetalle", `itbis=${r.config.itbis.general}/${r.config.itbis.reducida}/${r.config.itbis.exento} propina=${r.config.propina.porcentaje}`);
  await upsertConfiguracion(getDb(c.env.DB), CLAVE_FISCAL, JSON.stringify(guardar), "ITBIS y propina de la plataforma", "json");
  return c.json({ config: guardar });
});
