import { and, eq, sql } from "drizzle-orm";
import { vozEstadisticas } from "@shared/schema";
import { comandoDeIA, INTENCIONES_IA, type Comando } from "@shared/voz";
import type { Env } from "../env";
import type { Db } from "../db";
import { getConfiguracion } from "../storage/catalogos";
import { iaDisponible, workersAI } from "../bot/ia";
import { gastar, hayCupo } from "./cupo-ia";

// Delywa por voz, respaldo con IA: solo cuando las reglas no entendieron la orden.
// Gratis: usa el cupo diario gratis de Cloudflare (ver cupo-ia.ts) y, además, cada negocio tiene su propia
// cuota de órdenes por día para que uno solo no se lo gaste todo. Al acabarse, la voz sigue con sus reglas
// y el colmadero usa los botones (modo manual) hasta el día siguiente.
// La IA no hace nada: solo dice cuál de las órdenes conocidas es. Esa orden pasa por las mismas reglas y confirmaciones.

/** Modelo pequeño y barato: ~6 neuronas por orden (precios de Cloudflare, dic-2026). */
export const MODELO_ORDEN = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
const PRECIO = { entrada: 4_119 / 1_000_000, salida: 34_868 / 1_000_000 };
export const neuronasOrden = (letras: number, tokensSalida = 120) => (letras / 4) * PRECIO.entrada + tokensSalida * PRECIO.salida;

export const CLAVE_CUOTA_VOZ = "ia_voz_ordenes_diarias";
export const CUOTA_VOZ_POR_DEFECTO = 40;

/** Órdenes con IA por negocio y por día (configurable en Plataforma con la clave de arriba; 0 = sin IA). */
export async function cuotaVozDiaria(db: Db): Promise<number> {
  const crudo = (await getConfiguracion(db, CLAVE_CUOTA_VOZ).catch(() => undefined))?.valor;
  const v = crudo != null && crudo.trim() !== "" ? Number(crudo) : NaN;
  return Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 500) : CUOTA_VOZ_POR_DEFECTO;
}

export async function usadasHoy(db: Db, colmadoId: number, dia: string): Promise<number> {
  const f = await db.select({ n: vozEstadisticas.iaUsadas }).from(vozEstadisticas)
    .where(and(eq(vozEstadisticas.colmadoId, colmadoId), eq(vozEstadisticas.dia, dia))).get();
  return f?.n ?? 0;
}

async function sumarUsada(db: Db, colmadoId: number, dia: string) {
  await db.insert(vozEstadisticas).values({ colmadoId, dia, iaUsadas: 1 })
    .onConflictDoUpdate({ target: [vozEstadisticas.colmadoId, vozEstadisticas.dia], set: { iaUsadas: sql`${vozEstadisticas.iaUsadas} + 1` } });
}

const ESQUEMA = {
  type: "object",
  properties: {
    intencion: { type: "string", enum: INTENCIONES_IA },
    numero: { type: ["number", "null"] }, nombre: { type: ["string", "null"] }, monto: { type: ["number", "null"] },
    repartidor: { type: ["string", "null"] }, ultimo: { type: ["boolean", "null"] },
    metodo: { type: ["string", "null"], enum: ["efectivo", "tarjeta", "transferencia", "fiado", null] },
    items: { type: ["array", "null"], items: { type: "object", properties: { cantidad: { type: "number" }, nombre: { type: "string" } }, required: ["cantidad", "nombre"] } },
  },
  required: ["intencion"],
};

const SISTEMA = `Eres el oído de un colmado de República Dominicana. El colmadero te habla para manejar sus pedidos y su negocio.
Entiendes el español dominicano. Tu único trabajo es decir cuál de estas órdenes quiso dar, en JSON:
- leer_pendientes: oír los pedidos que faltan. contar: cuántos pedidos hay. siguiente / anterior: moverse entre pedidos.
- leer_pedido: ver un pedido. "numero" si dijo el número; "nombre" si dijo el cliente; "ultimo": true si quiere el último o más reciente de ese cliente.
- aceptar: confirmar un pedido; "monto" es el total que dijo. preparar: empezar a prepararlo. listo: está listo. entregado: ya se entregó. cancelar: cancelarlo.
- asignar: mandarlo con un repartidor ("repartidor" es su nombre).
- ventas_hoy: cuánto vendió hoy. agotados: qué se acabó. fiado_total: cuánto le deben en total. deuda_de: cuánto debe un cliente ("nombre").
- abono: un cliente pagó parte del fiado ("nombre", "monto"). fiar: anotarle fiado a un cliente ("nombre", "monto").
- vender: venta de mostrador; "items" con cantidad y nombre de cada producto; "metodo" efectivo, tarjeta, transferencia o fiado (con "nombre" del cliente si es fiado).
- repetir, ayuda, callar, si, no.
Para aceptar, preparar, listo, entregado, cancelar y asignar: pon "numero" o "nombre" solo si los dijo; si dijo "ese", "este" o nada, déjalos vacíos.
Nunca inventes números, nombres ni productos que no dijo. Si no es ninguna orden de la lista, intencion "desconocido".`;

export type ResultadoIA = { comando: Comando; restantes: number } | { agotada: true; cuota: number } | { sinIA: true };

/** Le pide a la IA que diga cuál orden es. Gasta una de la cuota del negocio solo si de verdad llamó a la IA. */
export async function entenderOrden(env: Env, db: Db, colmadoId: number, dia: string, texto: string): Promise<ResultadoIA> {
  if (!iaDisponible(env)) return { sinIA: true };
  const cuota = await cuotaVozDiaria(db);
  const usadas = await usadasHoy(db, colmadoId, dia);
  if (usadas >= cuota) return { agotada: true, cuota };
  const frase = texto.slice(0, 300);
  const letras = SISTEMA.length + frase.length;
  // El cupo gratis de toda la plataforma también manda: si ya no cabe, es como si se acabara la cuota.
  if (!(await hayCupo(db, "texto", neuronasOrden(letras), colmadoId))) return { agotada: true, cuota };
  const r = await workersAI.run(env, MODELO_ORDEN, {
    messages: [{ role: "system", content: SISTEMA }, { role: "user", content: frase }],
    response_format: { type: "json_schema", json_schema: ESQUEMA },
    max_tokens: 160,
    temperature: 0,
  });
  const u = r?.usage;
  await gastar(db, "texto", u && typeof u.prompt_tokens === "number"
    ? u.prompt_tokens * PRECIO.entrada + (u.completion_tokens ?? 0) * PRECIO.salida
    : neuronasOrden(letras), colmadoId);
  await sumarUsada(db, colmadoId, dia);
  let crudo: unknown = r?.response;
  if (typeof crudo === "string") { try { crudo = JSON.parse(crudo); } catch { crudo = null; } }
  return { comando: comandoDeIA(crudo), restantes: Math.max(0, cuota - usadas - 1) };
}
