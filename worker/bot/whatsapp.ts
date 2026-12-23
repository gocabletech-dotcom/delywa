import { and, count, eq } from "drizzle-orm";
import { whatsappBotSesiones, whatsappMensajes, type ChatWebSesion, type Colmado, type WhatsappConversacion } from "@shared/schema";
import { buscarRestringido, respuestaRestringidoWhatsApp } from "@shared/restringidos";
import type { Env } from "../env";
import type { Db } from "../db";
import { llaveOpenAI } from "../lib/integraciones";
import type { ResultadoMeta } from "../lib/whatsapp";
import { getProductosRestringidos, getMenuProductos } from "../storage/menu";
import { addMensaje, getClienteByWhatsapp } from "../storage/conversaciones";
import { atenderChat, type Entrada, type Respuesta } from "./motor";

// DELYWA fase 2: el bot por pasos del chat web (worker/bot/motor.ts) atiende también WhatsApp.
// Sin OpenAI: reglas y, solo cuando no entiende, la IA gratis de Cloudflare.
// Encima van las reglas de Meta: nada de alcohol ni tabaco, nada de números de cuenta.

export type ModoBot = "pasos" | "openai";

/** Qué bot atiende el WhatsApp del negocio. Sin elegir: por pasos si no hay llave de OpenAI. */
export function modoBotWhatsApp(env: Env, colmado: Pick<Colmado, "id" | "tecnologiasHabilitadas">): ModoBot {
  const elegido = (colmado.tecnologiasHabilitadas as any)?.botWhatsapp;
  if (elegido === "pasos" || elegido === "openai") return elegido;
  return llaveOpenAI(env, colmado.id) ? "openai" : "pasos";
}

/** Tras tantas horas sin escribir, lo que estaba anotando (sin pedido hecho) se empieza de nuevo. */
export const HORAS_PARA_REINICIAR = 6;

export type Salida = {
  texto: (t: string) => Promise<ResultadoMeta>;
  botones: (t: string, botones: string[]) => Promise<ResultadoMeta>;
  pedirUbicacion: (t: string) => Promise<ResultadoMeta>;
};

/** Si Meta no respondió o falló de su lado, se intenta una vez más. */
async function conReintento(enviar: () => Promise<ResultadoMeta>): Promise<ResultadoMeta> {
  const r = await enviar();
  if (r.ok || !r.reintentable) return r;
  await new Promise((ok) => setTimeout(ok, 1500));
  return enviar();
}

type Datos = Partial<ChatWebSesion> & { respuestas?: number };

const CAMPOS_REINICIO: Datos = {
  productosCapturados: [] as any, estadoConversacion: "inicial", estado: "activa", pedidoId: null, metodoPagoSeleccionado: null,
  montoPagoCliente: null, clienteDireccion: null, clienteLatitud: null, clienteLongitud: null, destinoGuardado: null, respuestas: 0,
};

async function abrirSesion(db: Db, colmado: Colmado, conversacion: WhatsappConversacion, telefono: string) {
  let [fila] = await db.select().from(whatsappBotSesiones).where(eq(whatsappBotSesiones.conversacionId, conversacion.id));
  if (!fila) {
    [fila] = await db.insert(whatsappBotSesiones).values({ colmadoId: colmado.id, conversacionId: conversacion.id, clienteWhatsapp: telefono, datos: {} })
      .onConflictDoNothing().returning();
    if (!fila) [fila] = await db.select().from(whatsappBotSesiones).where(eq(whatsappBotSesiones.conversacionId, conversacion.id));
  }
  let datos = { ...(fila.datos as Datos) };
  // Mucho tiempo sin escribir y sin pedido hecho: se empieza de nuevo (con saludo).
  const horas = (Date.now() - new Date(fila.fechaUltimaActividad).getTime()) / 3_600_000;
  if (horas > HORAS_PARA_REINICIAR && datos.estadoConversacion !== "pedido_creado") datos = { ...datos, ...CAMPOS_REINICIO };
  return { fila, datos };
}

/** Una sesión del chat web armada con lo guardado de esta conversación de WhatsApp. */
function comoSesion(fila: typeof whatsappBotSesiones.$inferSelect, datos: Datos, nombre: string | null, conversacionId: number): ChatWebSesion {
  return {
    id: fila.id, sessionId: `wa-${fila.id}`, colmadoId: fila.colmadoId, clienteNombre: nombre, clienteWhatsapp: fila.clienteWhatsapp,
    clienteDireccion: datos.clienteDireccion ?? null, clienteLatitud: datos.clienteLatitud ?? null, clienteLongitud: datos.clienteLongitud ?? null,
    estado: datos.estado ?? "activa", estadoConversacion: datos.estadoConversacion ?? "inicial", productosCapturados: (datos.productosCapturados as any) ?? [],
    pedidoId: datos.pedidoId ?? null, conversacionId, metodoPagoSeleccionado: datos.metodoPagoSeleccionado ?? null, montoPagoCliente: datos.montoPagoCliente ?? null,
    devueltaCalculada: datos.devueltaCalculada ?? null, totalEstimado: datos.totalEstimado ?? null, aparato: null, destinoGuardado: datos.destinoGuardado ?? null,
    fechaCreacion: fila.fechaCreacion, fechaUltimaActividad: fila.fechaUltimaActividad,
  } as ChatWebSesion;
}

/** En WhatsApp no hay «botón de abajo»: se dice cómo hacerlo con el clip 📎. */
export function textoParaWhatsApp(t: string): string {
  return t
    .replace(/con el botón de abajo/gi, "aquí mismo (📎 → Foto)")
    .replace(/con el botón ➕ o 📷/gi, "aquí mismo (📎 → Foto)")
    .replace(/toca «📍 Enviar mi ubicación»/gi, "toca «Enviar ubicación» o 📎 → Ubicación");
}

/**
 * Última revisión antes de responder por WhatsApp: si algo anotado o algún texto nombra alcohol
 * o tabaco (por ejemplo, la IA entendió «una fría»), se quita y se manda al chat web.
 */
async function aplicarReglasMeta(db: Db, colmado: Colmado, sesion: ChatWebSesion, respuestas: Respuesta[], enlace: string, guardar: (c: Datos) => Promise<void>) {
  const lista = [
    ...(await getProductosRestringidos(db)).filter((p) => p.activo),
    ...(await getMenuProductos(db, colmado.id)).filter((p) => p.noWhatsapp).map((p) => ({ palabraClave: p.nombre })),
  ];
  const anotados = (sesion.productosCapturados as any[] | null) ?? [];
  const quedan = anotados.filter((p) => !buscarRestringido(String(p?.nombre ?? ""), lista));
  let hubo = quedan.length < anotados.length;
  if (hubo) await guardar({ productosCapturados: quedan as any });
  const limpias: Respuesta[] = [];
  for (const r of respuestas) {
    const lineas = r.texto.split("\n");
    const buenas = lineas.filter((l) => !buscarRestringido(l, lista));
    if (buenas.length < lineas.length) hubo = true;
    const texto = buenas.join("\n").trim();
    if (texto) limpias.push({ ...r, texto });
  }
  if (!hubo) return respuestas;
  return [{ texto: respuestaRestringidoWhatsApp(enlace) }, ...limpias];
}

/**
 * DELYWA: por WhatsApp cada mensaje lo cobra Meta. Las respuestas seguidas se juntan en uno
 * («📍 Recibí tu ubicación» + «¿Cómo vas a pagar?» = 1 mensaje). Se cortan solo donde hay botones
 * (cada mensaje lleva un solo juego) o si el texto quedaría muy largo para un mensaje con botones.
 */
export function juntarRespuestas(respuestas: Respuesta[]): Respuesta[] {
  const salida: Respuesta[] = [];
  let pendiente: string[] = [];
  for (const r of respuestas) {
    const texto = [...pendiente, r.texto].join("\n\n");
    if (r.opciones?.length) {
      if (texto.length <= 1000) { salida.push({ ...r, texto }); pendiente = []; }
      else { if (pendiente.length) salida.push({ texto: pendiente.join("\n\n") }); salida.push(r); pendiente = []; }
    } else pendiente.push(r.texto);
  }
  if (pendiente.length) salida.push({ texto: pendiente.join("\n\n") });
  return salida;
}

/** Atiende un mensaje de WhatsApp con el bot por pasos y envía las respuestas. Devuelve lo que se envió. */
export async function atenderWhatsApp(p: {
  env: Env; db: Db; colmado: Colmado; conversacion: WhatsappConversacion; telefono: string;
  entrada: Entrada; enlaceChatWeb: string; salida: Salida;
}): Promise<Respuesta[]> {
  const { env, db, colmado, conversacion, telefono, salida } = p;
  const { fila, datos } = await abrirSesion(db, colmado, conversacion, telefono);
  const cliente = await getClienteByWhatsapp(db, colmado.id, telefono);
  const nombre = (conversacion.clienteNombre && conversacion.clienteNombre !== "Cliente" ? conversacion.clienteNombre : null) || cliente?.nombre || null;
  const sesion = comoSesion(fila, datos, nombre, conversacion.id);

  let pendiente: Datos = { ...datos };
  const guardar = async (cambios: Datos) => {
    pendiente = { ...pendiente, ...cambios };
    Object.assign(sesion, cambios);
    await db.update(whatsappBotSesiones).set({ datos: pendiente as any, fechaUltimaActividad: new Date() }).where(eq(whatsappBotSesiones.id, fila.id));
  };
  await guardar({}); // fecha de actividad (y el reinicio por inactividad, si hubo)

  const respuestasPrevias = datos.respuestas
    ?? (await db.select({ n: count() }).from(whatsappMensajes).where(and(eq(whatsappMensajes.conversacionId, conversacion.id), eq(whatsappMensajes.rol, "assistant"))))[0].n;

  const respuestas = await atenderChat({
    env, db, colmado, sesion, respuestasPrevias, aparatoConocido: true,
    canal: "whatsapp", guardar, enlaceChatWeb: p.enlaceChatWeb, sinGuardarMensajes: true,
  }, p.entrada);
  const finales = await aplicarReglasMeta(db, colmado, sesion, respuestas, p.enlaceChatWeb, guardar);
  await guardar({ respuestas: respuestasPrevias + finales.length });

  // En el panel queda lo que escribió el cliente y lo que de verdad se le envió.
  const recibido = p.entrada.tipo === "texto" ? p.entrada.texto.trim() : "[Ubicación compartida 📍]";
  if (recibido) await addMensaje(db, conversacion.id, "user", recibido, { audioUrl: p.entrada.tipo === "texto" ? p.entrada.audioUrl : undefined });
  for (const r of juntarRespuestas(finales)) {
    const texto = textoParaWhatsApp(r.texto);
    const pideUbicacion = r.opciones?.some((o) => o.accion === "ubicacion");
    const botones = (r.opciones ?? []).filter((o) => !o.accion).map((o) => o.texto);
    // Primero se envía y después se guarda con lo que pasó: en Chats se ve si le llegó o por qué no.
    const envio = await conReintento(() => pideUbicacion ? salida.pedirUbicacion(texto)
      : botones.length && texto.length <= 1000 ? salida.botones(texto, botones) : salida.texto(texto));
    await addMensaje(db, conversacion.id, "assistant", texto, envio.ok
      ? { metaId: envio.id ?? null, estadoEnvio: "enviado" }
      : { estadoEnvio: "fallido", errorEnvio: envio.error ?? "Meta no lo aceptó" });
  }
  return finales;
}
