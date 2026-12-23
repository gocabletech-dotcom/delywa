import { and, count, eq } from "drizzle-orm";
import { pedidos, whatsappBotSesiones, whatsappMensajes, type ChatWebSesion, type Colmado, type WhatsappConversacion } from "@shared/schema";
import { buscarRestringido, respuestaRestringidoWhatsApp } from "@shared/restringidos";
import type { Env } from "../env";
import type { Db } from "../db";
import { llaveOpenAI } from "../lib/integraciones";
import type { ResultadoMeta } from "../lib/whatsapp";
import { getProductosRestringidos, getMenuProductos } from "../storage/menu";
import { addMensaje, getClienteByWhatsapp } from "../storage/conversaciones";
import { atenderChat, pedidoDesdeFormulario, type Entrada, type Respuesta } from "./motor";
import { esSaludo, saludoPorHora } from "./intenciones";
import { leerPedido } from "./productos";
import type { DatosFormulario } from "./formulario";
import { getColmadoTimezone } from "../storage/colmados";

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
  /** Mensaje con el botón que abre el formulario de pedido. */
  formulario?: (p: { flowId: string; token: string; texto: string; productosInicial: string }) => Promise<ResultadoMeta>;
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
    pagoFormulario: Boolean((datos as any).pagoFormulario),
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
type Base = { env: Env; db: Db; colmado: Colmado; conversacion: WhatsappConversacion; telefono: string; enlaceChatWeb: string; salida: Salida };

/** Sesión de esta conversación lista para el bot (con su guardado). */
async function prepararSesion(p: Base) {
  const { db, colmado, conversacion, telefono } = p;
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
  return { fila, datos: pendiente, sesion, guardar, respuestasPrevias };
}

/** Envía las respuestas (juntas donde se puede) y las deja en el panel con lo que pasó en Meta. */
async function enviarRespuestas(p: Base, respuestas: Respuesta[]) {
  for (const r of juntarRespuestas(respuestas)) {
    const texto = textoParaWhatsApp(r.texto);
    const pideUbicacion = r.opciones?.some((o) => o.accion === "ubicacion");
    const botones = (r.opciones ?? []).filter((o) => !o.accion).map((o) => o.texto);
    // Primero se envía y después se guarda con lo que pasó: en Chats se ve si le llegó o por qué no.
    const envio = await conReintento(() => pideUbicacion ? p.salida.pedirUbicacion(texto)
      : botones.length && texto.length <= 1000 ? p.salida.botones(texto, botones) : p.salida.texto(texto));
    await guardarEnvio(p, texto, envio);
  }
}

async function guardarEnvio(p: Base, texto: string, envio: ResultadoMeta) {
  await addMensaje(p.db, p.conversacion.id, "assistant", texto, envio.ok
    ? { metaId: envio.id ?? null, estadoEnvio: "enviado" }
    : { estadoEnvio: "fallido", errorEnvio: envio.error ?? "Meta no lo aceptó" });
}

export async function atenderWhatsApp(p: Base & { entrada: Entrada }): Promise<Respuesta[]> {
  const { env, db, colmado, conversacion } = p;
  const { sesion, guardar, respuestasPrevias } = await prepararSesion(p);
  const respuestas = await atenderChat({
    env, db, colmado, sesion, respuestasPrevias, aparatoConocido: true,
    canal: "whatsapp", guardar, enlaceChatWeb: p.enlaceChatWeb, sinGuardarMensajes: true,
  }, p.entrada);
  const finales = await aplicarReglasMeta(db, colmado, sesion, respuestas, p.enlaceChatWeb, guardar);
  await guardar({ respuestas: respuestasPrevias + finales.length });
  // En el panel queda lo que escribió el cliente y lo que de verdad se le envió.
  const recibido = p.entrada.tipo === "texto" ? p.entrada.texto.trim() : "[Ubicación compartida 📍]";
  if (recibido) await addMensaje(db, conversacion.id, "user", recibido, { audioUrl: p.entrada.tipo === "texto" ? p.entrada.audioUrl : undefined });
  await enviarRespuestas(p, finales);
  return finales;
}

// ---------- DELYWA: formulario de pedido (WhatsApp Flows) ----------

/** El negocio tiene el formulario creado y encendido. */
export function formularioDe(colmado: Pick<Colmado, "tecnologiasHabilitadas">): string | null {
  const t = (colmado.tecnologiasHabilitadas as any) || {};
  return t.flowPedidoId && t.formularioPedido !== false ? String(t.flowPedidoId) : null;
}

/** Minutos que se espera a que llene el formulario antes de volver a mandarlo. */
export const MINUTOS_FORMULARIO = 30;

/**
 * Si este mensaje se contesta con el formulario (en vez del bot por pasos): cuando empieza un pedido
 * (saluda o ya escribe productos) y no hay nada anotado ni un pedido en curso.
 * Si ya se le mandó hace poco y escribe, el bot por pasos le sigue la conversación.
 */
export async function atenderConFormulario(p: Base & { texto: string; flowId: string }): Promise<boolean> {
  const { db, colmado, conversacion, telefono } = p;
  const { datos, guardar, respuestasPrevias } = await prepararSesion(p);
  const anotado = Array.isArray(datos.productosCapturados) && (datos.productosCapturados as any[]).length > 0;
  let libre = !anotado && ["inicial", "tomando_pedido", undefined, null].includes(datos.estadoConversacion as any);
  // Pedido anterior ya terminado: lo anotado era de ese pedido, se empieza de nuevo.
  if (datos.estadoConversacion === "pedido_creado" && datos.pedidoId) {
    const [pedido] = await db.select({ estado: pedidos.estado }).from(pedidos).where(eq(pedidos.id, Number(datos.pedidoId)));
    libre = !pedido || ["entregado", "cancelado", "retorno"].includes(pedido.estado);
  }
  if (!libre) return false;
  const reciente = (datos as any).formularioEnviado && Date.now() - Number((datos as any).formularioEnviado) < MINUTOS_FORMULARIO * 60_000;
  if (reciente) return false;
  const productos = leerPedido(p.texto, new Map());
  if (!esSaludo(p.texto) && !productos.length && !/\b(pedir|pedido|orden|ordenar|quiero|necesito|mandame|mándame|traeme|tráeme)\b/i.test(p.texto)) return false;

  const timezone = await getColmadoTimezone(db, colmado).catch(() => "America/Santo_Domingo");
  const prellenado = productos.length ? p.texto.trim() : "";
  const texto = `${saludoPorHora(timezone)} 👋 Bienvenido a *${colmado.nombre}*.\n\n`
    + (prellenado ? "Ya puse lo que me escribiste. Toca «Hacer pedido», revisa y completa a dónde te lo llevamos y cómo pagas. 🛵"
      : "Toca «Hacer pedido» y escribe todo de una vez: lo que necesitas, a dónde te lo llevamos y cómo pagas. 🛵");
  const token = `ped-${colmado.id}-${conversacion.id}-${Date.now().toString(36)}`;
  await addMensaje(db, conversacion.id, "user", p.texto.trim());
  const envio = await conReintento(() => p.salida.formulario!({ flowId: p.flowId, token, texto, productosInicial: prellenado }));
  await guardarEnvio(p, `${texto}\n\n[Formulario de pedido]`, envio);
  if (!envio.ok) return true; // ya quedó el error en el panel; no se le manda más
  await guardar({ respuestas: respuestasPrevias + 1, formularioEnviado: Date.now(), estadoConversacion: "tomando_pedido", productosCapturados: [], pedidoId: null } as any);
  void telefono;
  return true;
}

/** El cliente envió el formulario: se crea el pedido sin más mensajes (salvo lo que haga falta). */
export async function recibirFormulario(p: Base & { datos: DatosFormulario }): Promise<void> {
  const { env, db, colmado, conversacion } = p;
  const { sesion, guardar, respuestasPrevias } = await prepararSesion(p);
  const d = p.datos;
  await addMensaje(db, conversacion.id, "user",
    `📝 Formulario de pedido:\n${d.productos}\n📍 ${d.entrega === "otra" ? d.direccion || "Otra dirección" : "A mi casa"}\n💵 ${d.pago}${d.monto ? ` (paga con ${d.monto})` : ""}`);

  // Reglas de Meta: lo que sea alcohol o tabaco se quita y se le manda al chat web.
  const lista = [
    ...(await getProductosRestringidos(db)).filter((x) => x.activo),
    ...(await getMenuProductos(db, colmado.id)).filter((x) => x.noWhatsapp).map((x) => ({ palabraClave: x.nombre })),
  ];
  const pedazos = d.productos.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
  const permitidos = pedazos.filter((x) => !buscarRestringido(x, lista));
  const respuestas: Respuesta[] = [];
  if (permitidos.length < pedazos.length) respuestas.push({ texto: respuestaRestringidoWhatsApp(p.enlaceChatWeb) });
  if (!permitidos.length) { await enviarRespuestas(p, respuestas); return; }

  const r = await pedidoDesdeFormulario({
    env, db, colmado, sesion, respuestasPrevias, aparatoConocido: true,
    canal: "whatsapp", guardar, enlaceChatWeb: p.enlaceChatWeb, sinGuardarMensajes: true,
  }, { ...d, productos: permitidos.join(", ") });
  // Pedido creado: no se manda resumen (el formulario ya lo mostró y el colmado confirma el total).
  // Solo si paga por transferencia (cómo pagar) o si falta la ubicación.
  if (!r.creado || d.pago === "transferencia") respuestas.push(...r.respuestas.slice(0, 1));
  await guardar({ respuestas: respuestasPrevias + respuestas.length, formularioEnviado: null } as any);
  if (respuestas.length) await enviarRespuestas(p, respuestas);
}
