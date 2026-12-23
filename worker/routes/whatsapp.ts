import { Hono, type Context } from "hono";
import { eq, inArray, sql } from "drizzle-orm";
import {
  colmados,
  chatWebMensajes, chatWebSesiones, metaWebhookEventos, solicitudesEliminacion, whatsappConversaciones, whatsappMensajes,
  type Colmado,
} from "@shared/schema";
import type { AppEnv } from "../env";
import { getDb, type Db } from "../db";
import { requireAuth } from "../lib/auth";
import { timingSafeEqual } from "../lib/password";
import { urlPublica } from "../lib/mensajeria";
import { soloDigitos } from "../lib/telefono";
import { credencialesMeta, graphUrl, http } from "../lib/whatsapp";
import { getColmado, isOwnerOfColmado, updateColmadoWhatsappConfig } from "../storage/colmados";
import { formularioDe, modoBotWhatsApp } from "../bot/whatsapp";
import { crearFormularioPedido, VERSION_FORMULARIO } from "../bot/formulario";
import { llaveOpenAI } from "../lib/integraciones";
import { GRATIS_POR_MES, TARIFA_SERVICIO_USD, tarifaPorMensaje } from "../lib/politica-meta";

// Conexión de WhatsApp de cada negocio: Meta (registro integrado).
export const whatsappRoutes = new Hono<AppEnv>();

async function cuerpo(c: Context<AppEnv>): Promise<Record<string, any>> {
  return ((await c.req.json().catch(() => null)) || {}) as Record<string, any>;
}

/**
 * Conectar o cambiar el WhatsApp de un negocio es solo del dueño o de la plataforma.
 * En el original cualquier usuario con sesión podía cambiar la conexión de WhatsApp de cualquier negocio.
 */
async function negocioConfigurable(c: Context<AppEnv>, id: number): Promise<{ colmado: Colmado; db: Db } | { error: Response }> {
  const db = getDb(c.env.DB);
  const colmado = Number.isInteger(id) ? await getColmado(db, id) : undefined;
  if (!colmado) return { error: c.json({ error: "Negocio no encontrado" }, 404) };
  const user = c.var.user;
  if (!(user.role === "platform_admin" || (user.role === "colmado_owner" && (await isOwnerOfColmado(db, user.id, id))))) {
    return { error: c.json({ error: "No tienes permiso para configurar el WhatsApp de este negocio" }, 403) };
  }
  return { colmado, db };
}

// ---------- DELYWA fase 2: qué bot atiende el WhatsApp ----------

whatsappRoutes.get("/api/colmados/:id/bot-whatsapp", requireAuth, async (c) => {
  const r = await negocioConfigurable(c, Number(c.req.param("id")));
  if ("error" in r) return r.error;
  const elegido = (r.colmado.tecnologiasHabilitadas as any)?.botWhatsapp ?? null;
  return c.json({ modo: modoBotWhatsApp(c.env, r.colmado), elegido, hayOpenAI: Boolean(llaveOpenAI(c.env, r.colmado.id)) });
});

whatsappRoutes.put("/api/colmados/:id/bot-whatsapp", requireAuth, async (c) => {
  const r = await negocioConfigurable(c, Number(c.req.param("id")));
  if ("error" in r) return r.error;
  const { modo } = await cuerpo(c);
  if (modo !== "pasos" && modo !== "openai" && modo !== null) return c.json({ error: "Modo inválido" }, 400);
  if (modo === "openai" && !llaveOpenAI(c.env, r.colmado.id)) return c.json({ error: "Para usar el bot con OpenAI primero hay que poner la llave de OpenAI en Integraciones." }, 400);
  const tecnologias = { ...((r.colmado.tecnologiasHabilitadas as any) || {}) };
  if (modo === null) delete tecnologias.botWhatsapp; else tecnologias.botWhatsapp = modo;
  await r.db.update(colmados).set({ tecnologiasHabilitadas: tecnologias }).where(eq(colmados.id, r.colmado.id));
  return c.json({ modo: modoBotWhatsApp(c.env, { id: r.colmado.id, tecnologiasHabilitadas: tecnologias } as any), elegido: modo });
});

// ---------- DELYWA: cuánto se gasta en WhatsApp y qué avisos se mandan ----------

whatsappRoutes.get("/api/colmados/:id/whatsapp-uso", requireAuth, async (c) => {
  const r = await negocioConfigurable(c, Number(c.req.param("id")));
  if ("error" in r) return r.error;
  const ahora = new Date();
  const desde = Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), 1);
  // Mensajes que salieron por WhatsApp este mes (del bot y del panel), sin los del chat web, que son gratis.
  const filas = await r.db.all<{ tel: string; enviados: number; fallidos: number }>(sql`
    SELECT c.cliente_whatsapp AS tel,
      SUM(CASE WHEN m.estado_envio IS NULL OR m.estado_envio <> 'fallido' THEN 1 ELSE 0 END) AS enviados,
      SUM(CASE WHEN m.estado_envio = 'fallido' THEN 1 ELSE 0 END) AS fallidos
    FROM whatsapp_mensajes m JOIN whatsapp_conversaciones c ON c.id = m.conversacion_id
    WHERE c.colmado_id = ${r.colmado.id} AND m.rol IN ('assistant', 'negocio') AND m.fecha_envio >= ${desde}
      AND NOT EXISTS (SELECT 1 FROM chat_web_sesiones s WHERE s.conversacion_id = c.id)
    GROUP BY c.cliente_whatsapp`);
  const enviados = filas.reduce((a, f) => a + Number(f.enviados || 0), 0);
  const fallidos = filas.reduce((a, f) => a + Number(f.fallidos || 0), 0);
  // Las primeras 1,000 del mes son gratis; el resto se cobra a la tarifa del país del cliente (promedio).
  const costoBruto = filas.reduce((a, f) => a + Number(f.enviados || 0) * tarifaPorMensaje(f.tel), 0);
  const cobrables = Math.max(0, enviados - GRATIS_POR_MES);
  const costoUsd = enviados ? costoBruto * (cobrables / enviados) : 0;
  const [{ n: pedidos }] = await r.db.all<{ n: number }>(sql`
    SELECT COUNT(*) AS n FROM pedidos WHERE colmado_id = ${r.colmado.id} AND fecha_creacion >= ${desde}
      AND (notas LIKE '%WhatsApp%' OR cliente_whatsapp IN (SELECT cliente_whatsapp FROM whatsapp_conversaciones WHERE colmado_id = ${r.colmado.id}))`);
  return c.json({
    desde: new Date(desde).toISOString(), enviados, fallidos, costoUsd: Math.round(costoUsd * 100) / 100,
    pedidos: Number(pedidos || 0), porPedido: pedidos ? Math.round((enviados / Number(pedidos)) * 10) / 10 : null,
    tarifas: TARIFA_SERVICIO_USD, gratisPorMes: GRATIS_POR_MES, gratisRestantes: Math.max(0, GRATIS_POR_MES - enviados),
    avisoEnCamino: (r.colmado.tecnologiasHabilitadas as any)?.avisoEnCamino !== false,
    formulario: {
      creado: Boolean((r.colmado.tecnologiasHabilitadas as any)?.flowPedidoId),
      activo: Boolean(formularioDe(r.colmado)),
      tieneCuenta: Boolean((r.colmado.tecnologiasHabilitadas as any)?.wabaId),
      error: ((r.colmado.tecnologiasHabilitadas as any)?.flowPedidoError as string | null) || null,
    },
  });
});

// DELYWA: crear (o volver a crear) el formulario de pedido en la cuenta de WhatsApp del negocio.
whatsappRoutes.post("/api/colmados/:id/formulario-whatsapp", requireAuth, async (c) => {
  const r = await negocioConfigurable(c, Number(c.req.param("id")));
  if ("error" in r) return r.error;
  const tec = { ...((r.colmado.tecnologiasHabilitadas as any) || {}) };
  const body = await cuerpo(c);
  const wabaId = typeof body.wabaId === "string" && /^\d{5,30}$/.test(body.wabaId) ? body.wabaId : String(tec.wabaId || "");
  if (!wabaId) return c.json({ error: "Falta la cuenta de WhatsApp (WABA) del negocio. Vuelve a conectar WhatsApp con Facebook." }, 400);
  const cred = credencialesMeta(c.env, r.colmado);
  if (!cred) return c.json({ error: "El negocio no tiene WhatsApp conectado." }, 400);
  const f = await crearFormularioPedido(cred, wabaId, r.colmado.nombre);
  if (!f.ok) return c.json({ error: `Meta no creó el formulario: ${f.error}` }, 502);
  Object.assign(tec, { wabaId, flowPedidoId: f.flowId, flowPedidoVersion: VERSION_FORMULARIO, flowPedidoError: null, flowPedidoErrorEn: null, formularioPedido: true });
  await r.db.update(colmados).set({ tecnologiasHabilitadas: tec }).where(eq(colmados.id, r.colmado.id));
  return c.json({ flowId: f.flowId, activo: true });
});

whatsappRoutes.put("/api/colmados/:id/formulario-whatsapp", requireAuth, async (c) => {
  const r = await negocioConfigurable(c, Number(c.req.param("id")));
  if ("error" in r) return r.error;
  const { activo } = await cuerpo(c);
  if (typeof activo !== "boolean") return c.json({ error: "Falta activo (sí o no)" }, 400);
  const tec = { ...((r.colmado.tecnologiasHabilitadas as any) || {}), formularioPedido: activo };
  if (activo && !tec.flowPedidoId) return c.json({ error: "Primero hay que crear el formulario." }, 400);
  await r.db.update(colmados).set({ tecnologiasHabilitadas: tec }).where(eq(colmados.id, r.colmado.id));
  return c.json({ activo });
});

whatsappRoutes.put("/api/colmados/:id/whatsapp-avisos", requireAuth, async (c) => {
  const r = await negocioConfigurable(c, Number(c.req.param("id")));
  if ("error" in r) return r.error;
  const { enCamino } = await cuerpo(c);
  if (typeof enCamino !== "boolean") return c.json({ error: "Falta enCamino (sí o no)" }, 400);
  const tecnologias = { ...((r.colmado.tecnologiasHabilitadas as any) || {}), avisoEnCamino: enCamino };
  await r.db.update(colmados).set({ tecnologiasHabilitadas: tecnologias }).where(eq(colmados.id, r.colmado.id));
  return c.json({ avisoEnCamino: enCamino });
});

// ---------- Meta: registro integrado ----------

// Público: el identificador de la app y el de configuración no son secretos; los usa el botón de Facebook.
whatsappRoutes.get("/api/meta/config", (c) => {
  const { META_APP_ID: appId, META_CONFIG_ID: configId } = c.env;
  const version = graphUrl("").split("/")[3];
  return c.json(appId && configId ? { configured: true, appId, configId, version } : { configured: false });
});

whatsappRoutes.post("/api/whatsapp/oauth/callback", requireAuth, async (c) => {
  const body = await cuerpo(c);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!code || !body.colmadoId) return c.json({ error: "Código y colmadoId requeridos" }, 400);
  const r = await negocioConfigurable(c, Number(body.colmadoId));
  if ("error" in r) return r.error;
  const { META_APP_ID: appId, META_APP_SECRET: appSecret } = c.env;
  if (!appId || !appSecret) return c.json({ error: "Meta App no configurado en el servidor" }, 500);

  // El secreto de la app va en el cuerpo de la petición, no en la dirección (el original lo ponía en la URL).
  const tokenRes = await http.fetch(graphUrl("oauth/access_token"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: appId, client_secret: appSecret, code }).toString(),
  }).catch(() => null);
  const token = (await tokenRes?.json().catch(() => null)) as any;
  if (!tokenRes?.ok || !token?.access_token) {
    console.error(`[whatsapp] Intercambio de código de Meta falló: HTTP ${tokenRes?.status ?? "sin respuesta"}`);
    return c.json({ error: token?.error?.message || "Error al obtener token" }, 400);
  }
  const accessToken = String(token.access_token);

  let phoneNumberId = typeof body.phoneNumberId === "string" && /^\d{5,30}$/.test(body.phoneNumberId) ? body.phoneNumberId : "";
  const wabaId = typeof body.wabaId === "string" && /^\d{5,30}$/.test(body.wabaId) ? body.wabaId : "";
  if (!phoneNumberId && wabaId) {
    const res = await http.fetch(graphUrl(`${wabaId}/phone_numbers`), { headers: { Authorization: `Bearer ${accessToken}` } }).catch(() => null);
    const telefonos = (await res?.json().catch(() => null)) as any;
    phoneNumberId = telefonos?.data?.[0]?.id ? String(telefonos.data[0].id) : "";
  }
  if (!phoneNumberId) return c.json({ error: "No se pudo obtener el Phone Number ID" }, 400);

  // Quién de Facebook conectó el número: si esa persona pide a Meta borrar sus datos, Meta manda ese identificador.
  const yo = await http.fetch(graphUrl("me?fields=id"), { headers: { Authorization: `Bearer ${accessToken}` } }).catch(() => null);
  const metaUsuarioId = String(((await yo?.json().catch(() => null)) as any)?.id ?? "");
  await updateColmadoWhatsappConfig(r.db, r.colmado.id, phoneNumberId, accessToken);
  // El número del negocio en Delywa pasa a ser el que se conectó (Meta lo da como display_phone_number).
  const datosNumero = await http.fetch(graphUrl(`${phoneNumberId}?fields=display_phone_number`), { headers: { Authorization: `Bearer ${accessToken}` } }).catch(() => null);
  const mostrado = soloDigitos(String(((await datosNumero?.json().catch(() => null)) as any)?.display_phone_number ?? ""));
  if (mostrado.length >= 8 && mostrado.length <= 15) await r.db.update(colmados).set({ whatsappNumero: mostrado }).where(eq(colmados.id, r.colmado.id));
  if (/^\d{5,30}$/.test(metaUsuarioId)) await r.db.update(colmados).set({ metaUsuarioId }).where(eq(colmados.id, r.colmado.id));

  // Lo que Meta pide después del registro integrado (Tech Provider): que la app reciba los avisos de esa
  // cuenta de WhatsApp (subscribed_apps) y registrar el número para la Cloud API con un PIN de 6 números.
  // Si falla, el número queda guardado igual y se dice qué falta; se puede volver a conectar.
  const avisos: string[] = [];
  const auth = { Authorization: `Bearer ${accessToken}` };
  if (wabaId) {
    const sus = await http.fetch(graphUrl(`${wabaId}/subscribed_apps`), { method: "POST", headers: auth }).catch(() => null);
    if (!sus?.ok) {
      console.error(`[whatsapp] subscribed_apps falló: HTTP ${sus?.status ?? "sin respuesta"}`);
      avisos.push("No se pudo activar la recepción de mensajes de esa cuenta de WhatsApp. Vuelve a conectar o avísale a la plataforma.");
    }
  } else {
    avisos.push("Meta no envió la cuenta de WhatsApp (WABA): la recepción de mensajes hay que activarla desde la plataforma.");
  }
  const pin = typeof body.pin === "string" && /^\d{6}$/.test(body.pin) ? body.pin : "";
  if (pin) {
    const reg = await http.fetch(graphUrl(`${phoneNumberId}/register`), {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", pin }),
    }).catch(() => null);
    if (!reg?.ok) {
      const err = (await reg?.json().catch(() => null)) as any;
      console.error(`[whatsapp] register falló: HTTP ${reg?.status ?? "sin respuesta"}`);
      avisos.push(`Meta no aceptó registrar el número${err?.error?.message ? `: ${String(err.error.message).slice(0, 200)}` : ""}. Si el número ya tenía un PIN de verificación en dos pasos, conéctalo otra vez con ese PIN.`);
    }
  } else {
    avisos.push("Falta el PIN de 6 números para registrar el número en la Cloud API.");
  }
  // DELYWA: se guarda la cuenta de WhatsApp y se crea el formulario de pedido en ella (2 mensajes por pedido).
  if (wabaId) {
    const [actual] = await r.db.select().from(colmados).where(eq(colmados.id, r.colmado.id));
    const tec = { ...((actual?.tecnologiasHabilitadas as any) || {}), wabaId };
    const f = await crearFormularioPedido({ accessToken }, wabaId, r.colmado.nombre);
    if (f.ok) { tec.flowPedidoId = f.flowId; tec.flowPedidoVersion = VERSION_FORMULARIO; tec.formularioPedido = true; }
    else avisos.push(`No se pudo crear el formulario de pedido: ${f.error.slice(0, 200)}. Se puede crear después en la página WhatsApp.`);
    await r.db.update(colmados).set({ tecnologiasHabilitadas: tec }).where(eq(colmados.id, r.colmado.id));
  }
  return c.json({ success: true, phoneNumberId, avisos, message: avisos.length ? "WhatsApp conectado, con pasos pendientes" : "WhatsApp conectado exitosamente" });
});

// Verificación del webhook de Meta. Sin token configurado no se verifica (el original aceptaba uno fijo de demostración).
whatsappRoutes.get("/api/webhook/whatsapp", (c) => {
  const esperado = c.env.WHATSAPP_VERIFY_TOKEN;
  const recibido = c.req.query("hub.verify_token") ?? "";
  if (esperado && c.req.query("hub.mode") === "subscribe" && timingSafeEqual(new TextEncoder().encode(recibido), new TextEncoder().encode(esperado))) {
    return c.text(c.req.query("hub.challenge") ?? "", 200);
  }
  return c.body(null, 403);
});

// ---------- Meta: eliminación de datos ----------

function base64UrlABytes(texto: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(texto)) return null;
  try {
    return Uint8Array.from(atob(texto.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
  } catch { return null; }
}

/** Valida el signed_request de Meta (HMAC-SHA256 con el secreto de la app) y devuelve el usuario. */
export async function verificarSignedRequest(signedRequest: unknown, appSecret: string | undefined): Promise<{ userId: string } | null> {
  if (!appSecret || typeof signedRequest !== "string") return null;
  const partes = signedRequest.split(".");
  if (partes.length !== 2) return null;
  const firma = base64UrlABytes(partes[0]);
  const datos = base64UrlABytes(partes[1]);
  if (!firma || !datos) return null;
  const clave = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  if (!(await crypto.subtle.verify("HMAC", clave, firma, new TextEncoder().encode(partes[1])))) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(datos));
    return typeof payload?.user_id === "string" && payload.user_id.trim() ? { userId: payload.user_id.trim() } : null;
  } catch { return null; }
}

/** Borra conversaciones, mensajes y chats web de ese número en un solo batch. */
/**
 * Meta manda el identificador del usuario de Facebook que usó la app: es quien conectó el WhatsApp de un
 * negocio con el registro integrado. Se borra esa conexión (token, número y cuenta de Meta). Si además el
 * identificador fuera un número de teléfono, se borran las conversaciones de ese número (como antes).
 */
async function borrarDatosDeWhatsapp(db: Db, numero: string): Promise<{ conversaciones: number; mensajes: number; conexiones: number }> {
  const conectados = /^\d{5,30}$/.test(numero)
    ? await db.select({ id: colmados.id }).from(colmados).where(eq(colmados.metaUsuarioId, numero))
    : [];
  for (const n of conectados) {
    await db.update(colmados).set({ whatsappAccessToken: null, whatsappPhoneNumberId: null, metaUsuarioId: null }).where(eq(colmados.id, n.id));
  }
  const conexiones = conectados.length;
  const digitos = soloDigitos(numero);
  if (digitos.length < 7 || digitos.length > 15) return { conversaciones: 0, mensajes: 0, conexiones };
  const coincide = (columna: any) => sql`replace(replace(replace(replace(${columna}, '+', ''), '-', ''), ' ', ''), '.', '') = ${digitos}`;
  const convs = (await db.select({ id: whatsappConversaciones.id }).from(whatsappConversaciones).where(coincide(whatsappConversaciones.clienteWhatsapp))).map((x) => x.id).slice(0, 90);
  const sesiones = await db.select({ sessionId: chatWebSesiones.sessionId }).from(chatWebSesiones)
    .where(convs.length ? sql`${coincide(chatWebSesiones.clienteWhatsapp)} or ${inArray(chatWebSesiones.conversacionId, convs)}` : coincide(chatWebSesiones.clienteWhatsapp));
  const ids = sesiones.map((s) => s.sessionId).slice(0, 90);
  const [{ n }] = convs.length
    ? await db.select({ n: sql<number>`count(*)` }).from(whatsappMensajes).where(inArray(whatsappMensajes.conversacionId, convs))
    : [{ n: 0 }];
  const sentencias = [
    ...(ids.length ? [db.delete(chatWebMensajes).where(inArray(chatWebMensajes.sessionId, ids)), db.delete(chatWebSesiones).where(inArray(chatWebSesiones.sessionId, ids))] : []),
    ...(convs.length ? [db.delete(whatsappMensajes).where(inArray(whatsappMensajes.conversacionId, convs)), db.delete(whatsappConversaciones).where(inArray(whatsappConversaciones.id, convs))] : []),
  ];
  if (sentencias.length) await db.batch(sentencias as any);
  return { conversaciones: convs.length, mensajes: Number(n), conexiones };
}

whatsappRoutes.post("/api/webhook/data-deletion", async (c) => {
  const db = getDb(c.env.DB);
  // Meta lo envía como formulario; también se acepta JSON.
  const tipo = c.req.header("Content-Type") ?? "";
  const signedRequest = tipo.includes("json") ? (await cuerpo(c)).signed_request : (await c.req.parseBody().catch(() => ({} as Record<string, unknown>))).signed_request;
  if (!signedRequest) return c.json({ error: "Missing signed_request" }, 400);
  const firmado = await verificarSignedRequest(signedRequest, c.env.META_APP_SECRET?.trim());
  if (!firmado) return c.json({ error: "Invalid signed_request" }, 400);

  // Meta puede reenviar la misma petición: solo se procesa una vez.
  const huella = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(signedRequest))))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const nuevo = await db.insert(metaWebhookEventos).values({ eventId: `data-deletion:${huella}` }).onConflictDoNothing().returning();
  if (!nuevo.length) return c.json({ success: true, duplicate: true });

  const confirmationCode = `del_${crypto.randomUUID().replaceAll("-", "")}`;
  await db.insert(solicitudesEliminacion).values({ confirmationCode, userId: firmado.userId, estado: "pending" });
  const datosEliminados = await borrarDatosDeWhatsapp(db, firmado.userId);
  await db.update(solicitudesEliminacion).set({ estado: "completed", datosEliminados, fechaCompletado: new Date() })
    .where(eq(solicitudesEliminacion.confirmationCode, confirmationCode));
  return c.json({ url: `${urlPublica(c.env, new URL(c.req.url).origin)}/deletion-status/${confirmationCode}`, confirmation_code: confirmationCode });
});

whatsappRoutes.get("/api/deletion-status/:confirmationCode", async (c) => {
  const [s] = await getDb(c.env.DB).select().from(solicitudesEliminacion).where(eq(solicitudesEliminacion.confirmationCode, c.req.param("confirmationCode")));
  if (!s) return c.json({ error: "Deletion request not found" }, 404);
  return c.json({ confirmation_code: s.confirmationCode, status: s.estado, requested_at: s.fechaSolicitud, completed_at: s.fechaCompletado, data_deleted: s.datosEliminados });
});
