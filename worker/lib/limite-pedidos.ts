// Límite de pedidos al día del plan (por ejemplo, 100 en el plan Colmado).
// Se cuenta por negocio (el principal y sus sucursales juntos), en el día local del negocio,
// y se revisa al RECIBIR el pedido: así nunca queda un pedido del cliente trabado sin poder confirmarse.
// Cuentan los pedidos del chat, de WhatsApp y del menú; no cuentan las ventas de mostrador, los
// cancelados ni los que se juntaron con otro.
import { and, eq, gte, inArray, isNull, lt, not, or, sql } from "drizzle-orm";
import { avisosEnviados, colmados, pedidos, type Colmado } from "@shared/schema";
import type { Db } from "../db";
import type { Env } from "../env";
import { getColmado, getColmadoTimezone } from "../storage/colmados";
import { fechaLocal, rangoDiaLocal } from "./fechas";
import { planDe } from "./plan";
import { avisarAlNegocio } from "./push";

export const AVISO_DESDE = 0.8;

export type UsoPedidos = { limite: number; usados: number; principalId: number; dia: string };

export async function idsDelNegocio(db: Db, principalId: number): Promise<number[]> {
  const filas = await db.select({ id: colmados.id }).from(colmados)
    .where(or(eq(colmados.id, principalId), eq(colmados.negocioPrincipalId, principalId)));
  return filas.map((f) => f.id);
}

/** Pedidos de hoy frente al límite del plan. null = el plan no tiene límite (prueba, Full, cortesía). */
export async function usoPedidosHoy(db: Db, colmado: Pick<Colmado, "id" | "negocioPrincipalId">): Promise<UsoPedidos | null> {
  const vigente = await planDe(db, colmado.id);
  const limite = vigente?.cortesia || vigente?.todo ? null : vigente?.plan?.limitePedidosDiarios;
  if (!limite) return null;
  const principalId = colmado.negocioPrincipalId ?? colmado.id;
  const principal = await getColmado(db, principalId);
  const tz = await getColmadoTimezone(db, principal ?? {});
  const { desde, hasta } = rangoDiaLocal(tz);
  const ids = await idsDelNegocio(db, principalId);
  const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(pedidos).where(and(
    inArray(pedidos.colmadoId, ids),
    gte(pedidos.fechaCreacion, desde),
    lt(pedidos.fechaCreacion, hasta),
    not(inArray(pedidos.estado, ["cancelado", "fusionado"])),
    or(isNull(pedidos.origen), not(eq(pedidos.origen, "mostrador"))),
  ));
  return { limite, usados: Number(n), principalId, dia: fechaLocal(tz) };
}

export const lleno = (u: UsoPedidos | null) => !!u && u.usados >= u.limite;

/** Lo que se le dice al cliente cuando el negocio llegó al tope de hoy (sin hablar del plan). */
export function mensajeLleno(colmado: Pick<Colmado, "nombre" | "whatsappNumero">): string {
  const tel = colmado.whatsappNumero ? ` Puedes llamar o escribir al colmado: ${colmado.whatsappNumero}.` : "";
  return `En este momento ${colmado.nombre} no puede tomar más pedidos por aquí.${tel}`;
}

/** Avisa al celular del negocio al llegar al 80 % y al 100 % del día, una sola vez cada uno. */
export async function avisarUsoPedidos(env: Env, db: Db, colmado: Pick<Colmado, "id" | "negocioPrincipalId">, uso: UsoPedidos | null) {
  if (!uso) return;
  const nivel = uso.usados >= uso.limite ? "lleno" : uso.usados >= Math.ceil(uso.limite * AVISO_DESDE) ? "casi" : null;
  if (!nivel) return;
  const [nueva] = await db.insert(avisosEnviados).values({ clave: `limite-pedidos:${nivel}:${uso.principalId}:${uso.dia}` }).onConflictDoNothing().returning();
  if (!nueva) return;
  await avisarAlNegocio(env, db, colmado, nivel === "lleno"
    ? { titulo: "Llegaste al límite de pedidos de hoy", texto: `Ya recibiste ${uso.usados} de ${uso.limite} pedidos. Los clientes nuevos verán que llamen al colmado. Con el plan Full no hay límite.`, url: "/negocio/settings?seccion=plan", etiqueta: "limite-pedidos" }
    : { titulo: "Te quedan pocos pedidos hoy", texto: `Llevas ${uso.usados} de ${uso.limite} pedidos de hoy. Con el plan Full no hay límite.`, url: "/negocio/settings?seccion=plan", etiqueta: "limite-pedidos" },
  ).catch(() => 0);
}
