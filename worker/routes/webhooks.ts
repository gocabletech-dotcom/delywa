import { Hono, type Context } from "hono";
import { eq } from "drizzle-orm";
import { avisosEnviados, colmados, type Colmado } from "@shared/schema";
import type { AppEnv, Env } from "../env";
import { getDb } from "../db";
import { enviarWhatsApp, urlPublica } from "../lib/mensajeria";
import { enModoLimitado, MENSAJE_LIMITADO } from "../lib/estado-plan";
import { timingSafeEqual } from "../lib/password";
import { ejecutar, type AppLike } from "../chat/adaptador";
import { registrarWebhooks } from "../chat/motor-whatsapp";
import { actualizarEstadoEnvio } from "../storage/conversaciones";

// Mensajes entrantes de WhatsApp (Meta).
//
// El webhook solo comprueba que el aviso es legítimo, lo deja en la cola y
// responde enseguida; el bot (worker/chat/motor-whatsapp.ts, código del
// servidor original) lo atiende desde la cola. El original respondía a Meta
// después de pensar y de esperar 8 a 12 segundos por mensaje, con lo que Meta
// podía dar el aviso por perdido y reenviarlo.
export const webhookRoutes = new Hono<AppEnv>();

export type AvisoWebhook = { tipo: "meta"; body: unknown };

const manejadores = new Map<string, (req: any, res: any) => any>();
const registro: AppLike = {
  get: (ruta: string, ...h: unknown[]) => void manejadores.set(`GET ${ruta}`, h.at(-1) as any),
  post: (ruta: string, ...h: unknown[]) => void manejadores.set(`POST ${ruta}`, h.at(-1) as any),
};
registrarWebhooks(registro);

/** Las pruebas ponen la pausa en cero. */
export const pausas = { enCola: [8000, 12000] as [number, number], sinCola: [500, 1500] as [number, number] };

/** Atiende un aviso con el bot. Lo llaman la cola y, si no hay cola, el propio webhook. */
/**
 * Plan vencido (modo limitado): el bot de WhatsApp no atiende. Al cliente se le contesta una vez al día que el
 * negocio no recibe pedidos por aquí. Se revisa antes de llamar al bot, sin tocar motor-whatsapp.
 */
async function enModoLimitadoWhatsApp(env: Env, aviso: AvisoWebhook): Promise<boolean> {
  const db = getDb(env.DB);
  const body = aviso.body as any;
  let colmado: Colmado | undefined, cliente: string | undefined;
  const valor = body?.entry?.[0]?.changes?.[0]?.value;
  const id = valor?.metadata?.phone_number_id;
  if (id) [colmado] = await db.select().from(colmados).where(eq(colmados.whatsappPhoneNumberId, String(id)));
  cliente = valor?.messages?.[0]?.from;
  if (!colmado || !(await enModoLimitado(db, colmado))) return false;
  if (cliente) {
    const dia = new Date().toISOString().slice(0, 10);
    const nuevo = await db.insert(avisosEnviados).values({ clave: `wa-limitado:${colmado.id}:${String(cliente).replace(/\D/g, "")}:${dia}` }).onConflictDoNothing().returning();
    if (nuevo.length) await enviarWhatsApp(env, colmado, String(cliente), MENSAJE_LIMITADO).catch(() => false);
  }
  return true;
}

export async function procesarAviso(env: Env, aviso: AvisoWebhook, demoraMs: [number, number] = pausas.enCola): Promise<void> {
  // Avisos de Evolution que quedaron en la cola antes de quitarlo: se descartan.
  if ((aviso as { tipo?: string }).tipo !== "meta") return;
  if (await enModoLimitadoWhatsApp(env, aviso)) return;
  const base = { env, db: getDb(env.DB), origen: urlPublica(env), demoraMs };
  await ejecutar(base, manejadores, "POST /api/webhook/whatsapp", { body: aviso.body });
}

const LIMITE_COLA_BYTES = 100_000; // un mensaje de Queues admite hasta 128 KB

async function despachar(c: Context<AppEnv>, aviso: AvisoWebhook, bytes: number): Promise<void> {
  if (c.env.COLA_WEBHOOKS && bytes <= LIMITE_COLA_BYTES) {
    await c.env.COLA_WEBHOOKS.send(aviso);
    return;
  }
  // Sin cola (desarrollo o pruebas): se atiende después de responder, con una pausa corta.
  const tarea = procesarAviso(c.env, aviso, pausas.sinCola).catch((err) => console.error("[webhook] Error al atender el aviso:", err instanceof Error ? err.message : err));
  let ctx: { waitUntil(tarea: Promise<unknown>): void } | undefined;
  try { ctx = c.executionCtx; } catch { ctx = undefined; }
  if (ctx) ctx.waitUntil(tarea);
  else await tarea;
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const iguales = (a: string, b: string) => timingSafeEqual(new TextEncoder().encode(a), new TextEncoder().encode(b));

/** Firma de Meta: HMAC-SHA256 del cuerpo exacto recibido, con el secreto de la app. */
export async function firmaMetaValida(cuerpo: string, firma: string | undefined, appSecret: string | undefined): Promise<boolean> {
  if (!appSecret || !firma || !/^sha256=[a-f0-9]{64}$/i.test(firma)) return false;
  const clave = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const esperada = `sha256=${hex(await crypto.subtle.sign("HMAC", clave, new TextEncoder().encode(cuerpo)))}`;
  return iguales(esperada, firma.toLowerCase());
}

// ---------- Meta ----------

webhookRoutes.post("/api/webhook/whatsapp", async (c) => {
  const crudo = await c.req.text();
  if (crudo.length > 1_000_000) return c.body(null, 413);
  if (!(await firmaMetaValida(crudo, c.req.header("x-hub-signature-256"), c.env.META_APP_SECRET?.trim()))) return c.body(null, 403);
  let body: any;
  try { body = JSON.parse(crudo); } catch { return c.body(null, 200); }
  // Solo los avisos con mensajes llevan trabajo; los de estado (entregado, leído) se descartan aquí.
  const traeMensajes = body?.object === "whatsapp_business_account" && Array.isArray(body.entry)
    && body.entry.some((e: any) => Array.isArray(e?.changes) && e.changes.some((ch: any) => ch?.field === "messages" && Array.isArray(ch?.value?.messages) && ch.value.messages.length));
  if (traeMensajes) await despachar(c, { tipo: "meta", body }, crudo.length);
  // DELYWA: los avisos de estado de lo que enviamos (entregado, leído, fallido y por qué) se anotan
  // al momento en el mensaje, sin cola: en Chats se ve si al cliente le llegó.
  await anotarEstadosMeta(getDb(c.env.DB), body).catch((err) => console.error("[webhook] Estados de Meta:", err instanceof Error ? err.message : err));
  return c.body(null, 200);
});


const ESTADOS_META: Record<string, string> = { sent: "enviado", delivered: "entregado", read: "leido", failed: "fallido" };

export async function anotarEstadosMeta(db: ReturnType<typeof getDb>, body: any): Promise<void> {
  if (body?.object !== "whatsapp_business_account" || !Array.isArray(body.entry)) return;
  for (const e of body.entry) for (const ch of Array.isArray(e?.changes) ? e.changes : []) {
    if (ch?.field !== "messages" || !Array.isArray(ch?.value?.statuses)) continue;
    for (const st of ch.value.statuses.slice(0, 50)) {
      const estado = ESTADOS_META[st?.status];
      if (!st?.id || !estado) continue;
      const err = st.errors?.[0];
      const motivo = err ? `${err.error_data?.details || err.message || err.title || "Meta no lo entregó"}${err.code ? ` (código ${err.code})` : ""}` : null;
      if (estado === "fallido") console.error(`[whatsapp] Meta no entregó ${st.id}: ${motivo}`);
      await actualizarEstadoEnvio(db, String(st.id), estado, motivo);
    }
  }
}
