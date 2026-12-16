import { eq } from "drizzle-orm";
import { colmados, pedidos } from "@shared/schema";
import { calcularCargos } from "@shared/fiscal";
import type { getDb } from "../db";
import { leerFiscal } from "./fiscal";

// ITBIS y propina en los pedidos. Solo actúa en negocios con «Cobrar ITBIS y propina» activo (apagado por defecto).
// El total del pedido sigue siendo UN número (lo usan el cobro del delivery y las liquidaciones); aquí solo se
// le suma la propina y se guarda el desglose (itbis_monto y propina_monto). Es idempotente: se puede llamar
// después de cada cambio del total sin que los cargos se acumulen. Cuando alguien escribe un total NUEVO
// (el panel o el chat, que no incluyen cargos) se ponen en 0 el ITBIS y la propina guardados antes de llamarla.

type Db = ReturnType<typeof getDb>;
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export type ModoPropina = "segun_tipo" | "si" | "no";
export const MODOS_ITBIS = ["general", "reducida", "exento"] as const;
export const MODOS_PROPINA = ["segun_tipo", "si", "no"] as const;

export async function aplicarCargosAlPedido(db: Db, pedidoId: number): Promise<{ itbis: number; propina: number; total: number } | null> {
  const [p] = await db.select().from(pedidos).where(eq(pedidos.id, pedidoId));
  if (!p) return null;
  const [n] = await db.select().from(colmados).where(eq(colmados.id, p.colmadoId));
  if (!n?.cobrarImpuestos) return null;

  const total = num(p.totalConfirmado ?? p.total);
  if (total <= 0) return null; // todavía no se confirmó el total

  const cfg = await leerFiscal(db);
  const delivery = p.tipoEntrega === "pickup" ? 0 : Math.max(0, num(p.costoDeliveryAplicado));
  const itbisPrevio = num(p.itbisMonto);
  const propinaPrevia = num(p.propinaMonto);
  const subtotal = Math.max(0, total - delivery - propinaPrevia - (cfg.preciosIncluyenItbis ? 0 : itbisPrevio));

  const modo = (MODOS_ITBIS as readonly string[]).includes(n.itbisModo) ? (n.itbisModo as (typeof MODOS_ITBIS)[number]) : "general";
  const cobraPropina = n.propinaModo === "si" || (n.propinaModo !== "no" && cfg.propina.tipos.includes(n.tipoNegocio));
  const r = calcularCargos(subtotal, {
    tasaItbis: cfg.itbis[modo],
    preciosIncluyenItbis: cfg.preciosIncluyenItbis,
    propinaPorcentaje: cobraPropina ? cfg.propina.porcentaje : 0,
  });
  const nuevoTotal = Math.round((subtotal + (cfg.preciosIncluyenItbis ? 0 : r.itbis) + r.propina + delivery) * 100) / 100;

  await db.update(pedidos).set({
    itbisMonto: r.itbis.toFixed(2),
    propinaMonto: r.propina.toFixed(2),
    totalConfirmado: nuevoTotal.toFixed(2),
    total: nuevoTotal.toFixed(2),
  }).where(eq(pedidos.id, pedidoId));
  return { itbis: r.itbis, propina: r.propina, total: nuevoTotal };
}
