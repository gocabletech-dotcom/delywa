import { Hono } from "hono";
import { desc, eq, inArray, or } from "drizzle-orm";
import { chatWebMensajes, chatWebSesiones, clientes, pedidos, solicitudesPrivacidad, whatsappConversaciones, whatsappMensajes } from "@shared/schema";
import type { AppEnv } from "../env";
import { getDb } from "../db";
import { requireAdmin, requireAuth } from "../lib/auth";
import { permitirEvento } from "../lib/rate-limit";
import { SOPORTE, correoListo, enviarCorreo, escHtml, plantillaCorreo } from "../lib/correo";
import { sumarDiasHabiles } from "../lib/fechas";
import { mismoTelefono, soloDigitos } from "../lib/telefono";

// «Tus derechos» (/derechos): cualquiera puede pedir acceso, rectificación, eliminación u oposición
// sobre sus datos (Ley 172-13). Cada solicitud recibe un número de caso, se avisa por correo y la
// plataforma le da seguimiento en Plataforma → Privacidad. Plazo de respuesta: 10 días hábiles.
export const privacidadRoutes = new Hono<AppEnv>();

export const DIAS_HABILES_RESPUESTA = 10;
const HORA = 60 * 60 * 1000;
const TIPOS = {
  acceso: "Ver mis datos (acceso)",
  rectificacion: "Corregir mis datos (rectificación)",
  eliminacion: "Borrar mis datos (cancelación)",
  oposicion: "Oponerme a que usen mis datos",
  otro: "Otra consulta de privacidad",
} as const;
type Tipo = keyof typeof TIPOS;
const ESTADOS = ["nueva", "en_proceso", "resuelta", "rechazada"] as const;

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function nuevoCaso(): string {
  const hoy = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const azar = Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
  return `P${hoy}-${azar}`;
}

privacidadRoutes.post("/api/privacidad/solicitud", async (c) => {
  const db = getDb(c.env.DB);
  const ip = c.req.header("CF-Connecting-IP") ?? "sin-ip";
  if (!(await permitirEvento(db, `privacidad:${ip}`, 5, HORA))) {
    return c.json({ error: `Ya recibimos varias solicitudes desde esta conexión. Escríbenos a ${SOPORTE}.` }, 429);
  }
  const b = ((await c.req.json().catch(() => null)) || {}) as Record<string, unknown>;
  const tipo = texto(b.tipo, 20) as Tipo;
  if (!(tipo in TIPOS)) return c.json({ error: "Elige qué quieres pedir" }, 400);
  const nombre = texto(b.nombre, 80);
  if (!nombre) return c.json({ error: "Escribe tu nombre" }, 400);
  const correo = texto(b.correo, 120).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) return c.json({ error: "Escribe un correo válido" }, 400);
  if (b.declaro !== true) return c.json({ error: "Marca la casilla que confirma que eres la persona o su representante" }, 400);
  const telefono = texto(b.telefono, 25).replace(/[^\d+ ()-]/g, "") || null;
  const negocio = texto(b.negocio, 80) || null;
  const detalle = texto(b.detalle, 1500) || null;

  const caso = nuevoCaso();
  const [fila] = await db.insert(solicitudesPrivacidad).values({ caso, tipo, nombre, correo, telefono, negocio, detalle }).returning();
  const vence = sumarDiasHabiles(fila.fecha, DIAS_HABILES_RESPUESTA);
  const venceTexto = vence.toLocaleDateString("es-DO", { dateStyle: "long", timeZone: "America/Santo_Domingo" });

  if (correoListo(c.env)) {
    const avisar = async () => {
      const filas: Array<[string, string]> = [["Caso", caso], ["Pide", TIPOS[tipo]], ["Nombre", nombre], ["Correo", correo], ["Teléfono", telefono ?? "-"], ["Negocio", negocio ?? "-"], ["Detalles", detalle ?? "-"]];
      const tabla = `<table cellpadding="6" style="border-collapse:collapse">${filas.map(([k, v]) => `<tr><td style="color:#64748b">${escHtml(k)}</td><td><b>${escHtml(v)}</b></td></tr>`).join("")}</table>`;
      await enviarCorreo(c.env, {
        para: SOPORTE, responder: correo, asunto: `[Privacidad] ${TIPOS[tipo]} · caso ${caso}`,
        html: plantillaCorreo("Nueva solicitud de privacidad", `<p>Plazo para responder: <b>${escHtml(venceTexto)}</b> (${DIAS_HABILES_RESPUESTA} días hábiles).</p>${tabla}${negocio ? "<p>Si es cliente de un negocio de Delywa, avísale al negocio (es el responsable) y ayúdalo a responder.</p>" : ""}`),
      });
      await enviarCorreo(c.env, {
        para: correo, asunto: `Recibimos tu solicitud de privacidad · caso ${caso}`,
        html: plantillaCorreo("Recibimos tu solicitud", `<p>Hola ${escHtml(nombre)},</p><p>Recibimos tu solicitud: <b>${escHtml(TIPOS[tipo])}</b>. Tu número de caso es <b>${escHtml(caso)}</b>.</p><p>Te responderemos a más tardar el <b>${escHtml(venceTexto)}</b> (${DIAS_HABILES_RESPUESTA} días hábiles). Podemos pedirte que confirmes tu identidad.</p><p>Si tienes preguntas, responde a este correo.</p>`),
      });
    };
    // El correo nunca debe tumbar la solicitud: ya quedó guardada con su número de caso.
    c.executionCtx.waitUntil(avisar().catch((err) => console.error("[privacidad] no se pudo avisar:", err instanceof Error ? err.message : err)));
  }
  return c.json({ ok: true, caso, responderAntes: vence.toISOString().slice(0, 10) }, 201);
});

privacidadRoutes.get("/api/admin/privacidad", requireAuth, requireAdmin, async (c) => {
  const db = getDb(c.env.DB);
  const filas = await db.select().from(solicitudesPrivacidad).orderBy(desc(solicitudesPrivacidad.id)).limit(300);
  const ahora = Date.now();
  const casos = filas.map((f) => {
    const vence = sumarDiasHabiles(f.fecha, DIAS_HABILES_RESPUESTA);
    const abierto = f.estado === "nueva" || f.estado === "en_proceso";
    return { ...f, vence: vence.toISOString().slice(0, 10), diasRestantes: abierto ? Math.ceil((vence.getTime() - ahora) / 86_400_000) : null };
  });
  return c.json({ casos, abiertos: casos.filter((x) => x.estado === "nueva" || x.estado === "en_proceso").length });
});

privacidadRoutes.patch("/api/admin/privacidad/:id", requireAuth, requireAdmin, async (c) => {
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  const [actual] = Number.isInteger(id) ? await db.select().from(solicitudesPrivacidad).where(eq(solicitudesPrivacidad.id, id)) : [];
  if (!actual) return c.json({ error: "Ese caso no existe" }, 404);
  const b = ((await c.req.json().catch(() => null)) || {}) as Record<string, unknown>;
  const estado = b.estado === undefined ? actual.estado : (b.estado as (typeof ESTADOS)[number]);
  if (!ESTADOS.includes(estado)) return c.json({ error: "Estado no válido" }, 400);
  const cerrado = estado === "resuelta" || estado === "rechazada";
  await db.update(solicitudesPrivacidad).set({
    estado,
    nota: b.nota === undefined ? actual.nota : texto(b.nota, 2000),
    atendidaAt: cerrado ? actual.atendidaAt ?? new Date() : null,
  }).where(eq(solicitudesPrivacidad.id, id));
  return c.json({ ok: true });
});

/**
 * Exportación para el derecho de acceso: todo lo que Delywa guarda de un número de teléfono
 * (clientes, pedidos, conversaciones y chat web). Solo lee; no borra ni cambia nada.
 * Quien responde la solicitud debe verificar antes que quien escribe es el dueño del número.
 */
privacidadRoutes.get("/api/admin/privacidad/datos", requireAuth, requireAdmin, async (c) => {
  const telefono = c.req.query("telefono") ?? "";
  if (soloDigitos(telefono).length < 7) return c.json({ error: "Escribe un teléfono válido (mínimo 7 números)." }, 400);
  const db = getDb(c.env.DB);
  // En RD y PR el número se guarda con o sin el 1 inicial: se buscan las dos formas.
  const digitos = soloDigitos(telefono);
  const variantes = digitos.length === 10 ? [digitos, `1${digitos}`] : digitos.length === 11 && digitos.startsWith("1") ? [digitos, digitos.slice(1)] : [digitos];
  const coincide = (col: Parameters<typeof mismoTelefono>[0]) => or(...variantes.map((v) => mismoTelefono(col, v)))!;
  const [filasClientes, filasPedidos, conversaciones, sesiones] = await Promise.all([
    db.select().from(clientes).where(coincide(clientes.whatsappNumero)),
    db.select().from(pedidos).where(coincide(pedidos.clienteWhatsapp)),
    db.select().from(whatsappConversaciones).where(coincide(whatsappConversaciones.clienteWhatsapp)),
    db.select().from(chatWebSesiones).where(coincide(chatWebSesiones.clienteWhatsapp)),
  ]);
  const idsConv = conversaciones.map((x) => x.id);
  const idsSesion = sesiones.map((x) => x.sessionId);
  const [mensajesWhatsapp, mensajesChat] = await Promise.all([
    idsConv.length ? db.select().from(whatsappMensajes).where(inArray(whatsappMensajes.conversacionId, idsConv)) : [],
    idsSesion.length ? db.select().from(chatWebMensajes).where(inArray(chatWebMensajes.sessionId, idsSesion)) : [],
  ]);
  return c.json({
    generado: new Date().toISOString(),
    telefono: soloDigitos(telefono),
    clientes: filasClientes, pedidos: filasPedidos, conversaciones, mensajesWhatsapp, sesionesChat: sesiones, mensajesChat,
  });
});
