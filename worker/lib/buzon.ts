import { and, eq, lt } from "drizzle-orm";
import PostalMime from "postal-mime";
import { buzonCuentas, buzonMensajes } from "@shared/schema";
import type { Env } from "../env";
import { getDb } from "../db";
import { getConfiguracion } from "../storage/catalogos";

// Buzón de la plataforma. Recibe con Cloudflare Email Routing («Send to a Worker», gratis) y contesta
// con el mismo Resend que ya usa Delywa. El dominio se cambia en Plataforma → Buzón (clave buzon:dominio).
export const CLAVE_DOMINIO_BUZON = "buzon:dominio";
export const DOMINIO_POR_DEFECTO = "delywa.com";
const MAX_TEXTO = 200_000;

export const limpiaDireccion = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/@.*$/, "").replace(/[^a-z0-9._+-]/g, "").slice(0, 40);
const asuntoBase = (s: string) => s.replace(/^\s*((re|fw|fwd|rv|res)\s*:\s*)+/i, "").trim().toLowerCase();
const textoDeHtml = (h: string) => h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").trim();
export const resumenDe = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, 160);

export async function dominioBuzon(db: ReturnType<typeof getDb>): Promise<string> {
  const v = await getConfiguracion(db, CLAVE_DOMINIO_BUZON).catch(() => undefined);
  const d = String(v?.valor ?? "").trim().toLowerCase();
  return d || DOMINIO_POR_DEFECTO;
}

/** La conversación: la del correo al que responde; si no, la misma persona y asunto en 30 días; si no, una nueva. */
async function hiloDe(db: ReturnType<typeof getDb>, cuentaId: number, o: { enRespuesta?: string | null; asunto: string; otro: string; messageId?: string | null }) {
  if (o.enRespuesta) {
    const [r] = await db.select({ hilo: buzonMensajes.hilo }).from(buzonMensajes).where(eq(buzonMensajes.messageId, o.enRespuesta)).limit(1);
    if (r) return r.hilo;
  }
  const b = asuntoBase(o.asunto);
  if (b && o.otro) {
    const desde = Date.now() - 30 * 86400_000;
    const filas = await db.select().from(buzonMensajes).where(eq(buzonMensajes.cuentaId, cuentaId)).orderBy(buzonMensajes.id).limit(300);
    const x = filas.reverse().find((f) => f.fecha.getTime() >= desde && (f.de === o.otro || f.para.includes(o.otro)) && asuntoBase(f.asunto) === b);
    if (x) return x.hilo;
  }
  return o.messageId || `<dw-${crypto.randomUUID()}>`;
}

export type CorreoEntrante = { to: string; from: string; raw: ReadableStream | ArrayBuffer | Uint8Array | string; setReject?: (m: string) => void; forward?: (a: string) => Promise<unknown> };

/** Llamado por Email Routing. Una dirección que no existe o está pausada se rechaza. */
export async function recibirCorreo(env: Env, message: CorreoEntrante): Promise<{ id?: number; rechazado?: boolean; repetido?: boolean }> {
  const db = getDb(env.DB);
  const [local, dom] = String(message.to || "").toLowerCase().split("@");
  const dominio = await dominioBuzon(db);
  const [cta] = dom === dominio ? await db.select().from(buzonCuentas).where(and(eq(buzonCuentas.direccion, limpiaDireccion(local)), eq(buzonCuentas.activa, true))) : [];
  if (!cta) { message.setReject?.("Esta dirección no existe"); return { rechazado: true }; }
  if (cta.copia && message.forward) { try { await message.forward(cta.copia); } catch (e) { console.error("[buzon] copia", e instanceof Error ? e.message : e); } }
  const raw = message.raw instanceof ReadableStream ? await new Response(message.raw).arrayBuffer() : message.raw;
  const m = await PostalMime.parse(raw as ArrayBuffer);
  const de = String(m.from?.address || message.from || "").toLowerCase().slice(0, 200);
  const texto = String(m.text || textoDeHtml(String(m.html || ""))).slice(0, MAX_TEXTO);
  const mid = m.messageId || null;
  if (mid) {
    const [ya] = await db.select({ id: buzonMensajes.id }).from(buzonMensajes).where(and(eq(buzonMensajes.messageId, mid), eq(buzonMensajes.cuentaId, cta.id))).limit(1);
    if (ya) return { repetido: true };
  }
  const asunto = String(m.subject || "(sin asunto)").slice(0, 300);
  const hilo = await hiloDe(db, cta.id, { enRespuesta: m.inReplyTo || null, asunto, otro: de, messageId: mid });
  const [fila] = await db.insert(buzonMensajes).values({
    cuentaId: cta.id, carpeta: "entrada", hilo, messageId: mid, de, deNombre: String(m.from?.name || "").slice(0, 120) || null,
    para: String(message.to || "").slice(0, 300), asunto, texto, resumen: resumenDe(texto),
  }).returning({ id: buzonMensajes.id });
  return { id: fila.id };
}

/** La papelera se vacía sola a los 30 días. */
export async function limpiarPapelera(env: Env, ahora = Date.now()): Promise<void> {
  await getDb(env.DB).delete(buzonMensajes).where(and(eq(buzonMensajes.carpeta, "papelera"), lt(buzonMensajes.papeleraAt, new Date(ahora - 30 * 86400_000))));
}
