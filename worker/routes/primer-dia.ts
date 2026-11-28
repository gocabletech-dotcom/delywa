import { Hono } from "hono";
import { and, eq, inArray, isNull, not, or, sql } from "drizzle-orm";
import { deliveries, menuProductos, metodosPago, pedidos } from "@shared/schema";
import type { AppEnv } from "../env";
import { getDb } from "../db";
import { requireAuth } from "../lib/auth";
import { ADMINISTRADORES, puedeOperar } from "../lib/permisos";
import { idsDelNegocio } from "../lib/limite-pedidos";
import { getColmado } from "../storage/colmados";

// Inicio → «Primer día»: lo que le falta a un colmado nuevo para empezar a vender.
// Cada paso se marca solo cuando está hecho (nada se marca a mano).
export const primerDiaRoutes = new Hono<AppEnv>();

export const PASOS_PRIMER_DIA = ["logo", "ubicacion", "pagos", "producto", "repartidor", "pedido"] as const;

primerDiaRoutes.get("/api/colmados/:id/primer-dia", requireAuth, async (c) => {
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || !(await puedeOperar(db, c.var.user, id, ADMINISTRADORES))) return c.json({ error: "No autorizado" }, 403);
  const colmado = await getColmado(db, id);
  if (!colmado) return c.json({ error: "Negocio no encontrado" }, 404);
  const principalId = colmado.negocioPrincipalId ?? colmado.id;
  const principal = principalId === colmado.id ? colmado : await getColmado(db, principalId);
  const ids = await idsDelNegocio(db, principalId);
  const contar = async (q: Promise<Array<{ n: number }>>) => Number((await q)[0]?.n ?? 0);
  const [nPagos, nProductos, nRepartidores, nPedidos] = await Promise.all([
    contar(db.select({ n: sql<number>`count(*)` }).from(metodosPago).where(inArray(metodosPago.colmadoId, ids))),
    contar(db.select({ n: sql<number>`count(*)` }).from(menuProductos).where(eq(menuProductos.colmadoId, principalId))),
    contar(db.select({ n: sql<number>`count(*)` }).from(deliveries).where(inArray(deliveries.colmadoId, ids))),
    contar(db.select({ n: sql<number>`count(*)` }).from(pedidos).where(and(inArray(pedidos.colmadoId, ids), or(isNull(pedidos.origen), not(eq(pedidos.origen, "mostrador")))))),
  ]);
  const hecho: Record<(typeof PASOS_PRIMER_DIA)[number], boolean> = {
    logo: !!(principal?.logo || colmado.logo),
    ubicacion: !!(colmado.latitud && colmado.longitud),
    pagos: nPagos > 0,
    producto: nProductos > 0,
    repartidor: nRepartidores > 0,
    pedido: nPedidos > 0,
  };
  const pasos = PASOS_PRIMER_DIA.map((clave) => ({ clave, hecho: hecho[clave] }));
  return c.json({ pasos, hechos: pasos.filter((p) => p.hecho).length, total: pasos.length });
});
