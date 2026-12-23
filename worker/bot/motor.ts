import { aplicarCargosAlPedido } from "../lib/cargos";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { mismoTelefono } from "../lib/telefono";
import { conocimientoParaPrompt } from "../lib/conocimiento";
import { botNoEntendidos, botRegistro, chatWebSesiones, clienteDirecciones, clientes, diccionarioJerga, menuProductos, pedidos, type ChatWebSesion, type Colmado } from "@shared/schema";
import { textoCuentas } from "../lib/transferencia";
import { textoTransferenciaWhatsApp } from "../lib/politica-meta";
import { getMetodosPago } from "../storage/catalogos";
import { tieneFuncion } from "../lib/plan";
import type { Env } from "../env";
import type { Db } from "../db";
import { isColmadoAbierto } from "../lib/horario";
import { aprenderJerga, diccionarioDelPais, normalizar, paisDelColmado } from "../lib/jerga";
import { avisarNegocio } from "../lib/tiempo-real";
import { getColmadoTimezone } from "../storage/colmados";
import { addMensaje, getClienteByWhatsapp, updateConversacionPedidoEstado } from "../storage/conversaciones";
import { createPedido, ESTADOS_TERMINALES } from "../storage/pedidos";
import { avisarUsoPedidos, lleno, mensajeLleno, usoPedidosHoy } from "../lib/limite-pedidos";
import { getMenuProductos } from "../storage/menu";
import { avisarAlNegocio, avisarPedidoNuevo } from "../lib/push";
import { ofertasVigentes } from "../routes/push";
import { estadoInventario, productoAgotado } from "../lib/inventario";
import { interpretar } from "./ia";
import * as I from "./intenciones";
import { apareceEnMensaje, corregirOrtografia, emojiDe, leerCantidades, leerPedido, textoItem, type Item } from "./productos";
import { entender, type Entendido } from "./entender";

// Bot del chat de la página (delywa.com/pedir/<colmado>). Funciona por pasos y SIN inteligencia artificial:
//   saludo según la hora → anota el pedido ("¿Algo más?") → "¿Eso es todo?" → ubicación →
//   forma de pago → (efectivo) ¿con cuánto pagas? → resumen y "el colmado lo verifica".
// Solo cuando no entiende un mensaje le pregunta a la IA de Cloudflare (Workers AI), y lo que la IA
// resuelve se le enseña al diccionario de jerga del país: la próxima vez ya no hace falta la IA.
// No usa las reglas de Meta: es el canal propio de DelyWa.

export type Opcion = { texto: string; accion?: "ubicacion" | "comprobante" };
export type Respuesta = { texto: string; opciones?: Opcion[] };
export type Entrada = { tipo: "texto"; texto: string; audioUrl?: string; voz?: boolean } | { tipo: "ubicacion"; latitud: number; longitud: number };

/** `emoji`: cuando la IA reconoció el producto ("la de botella verde" → cerveza), su emoji. */
type Anotado = { nombre: string; cantidad: number; unidad: string | null; monto: number | null; emoji?: string; sinCantidad?: boolean };
type Nuevo = Pick<Item, "nombre" | "cantidad" | "unidad" | "monto" | "sinCantidad"> & { emoji?: string };

type Contexto = {
  env: Env;
  db: Db;
  colmado: Colmado;
  sesion: ChatWebSesion;
  /** Cuántas veces ha respondido ya el bot en esta sesión (la primera lleva el saludo). */
  respuestasPrevias: number;
  /** El cliente ya usó este mismo teléfono (aparato) con este número: se le puede recordar su último pedido. */
  aparatoConocido?: boolean;
  /**
   * DELYWA fase 2: el mismo bot atiende WhatsApp. Ahí la sesión se guarda en otra tabla (`guardar`)
   * y valen las reglas de Meta (sin números de cuenta). Sin `canal` es el chat de la página.
   */
  canal?: "web" | "whatsapp";
  guardar?: (cambios: Partial<typeof chatWebSesiones.$inferInsert>) => Promise<void>;
  /** WhatsApp: enlace del chat web del colmado (para la transferencia). */
  enlaceChatWeb?: string;
  /** WhatsApp: el adaptador guarda él mismo los mensajes, ya revisados con las reglas de Meta. */
  sinGuardarMensajes?: boolean;
  /** Nota extra para el pedido (por ejemplo, lo que el cliente escribió en el formulario). */
  notaPedido?: string;
};

const PAGOS: Opcion[] = [{ texto: "💵 Efectivo" }, { texto: "💳 Tarjeta" }, { texto: "🏦 Transferencia" }];
const BOTON_UBICACION: Opcion = { texto: "📍 Enviar mi ubicación", accion: "ubicacion" };
const BOTON_CASA: Opcion = { texto: "🏠 A mi casa" };
const BOTON_REPETIR: Opcion = { texto: "🔁 Repetir mi último pedido" };
const BOTON_COMPROBANTE: Opcion = { texto: "📸 Enviar comprobante", accion: "comprobante" };
/** Después de una nota de voz el bot repite lo que entendió y pregunta si está bien, como el colmadero. */
const CONFIRMAR_VOZ: Opcion[] = [{ texto: "Sí, está bien" }, { texto: "Corregir" }, { texto: "Eso es todo" }];
const AYUDA_CORREGIR = "Dime qué cambio 👇\n• «quítame el queso»\n• «son dos, no tres»\n• «agrégame un pan»\nO toca «Borrar y empezar de nuevo» y me lo dices otra vez.";
const ELEGIR_DESTINO: Opcion[] = [{ texto: "📍 Aquí donde estoy" }, BOTON_CASA];
/** Si la ubicación que manda está más lejos que esto de su casa guardada, se le pregunta a dónde lo quiere. */
const METROS_LEJOS_DE_CASA = 300;
const ESTADOS_LEGIBLES: Record<string, string> = {
  pendiente_confirmacion: "el colmado lo está verificando", esperando_pago: "esperando tu pago", esperando_confirmacion_pago: "revisando tu pago",
  pendiente: "recibido y en cola", en_preparacion: "lo están preparando", listo: "listo para salir", en_camino: "va en camino 🛵",
  llegando: "está llegando 📍", entregado: "entregado ✅", cancelado: "cancelado", retorno: "devuelto",
};

/** ¿El texto trae un precio? («RD$30», «$30», «30 pesos») */
export const tienePrecio = (t: string) => /(rd\s?\$|\$\s?\d|\d+\s*(pesos|peso|dop)\b)/i.test(t);

/** Por WhatsApp no se mandan números de cuenta (política de Meta): solo los bancos y dónde ver los datos. */
async function cuentasDelCanal(c: Contexto): Promise<string> {
  if (c.canal !== "whatsapp") return textoCuentas(c.db, c.colmado.id);
  const metodos = await getMetodosPago(c.db, c.colmado.id);
  return textoTransferenciaWhatsApp((metodos as any)?.bancos, c.enlaceChatWeb ?? "");
}

const lista = (items: Anotado[]) => items.map((p) => `${p.emoji ?? emojiDe(p.nombre)} ${textoItem(p)}`).join("\n");
const primerNombre = (s: ChatWebSesion) => (s.clienteNombre || "").trim().split(/\s+/)[0] || "";
const dinero = (n: number) => `RD$${n.toLocaleString("es-DO")}`;

async function jergaParaLeer(c: Contexto): Promise<Map<string, string>> {
  const paisId = await paisDelColmado(c.db, c.colmado);
  const [propias, delPais] = await Promise.all([
    c.db.select({ jerga: diccionarioJerga.jerga, producto: diccionarioJerga.productoIdentificado }).from(diccionarioJerga).where(eq(diccionarioJerga.colmadoId, c.colmado.id)),
    diccionarioDelPais(c.db, c.colmado.tipoNegocio || "colmado", paisId),
  ]);
  const mapa = new Map<string, string>();
  for (const j of delPais) mapa.set(normalizar(j.jerga), j.productoIdentificado);
  for (const j of propias) mapa.set(normalizar(j.jerga), j.producto); // la del colmado gana
  // Las frases más largas primero ("una fria grande" antes que "fria").
  return new Map([...mapa].sort((a, b) => b[0].length - a[0].length));
}

async function guardarSesion(c: Contexto, cambios: Partial<typeof chatWebSesiones.$inferInsert>) {
  Object.assign(c.sesion, cambios);
  if (c.guardar) return c.guardar(cambios);
  await c.db.update(chatWebSesiones).set({ ...cambios, fechaUltimaActividad: new Date() }).where(eq(chatWebSesiones.sessionId, c.sesion.sessionId));
}

async function anotarMetrica(c: Contexto, campo: "mensajes" | "conIa" | "sinEntender" | "notasDeVoz") {
  const dia = new Date().toISOString().slice(0, 10);
  const col = { mensajes: botRegistro.mensajes, conIa: botRegistro.conIa, sinEntender: botRegistro.sinEntender, notasDeVoz: botRegistro.notasDeVoz }[campo];
  await c.db.insert(botRegistro).values({ dia, colmadoId: c.colmado.id, [campo]: 1 })
    .onConflictDoUpdate({ target: [botRegistro.dia, botRegistro.colmadoId], set: { [campo]: sql`${col} + 1` } })
    .catch(() => undefined);
}

export async function anotarNotaDeVoz(db: Db, colmadoId: number) {
  const dia = new Date().toISOString().slice(0, 10);
  await db.insert(botRegistro).values({ dia, colmadoId, notasDeVoz: 1 })
    .onConflictDoUpdate({ target: [botRegistro.dia, botRegistro.colmadoId], set: { notasDeVoz: sql`${botRegistro.notasDeVoz} + 1` } })
    .catch(() => undefined);
}

function productosDe(s: ChatWebSesion): Anotado[] {
  return Array.isArray(s.productosCapturados) ? (s.productosCapturados as unknown as Anotado[]) : [];
}

/** Junta lo nuevo con lo ya anotado (si repite el mismo producto y unidad, suma la cantidad). */
function sumar(anteriores: Anotado[], nuevos: Nuevo[]): Anotado[] {
  const r = anteriores.map((p) => ({ ...p }));
  for (const n of nuevos) {
    // Lo pedido por dinero ("10 pesos de ajo") se suma en pesos; lo pedido por cantidad, en cantidad.
    // «arroz» sin cantidad cuando ya hay arroz anotado: no se duplica.
    if (n.sinCantidad && r.some((p) => normalizar(p.nombre) === normalizar(n.nombre))) continue;
    const igual = r.find((p) => normalizar(p.nombre) === normalizar(n.nombre) && (p.unidad ?? null) === (n.unidad ?? null) && Boolean(p.monto) === Boolean(n.monto) && !p.sinCantidad);
    if (igual && n.monto) igual.monto = (igual.monto ?? 0) + n.monto;
    else if (igual) igual.cantidad += n.cantidad;
    else r.push({ nombre: n.nombre, cantidad: n.cantidad, unidad: n.unidad ?? null, monto: n.monto ?? null, ...(n.emoji ? { emoji: n.emoji } : {}), ...(n.sinCantidad ? { sinCantidad: true } : {}) });
  }
  return r.slice(0, 60);
}

function infoColmado(colmado: Colmado) {
  return {
    nombre: colmado.nombre,
    direccion: colmado.direccion,
    horario: `${colmado.horaApertura || "08:00"} a ${colmado.horaCierre || "22:00"}`,
    costoDelivery: String(Number(colmado.costoDelivery ?? 0)),
    pagos: "efectivo, tarjeta o transferencia",
  };
}

// ---------- Pasos ----------

type Casa = typeof clienteDirecciones.$inferSelect;

/** La dirección guardada como "Casa" de este cliente, si tiene. */
async function casaDe(c: Contexto): Promise<Casa | null> {
  const cliente = c.sesion.clienteWhatsapp ? await getClienteByWhatsapp(c.db, c.colmado.id, c.sesion.clienteWhatsapp) : undefined;
  if (!cliente) return null;
  const [casa] = await c.db.select().from(clienteDirecciones).where(and(eq(clienteDirecciones.clienteId, cliente.id), eq(clienteDirecciones.etiqueta, "Casa")));
  return casa ?? null;
}

function metros(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = (g: number) => (g * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

/** Productos del último pedido del cliente (para "repetir mi último pedido"). */
async function ultimoPedido(c: Contexto): Promise<Nuevo[]> {
  if (!c.sesion.clienteWhatsapp) return [];
  const [p] = await c.db.select({ productos: pedidos.productos }).from(pedidos)
    .where(and(eq(pedidos.colmadoId, c.colmado.id), mismoTelefono(pedidos.clienteWhatsapp, c.sesion.clienteWhatsapp), ne(pedidos.estado, "cancelado")))
    .orderBy(desc(pedidos.id)).limit(1);
  if (!p) return [];
  let lista: unknown = p.productos;
  if (typeof lista === "string") { try { lista = JSON.parse(lista); } catch { lista = []; } }
  if (!Array.isArray(lista)) return [];
  return lista.filter((x) => x && typeof x.nombre === "string").slice(0, 60).map((x) => {
    const m = String(x.nombre).match(/^(.*) \(([^()]+)\)$/);
    // El monto de un pedido anterior es el precio que puso el colmado, no lo que pidió el cliente: no se copia.
    return { nombre: m ? m[1] : String(x.nombre), cantidad: Number(x.cantidad) > 0 ? Number(x.cantidad) : 1, unidad: m ? m[2] : null, monto: null };
  });
}

/** Siempre se pregunta a dónde va el pedido: el cliente puede estar hoy en otro lugar. */
async function pedirUbicacion(c: Contexto): Promise<Respuesta[]> {
  const casa = await casaDe(c);
  // Ya dijo "llévamelo a mi casa" mientras pedía.
  if (casa && c.sesion.destinoGuardado === "Casa") {
    await guardarSesion(c, { estadoConversacion: "esperando_pago" });
    return [{ texto: "🏠 Te lo llevamos a tu casa." }, pedirPago()];
  }
  await guardarSesion(c, { estadoConversacion: "esperando_ubicacion", destinoGuardado: null });
  // No se muestra la dirección guardada: el número no está verificado y sería un dato de otra persona.
  if (casa) return [{ texto: "¿A dónde te lo llevamos? 📍 Envíame tu ubicación actual o toca «A mi casa».", opciones: [BOTON_UBICACION, BOTON_CASA] }];
  return [{ texto: "¿A dónde te lo llevamos? 📍 Toca «Enviar mi ubicación» o escríbeme la dirección con alguna referencia.", opciones: [BOTON_UBICACION] }];
}

/** Recibe la ubicación del cliente; si está lejos de su casa guardada, pregunta a cuál de las dos va. */
async function recibirUbicacion(c: Contexto, latitud: number, longitud: number): Promise<Respuesta[]> {
  const casa = await casaDe(c);
  const lejos = casa?.latitud && casa.longitud && metros(latitud, longitud, Number(casa.latitud), Number(casa.longitud)) > METROS_LEJOS_DE_CASA;
  if (lejos) {
    await guardarSesion(c, { clienteLatitud: String(latitud), clienteLongitud: String(longitud), clienteDireccion: null, destinoGuardado: null, estadoConversacion: "eligiendo_destino" });
    return [{ texto: "📍 Veo que ahora estás en otro lugar. ¿Te lo llevamos ahí donde estás o a tu casa?", opciones: ELEGIR_DESTINO }];
  }
  await guardarSesion(c, { clienteLatitud: String(latitud), clienteLongitud: String(longitud), clienteDireccion: null, destinoGuardado: null, estadoConversacion: "esperando_pago" });
  // DELYWA: si ya eligió cómo pagar (formulario de WhatsApp), el pedido se crea de una vez.
  const pagoYa = c.sesion.metodoPagoSeleccionado as I.Pago | null;
  if ((c.sesion as any).pagoFormulario && pagoYa && ["efectivo", "tarjeta", "transferencia"].includes(pagoYa)) {
    return crearElPedido(c, pagoYa, c.sesion.montoPagoCliente ? Number(c.sesion.montoPagoCliente) : null);
  }
  return [{ texto: "📍 ¡Recibí tu ubicación!" }, pedirPago()];
}

async function irACasa(c: Contexto): Promise<Respuesta[]> {
  await guardarSesion(c, { destinoGuardado: "Casa", estadoConversacion: "esperando_pago" });
  return [{ texto: "🏠 Perfecto, te lo llevamos a tu casa." }, pedirPago()];
}

function pedirPago(): Respuesta {
  return { texto: "¿Cómo vas a pagar?", opciones: PAGOS };
}

async function crearElPedido(c: Contexto, metodo: I.Pago, montoPago: number | null): Promise<Respuesta[]> {
  // Tope de pedidos del día del plan: se avisa ANTES de crear el pedido, para que nunca quede trabado.
  const uso = await usoPedidosHoy(c.db, c.colmado);
  if (lleno(uso)) {
    await avisarUsoPedidos(c.env, c.db, c.colmado, uso);
    return [{ texto: mensajeLleno(c.colmado) }];
  }
  const productos = productosDe(c.sesion);
  const casa = c.sesion.destinoGuardado === "Casa" ? await casaDe(c) : null;
  const latitud = casa ? casa.latitud : c.sesion.clienteLatitud ?? null;
  const longitud = casa ? casa.longitud : c.sesion.clienteLongitud ?? null;
  const texto = (casa ? casa.direccionTexto : c.sesion.clienteDireccion)?.trim();
  const base = texto || (latitud ? `Ubicación compartida: https://maps.google.com/?q=${latitud},${longitud}` : "Sin dirección");
  // El colmado ve la dirección completa; al cliente solo se le dice "tu casa".
  const direccion = casa ? `🏠 Casa (guardada): ${base}` : base;
  const pedido = await createPedido(c.db, {
    colmadoId: c.colmado.id,
    clienteNombre: c.sesion.clienteNombre || "Cliente",
    clienteWhatsapp: c.sesion.clienteWhatsapp || "",
    clienteUbicacion: direccion,
    clienteLatitud: latitud,
    clienteLongitud: longitud,
    // "10 pesos de ajo": el colmado lo ve en el nombre y con ese precio ya puesto.
    productos: JSON.stringify(productos.map((p) => p.monto
      ? { nombre: `${p.nombre} (RD$${p.monto})`, cantidad: 1, monto: p.monto }
      : { nombre: p.unidad ? `${p.nombre} (${p.unidad})` : p.nombre, cantidad: p.cantidad, monto: null })),
    total: "0",
    metodoPago: metodo,
    montoPago: montoPago ? String(montoPago) : "0",
    necesitaDevuelta: metodo === "efectivo" && Boolean(montoPago),
    estado: "pendiente_confirmacion",
    notas: [c.canal === "whatsapp" ? "Pedido hecho por WhatsApp (bot por pasos)" : "Pedido hecho en el chat de la página", c.notaPedido].filter(Boolean).join("\n"),
  } as any);
  await avisarPedidoNuevo(c.env, c.db, pedido);
  if (uso) await avisarUsoPedidos(c.env, c.db, c.colmado, { ...uso, usados: uso.usados + 1 });
  await guardarSesion(c, { pedidoId: pedido.id, estado: "pedido_creado", estadoConversacion: "pedido_creado", metodoPagoSeleccionado: metodo, montoPagoCliente: montoPago ? String(montoPago) : null, ...(c.canal === "whatsapp" ? { pagoFormulario: false } : {}) } as any);
  // La última dirección usada queda en la ficha del cliente (el colmado la ve en su panel).
  let ofrecerCasa = false;
  if (c.sesion.clienteWhatsapp) {
    const cliente = await getClienteByWhatsapp(c.db, c.colmado.id, c.sesion.clienteWhatsapp);
    if (cliente) {
      await c.db.update(clientes).set({
        direccionTexto: texto || cliente.direccionTexto, latitud: latitud || cliente.latitud,
        longitud: longitud || cliente.longitud, ultimaActualizacion: new Date(),
      }).where(eq(clientes.id, cliente.id));
      // Primera vez con dirección: se le ofrece guardarla como su casa.
      ofrecerCasa = !casa && Boolean(texto || latitud) && !(await casaDe(c));
    }
  }
  if (ofrecerCasa) await guardarSesion(c, { estadoConversacion: "ofreciendo_casa" });
  if (c.sesion.conversacionId) await updateConversacionPedidoEstado(c.db, c.sesion.conversacionId, "pendiente_confirmacion");
  await avisarNegocio(c.env, c.colmado.id, ["pedidos", "conversaciones"]);

  const pago = metodo === "efectivo"
    ? (montoPago ? `💵 Efectivo — pagas con ${dinero(montoPago)} (te llevamos la devuelta)` : "💵 Efectivo — pagas el monto exacto")
    : metodo === "tarjeta" ? "💳 Tarjeta" : `🏦 Transferencia\n\n${await cuentasDelCanal(c) || "El colmado te pasa la cuenta por aquí."}\n\n⏳ Espera que el colmado te confirme el total; luego transfiere y envíanos la *foto del comprobante* con el botón de abajo.`;
  const nombre = primerNombre(c.sesion);
  return [{
    texto: `✅ ¡Listo${nombre ? `, ${nombre}` : ""}! Este es tu pedido #${pedido.id}:\n${lista(productos)}\n\n${casa ? "🏠 Tu casa (dirección guardada)" : `📍 ${direccion.startsWith("Ubicación compartida") ? "Tu ubicación compartida" : direccion}`}\n${pago}\n\n⏳ *${c.colmado.nombre}* está verificando tu pedido y te confirma el total por aquí.`,
    ...(metodo === "transferencia" ? { opciones: [{ texto: "📸 Enviar comprobante", accion: "comprobante" as const }] } : {}),
  }, ...(ofrecerCasa ? [{ texto: "¿Guardo esta dirección como tu casa? 🏠 Así la próxima vez solo me dices «a mi casa».", opciones: [{ texto: "Sí, es mi casa" }, { texto: "No, gracias" }] }] : [])];
}

/**
 * DELYWA: pedido que llega del formulario de WhatsApp (productos, entrega y pago de una vez).
 * Se lee lo que escribió con la misma jerga del bot; si no se entiende algo, el colmado lo ve
 * igual en las notas del pedido. Devuelve las respuestas del pedido creado, o lo que falta.
 */
export async function pedidoDesdeFormulario(c: Contexto, d: { productos: string; entrega: "casa" | "otra"; direccion: string; pago: I.Pago; monto: number | null }): Promise<{ creado: boolean; respuestas: Respuesta[] }> {
  const jerga = await jergaParaLeer(c);
  const items = leerPedido(d.productos, jerga);
  const nuevos: Nuevo[] = items.length
    ? items.map((i) => ({ nombre: i.nombre, cantidad: i.cantidad || 1, unidad: i.unidad, monto: i.monto ?? null }))
    : [{ nombre: d.productos.slice(0, 200), cantidad: 1, unidad: null, monto: null }];
  const casa = d.entrega === "casa" ? await casaDe(c) : null;
  const cliente = c.sesion.clienteWhatsapp ? await getClienteByWhatsapp(c.db, c.colmado.id, c.sesion.clienteWhatsapp) : undefined;
  const direccion = d.entrega === "otra" ? d.direccion : (casa ? "" : d.direccion || cliente?.direccionTexto || "");
  await guardarSesion(c, {
    productosCapturados: sumar([], nuevos) as any,
    destinoGuardado: casa ? "Casa" : null,
    clienteDireccion: direccion || null,
    clienteLatitud: casa ? null : (cliente?.latitud ?? null),
    clienteLongitud: casa ? null : (cliente?.longitud ?? null),
  });
  // Sin casa guardada ni dirección: hay que pedirle la ubicación (un mensaje más).
  if (!casa && !direccion && !(cliente?.latitud)) {
    await guardarSesion(c, { estadoConversacion: "esperando_ubicacion", metodoPagoSeleccionado: d.pago, montoPagoCliente: d.monto ? String(d.monto) : null, pagoFormulario: true } as any);
    return { creado: false, respuestas: [{ texto: "¡Recibí tu pedido! 🙌 Solo me falta saber a dónde te lo llevamos: envíame tu ubicación 📍", opciones: [{ texto: "📍 Enviar mi ubicación", accion: "ubicacion" }] }] };
  }
  c.notaPedido = `Lo que escribió en el formulario: ${d.productos.slice(0, 600)}`;
  const respuestas = await crearElPedido(c, d.pago, d.monto);
  return { creado: Boolean(c.sesion.pedidoId), respuestas };
}

const SI_NO: Opcion[] = [{ texto: "Sí, acepto" }, { texto: "No, quítalo" }];

/** Respuesta del cliente al cambio de producto que propuso el colmado. null = el mensaje no era un sí ni un no. */
async function responderSustitucion(c: Contexto, pedido: typeof pedidos.$inferSelect, texto: string): Promise<Respuesta[] | null> {
  const todas = Array.isArray(pedido.sustituciones) ? pedido.sustituciones : [];
  const actual = todas.find((s) => s.estado === "pendiente");
  if (!actual) return null;
  const t = normalizar(texto).replace(/[^a-z0-9ñ\s]/g, " ").replace(/\s+/g, " ").trim();
  const no = I.esNegativo(texto) || /^(no|nop|nah|mejor no|quitalo|quitala|quita|remueve|sin eso|sin ese)\b/.test(t);
  const si = !no && (I.esAfirmativo(texto) || /^(si|sii+|sip|ok|okay|dale|claro|acepto|aceptado|esta bien|ta bien|bueno|va)\b/.test(t));
  const pregunta = (s: { original: string; nuevo: string }) => `No tenemos *${s.original}* disponible.\n\n🔄 Te ofrecemos: *${s.nuevo}*\n\n¿Aceptas este cambio?`;
  if (!si && !no) return [{ texto: `Para seguir con tu pedido necesito tu respuesta 🙏\n\n${pregunta(actual)}`, opciones: SI_NO }];

  const nuevas = todas.map((s) => (s === actual ? { ...s, estado: si ? "aceptada" as const : "rechazada" as const } : s));
  let productos: any[] = [];
  try { const leidos = typeof pedido.productos === "string" ? JSON.parse(pedido.productos) : pedido.productos; if (Array.isArray(leidos)) productos = leidos; } catch { /* se deja vacío */ }
  const esElProducto = (p: any) => normalizar(String(p?.nombre || p?.name || "")) === normalizar(actual.original);
  let total = Number(pedido.totalConfirmado || pedido.total) || 0;
  if (si) productos = productos.map((p) => (esElProducto(p) ? { ...p, nombre: actual.nuevo } : p));
  else {
    const quitado = productos.find(esElProducto);
    const resta = Number(actual.monto) || (quitado ? (Number(quitado.monto ?? quitado.precio) || 0) * (Number(quitado.cantidad) || 1) : 0);
    productos = productos.filter((p) => !esElProducto(p));
    total = Math.max(0, total - resta);
  }
  const siguiente = nuevas.find((s) => s.estado === "pendiente");
  await c.db.update(pedidos).set({
    sustituciones: nuevas, productos: JSON.stringify(productos), total: total.toFixed(2), totalConfirmado: total.toFixed(2),
    ...(siguiente ? {} : { estado: "pendiente" }),
  }).where(and(eq(pedidos.id, pedido.id), eq(pedidos.estado, "esperando_confirmacion_sustituciones")));
  await aplicarCargosAlPedido(c.db, pedido.id);
  const inicio = si ? "✅ Perfecto, aceptaste el cambio." : `👍 Entendido, quitamos *${actual.original}* de tu pedido.`;
  if (siguiente) return [{ texto: `${inicio}\n\n📋 *Siguiente cambio:*\n${pregunta(siguiente)}`, opciones: SI_NO }];

  if (c.sesion.conversacionId) await updateConversacionPedidoEstado(c.db, c.sesion.conversacionId, "pendiente");
  await avisarNegocio(c.env, c.colmado.id, ["pedidos", "conversaciones"]);
  const pagaCon = Number(pedido.montoPago) || 0;
  const pago = pedido.metodoPago === "efectivo"
    ? (pagaCon > total ? `💵 Pagas con ${dinero(pagaCon)} — tu devuelta: ${dinero(pagaCon - total)}` : "💵 Pago en efectivo")
    : pedido.metodoPago === "transferencia" ? "🏦 Transferencia — envía la foto del comprobante con el botón 📷" : pedido.metodoPago === "tarjeta" ? "💳 Tarjeta" : "";
  return [{ texto: `${inicio}\n\n✅ *¡Pedido #${pedido.id} listo!*\n*💵 Total a pagar: ${dinero(total)}*${pago ? `\n${pago}` : ""}\n\n${c.colmado.nombre} ya lo está preparando. 🛵` }];
}

/** Anota productos y responde "¿Algo más?". */
async function anotar(c: Contexto, nuevos: Nuevo[], prefijo = ""): Promise<Respuesta> {
  const todos = sumar(productosDe(c.sesion), nuevos);
  const faltan = todos.filter((p) => p.sinCantidad);
  await guardarSesion(c, { productosCapturados: todos as any, estadoConversacion: faltan.length ? "pidiendo_cantidades" : "tomando_pedido" });
  const conCantidad = nuevos.filter((n) => !n.sinCantidad);
  const anotado = conCantidad.length ? `Anotado ✍️\n${lista(conCantidad.map((n) => ({ ...n, unidad: n.unidad ?? null, monto: n.monto ?? null })))}\n\n` : "";
  if (faltan.length) return { texto: `${prefijo}${anotado}${preguntaCantidades(faltan)}` };
  return { texto: `${prefijo}Anotado ✍️\n${lista(nuevos.map((n) => ({ ...n, unidad: n.unidad ?? null, monto: n.monto ?? null })))}\n\n¿Algo más?`, opciones: [{ texto: "Eso es todo" }] };
}

/** «¿Qué cantidad o monto de arroz, habichuela y aceite?» */
function preguntaCantidades(faltan: Anotado[]): string {
  const nombres = faltan.map((p) => p.nombre.toLowerCase());
  if (nombres.length === 1) return `¿Qué cantidad o monto de *${nombres[0]}*? 🤔\nPor ejemplo: «2 libras», «50 pesos» o «1».`;
  const juntos = `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}`;
  const ejemplo = ["2 libras", "50 pesos", "1", "3", "25 pesos"].slice(0, nombres.length).join(", ");
  return `¿Qué cantidad o monto de *${juntos}*? 🤔\nRespóndeme en el mismo orden, por ejemplo: «${ejemplo}».`;
}

/** El cliente respondió las cantidades: se ponen en orden a lo que faltaba. */
async function ponerCantidades(c: Contexto, texto: string): Promise<Respuesta | null> {
  const valores = leerCantidades(texto);
  if (!valores.length) return null;
  const todos = productosDe(c.sesion).map((p) => ({ ...p }));
  const faltan = todos.filter((p) => p.sinCantidad);
  faltan.forEach((p, i) => {
    const v = valores[i];
    if (!v) return;
    if (v.monto) { p.monto = v.monto; p.cantidad = 1; p.unidad = null; }
    else { p.cantidad = v.cantidad; p.unidad = v.unidad; p.monto = null; }
    delete p.sinCantidad;
  });
  const quedan = todos.filter((p) => p.sinCantidad);
  await guardarSesion(c, { productosCapturados: todos as any, estadoConversacion: quedan.length ? "pidiendo_cantidades" : "tomando_pedido" });
  if (quedan.length) return { texto: `Anotado ✍️\n${lista(faltan.filter((p) => !p.sinCantidad))}\n\n${preguntaCantidades(quedan)}` };
  return { texto: `Listo ✍️ Ahora tengo:\n${lista(todos)}\n\n¿Algo más?`, opciones: [{ texto: "Eso es todo" }] };
}

async function noEntendido(c: Contexto, texto: string): Promise<Respuesta> {
  await anotarMetrica(c, "sinEntender");
  await c.db.insert(botNoEntendidos).values({ colmadoId: c.colmado.id, texto: texto.slice(0, 300) }).catch(() => undefined);
  const algo = productosDe(c.sesion).length > 0;
  return { texto: algo
    ? "Disculpa, no te entendí bien 😅 ¿Quieres agregar algo más a tu pedido, o eso es todo?"
    : "Disculpa, no te entendí bien 😅 Con gusto te ayudo: escríbeme lo que necesitas, por ejemplo «2 libras de arroz y un aceite». También puedes preguntarme el horario o si hacemos delivery.",
    opciones: algo ? [{ texto: "Eso es todo" }] : undefined };
}

/** El bot le pasó un mensaje al colmado: aviso del navegador al personal (uno por conversación a la vez). */
async function avisoDeMensaje(c: Contexto, que: string) {
  await avisarAlNegocio(c.env, c.db, c.colmado, {
    titulo: `💬 ${c.sesion.clienteNombre || "Un cliente"} te escribió`, texto: `${que} · Contéstale en Chats.`,
    url: "/negocio/conversaciones", etiqueta: `chat-${c.sesion.id}`,
  }).catch(() => 0);
}

/**
 * Mejora 9: lo que está agotado en Productos e inventario no se anota; se le dice al cliente en el momento.
 * Solo cuando el nombre es el del producto (con o sin plural), para no decir «no hay» por error.
 */
async function separarAgotados<T extends { nombre: string }>(c: Contexto, items: T[]): Promise<{ quedan: T[]; aviso: string }> {
  const agotados = (await getMenuProductos(c.db, c.colmado.id).catch(() => [])).filter((p) => estadoInventario(p) === "agotado");
  if (!agotados.length) return { quedan: items, aviso: "" };
  const quedan: T[] = [];
  const no: string[] = [];
  for (const it of items) {
    const a = productoAgotado(it.nombre, agotados);
    if (a) no.push(a); else quedan.push(it);
  }
  const unicos = [...new Set(no)];
  return { quedan, aviso: unicos.length ? `😕 Ahora mismo no tenemos ${unicos.map((n) => `*${n}*`).join(", ").replace(/, ([^,]*)$/, " ni $1")}.` : "" };
}

/** Anota lo que hay y avisa lo agotado. */
async function anotarSiHay(c: Contexto, items: Nuevo[], pre = ""): Promise<Respuesta> {
  const { quedan, aviso } = await separarAgotados(c, items);
  if (!quedan.length) {
    const algo = productosDe(c.sesion).length > 0;
    return { texto: `${pre}${aviso} ${algo ? "¿Quieres algo más?" : "¿Te anoto otra cosa?"}`, opciones: algo ? [{ texto: "Eso es todo" }] : undefined };
  }
  const r = await anotar(c, quedan, pre);
  return aviso ? { ...r, texto: r.texto.replace(/^(.*?)(Anotado ✍️|Te lo anoto)/s, `$1${aviso}\n\n$2`) } : r;
}

/** Fase 3: la IA recibe el menú del colmado y lo que ya lleva anotado, y gasta del cupo gratis del día. */
async function preguntarIa(c: Contexto, texto: string, paso: string) {
  // Sin «Inteligencia artificial» en el plan, el bot sigue con sus reglas y el corrector.
  if (!(await tieneFuncion(c.db, c.colmado.id, "ia"))) return null;
  const [conocimiento, menu] = await Promise.all([
    conocimientoParaPrompt(c.db, c.colmado, texto).catch(() => ""),
    c.db.select({ nombre: menuProductos.nombre }).from(menuProductos)
      .where(eq(menuProductos.colmadoId, c.colmado.negocioPrincipalId || c.colmado.id)).limit(80).catch(() => [] as Array<{ nombre: string }>),
  ]);
  const r = await interpretar(c.env, {
    mensaje: texto, colmado: infoColmado(c.colmado), paso, conocimiento,
    menu: menu.map((m) => m.nombre), anotado: productosDe(c.sesion).map((p) => p.nombre), colmadoId: c.colmado.id,
  }, c.db);
  // La IA no puede inventar: solo quedan los productos que el cliente nombró de verdad.
  if (r?.tipo === "productos") {
    r.productos = r.productos.filter((p) => apareceEnMensaje(p.jergaOriginal || p.nombre, texto));
    if (!r.productos.length) return r.respuesta ? { ...r, tipo: "pregunta" as const } : null;
  }
  return r;
}

/** Cuando las reglas no alcanzan: IA de Cloudflare, y lo que entienda se le enseña al diccionario. */
async function conIa(c: Contexto, texto: string, paso: string): Promise<Respuesta | null> {
  const r = await preguntarIa(c, texto, paso);
  if (!r) return null;
  await anotarMetrica(c, "conIa");
  await c.db.insert(botNoEntendidos).values({ colmadoId: c.colmado.id, texto: texto.slice(0, 300), resueltoConIa: true }).catch(() => undefined);
  if (r.tipo === "productos" && r.productos.length) {
    for (const p of r.productos) {
      if (p.jergaOriginal && normalizar(p.jergaOriginal) !== normalizar(p.nombre)) {
        await aprenderJerga(c.db, c.colmado, p.jergaOriginal, p.nombre, undefined, { promover: false }).catch(() => undefined);
      }
    }
    // Se anota con las palabras del cliente (solo con la ortografía corregida), no con el nombre que eligió la IA.
    const a = await anotar(c, r.productos.map((p) => ({ nombre: nombreDelCliente(p.jergaOriginal, p.nombre), cantidad: p.cantidad ?? 1, unidad: p.unidad, emoji: emojiDe(p.nombre), ...(p.cantidad == null && !p.unidad ? { sinCantidad: true } : {}) })));
    // Lo entendió la IA, no las reglas: se le pregunta al cliente si es eso, como haría una persona.
    if (c.sesion.estadoConversacion === "tomando_pedido") {
      return { texto: a.texto.replace("Anotado ✍️", "Creo que me pediste esto y lo anoté ✍️").replace(/¿Algo más\?$/, "¿Está bien así? Si algo no es, toca «Corregir»."), opciones: CONFIRMAR_VOZ };
    }
    return a;
  }
  if (r.respuesta) {
    const algo = productosDe(c.sesion).length > 0;
    return { texto: `${r.respuesta}\n\n${algo ? "¿Algo más para tu pedido?" : "¿Qué te gustaría pedir?"}`, opciones: algo ? [{ texto: "Eso es todo" }] : undefined };
  }
  return null;
}

function nombreDelCliente(original: string | null | undefined, sugerido: string): string {
  const t = normalizar(original ?? "").replace(/[^a-z0-9ñ\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return sugerido;
  const c = corregirOrtografia(t);
  return c.charAt(0).toUpperCase() + c.slice(1);
}

/** La dirección escrita a mano tiene números o palabras de dirección ("calle", "sector", "frente a"...). */
function pareceDireccion(texto: string): boolean {
  const t = ` ${normalizar(texto)} `;
  if (texto.includes("?")) return false;
  return /\d/.test(t) || /\s(calle|c\/|av|ave|avenida|sector|residencial|res|edificio|edif|apto|apartamento|casa|cerca|frente|al lado|esquina|detras|km|kilometro|carretera|barrio|manzana|mz|urbanizacion|urb|ensanche|villa|reparto|callejon|entrada|colmado|iglesia|escuela|parque)\s/.test(t);
}

/**
 * Hay botones esperando respuesta, pero el cliente escribió otra cosa: se le contesta lo que
 * escribió (productos que agrega, una pregunta) y luego se le repite lo que el bot esperaba.
 */
async function fueraDelPaso(c: Contexto, texto: string, paso: string): Promise<Respuesta[]> {
  const sigue = recordatorio(c);
  const despues = (r: Respuesta[]) => (sigue ? [...r, sigue] : r);
  // Una pregunta ("¿el pollo es fresco?") no es un pedido aunque nombre un producto.
  const items = I.pareceConversacion(texto) ? [] : leerPedido(texto, await jergaParaLeer(c));
  if (items.length && items.some((i) => i.conocido)) {
    const todos = sumar(productosDe(c.sesion), items);
    await guardarSesion(c, { productosCapturados: todos as any });
    return despues([{ texto: `Anotado también ✍️
${lista(items.map((n) => ({ ...n, unidad: n.unidad ?? null, monto: n.monto ?? null })))}` }]);
  }
  const ia = await preguntarIa(c, texto, paso);
  if (ia) {
    await anotarMetrica(c, "conIa");
    if (ia.tipo === "productos" && ia.productos.length) {
      const nuevos = ia.productos.map((p) => ({ nombre: nombreDelCliente(p.jergaOriginal, p.nombre), cantidad: p.cantidad ?? 1, unidad: p.unidad, emoji: emojiDe(p.nombre) }));
      const todos = sumar(productosDe(c.sesion), nuevos);
      await guardarSesion(c, { productosCapturados: todos as any });
      return despues([{ texto: `Anotado también ✍️\n${lista(nuevos.map((n) => ({ ...n, unidad: n.unidad ?? null, monto: null })))}` }]);
    }
    if (ia.respuesta) return despues([{ texto: ia.respuesta }]);
  }
  await anotarMetrica(c, "sinEntender");
  await c.db.insert(botNoEntendidos).values({ colmadoId: c.colmado.id, texto: texto.slice(0, 300) }).catch(() => undefined);
  await avisoDeMensaje(c, `«${texto.slice(0, 80)}»`);
  return despues([{ texto: `Le pasé tu mensaje a ${c.colmado.nombre} para que te responda 👍` }]);
}

/** Preguntas frecuentes que se contestan sin IA en cualquier paso. */
/** Quita del pedido lo que pidió quitar («quítame el queso», «quítame una libra de arroz»). */
async function quitarDelPedido(c: Contexto, quitar: Item[]): Promise<Respuesta> {
  const todos = productosDe(c.sesion).map((p) => ({ ...p }));
  const quitados: string[] = [];
  const noEstaban: string[] = [];
  for (const q of quitar) {
    const i = todos.findIndex((p) => normalizar(p.nombre).includes(normalizar(q.nombre)) || normalizar(q.nombre).includes(normalizar(p.nombre)));
    if (i < 0) { noEstaban.push(q.nombre.toLowerCase()); continue; }
    const p = todos[i];
    // Quitar una parte: «quítame una libra» de 3 libras deja 2.
    if (!q.sinCantidad && !q.monto && (q.unidad ?? null) === (p.unidad ?? null) && p.cantidad > q.cantidad && q.cantidad > 0 && q.original && /\d|un|una|media|medio/.test(normalizar(q.original))) {
      p.cantidad -= q.cantidad;
    } else todos.splice(i, 1);
    quitados.push(p.nombre.toLowerCase());
  }
  await guardarSesion(c, { productosCapturados: todos as any, estadoConversacion: "tomando_pedido" });
  if (!quitados.length) return { texto: `No tenía ${noEstaban.join(" ni ")} en tu pedido 🤔${todos.length ? `\nTengo anotado:\n${lista(todos)}` : ""}` };
  return { texto: `Listo, quité ${quitados.join(" y ")} ✍️${todos.length ? `\nAhora tengo:\n${lista(todos)}\n\n¿Algo más?` : "\nNo te queda nada anotado. ¿Qué te gustaría pedir?"}`, opciones: todos.length ? [{ texto: "Eso es todo" }] : undefined };
}

/** «Te dije dos, no tres»: cambia la cantidad del producto que tenía esa cantidad (o del último). */
async function cambiarCantidad(c: Contexto, nueva: number, anterior: number | null): Promise<Respuesta> {
  const todos = productosDe(c.sesion).map((p) => ({ ...p }));
  if (!todos.length) return { texto: "Todavía no tengo nada anotado 🤔 ¿Qué te gustaría pedir?" };
  const cual = (anterior != null ? todos.filter((p) => p.cantidad === anterior && !p.monto) : []).pop() ?? todos[todos.length - 1];
  if (cual.monto) { cual.monto = nueva; } else cual.cantidad = nueva;
  await guardarSesion(c, { productosCapturados: todos as any, estadoConversacion: "tomando_pedido" });
  return { texto: `Corregido ✍️ Ahora tengo:\n${lista(todos)}\n\n¿Algo más?`, opciones: [{ texto: "Eso es todo" }] };
}

/** Lo que no es un pedido pero el colmadero contestaría: precio, fiado, pago, envío, esperar… */
async function contestarEntendido(c: Contexto, e: Entendido, texto: string, pre: string, hayAnotado: boolean): Promise<Respuesta[] | null> {
  const negocio = c.colmado.nombre;
  const sigue = () => { const r = recordatorio(c); return r ? [r] : []; };
  switch (e.tipo) {
    case "precio": return [{ texto: `${pre}Le pregunto el precio a ${negocio} y te responde por aquí 🙏` }, ...sigue()];
    case "fiado": return [{ texto: `${pre}Eso de la cuenta lo arreglas directo con ${negocio}. Ya le pasé tu mensaje y te responde por aquí 🙏` }];
    case "cancelar":
      await guardarSesion(c, { productosCapturados: [] as any, estadoConversacion: "tomando_pedido", clienteDireccion: null, clienteLatitud: null, clienteLongitud: null, destinoGuardado: null });
      return [{ texto: "Listo, borré lo que llevábamos. Cuando quieras, escríbeme lo que necesitas. 👍" }];
    case "queja": return [{ texto: `${pre}Perdona 🙏 Le aviso a ${negocio} ahora mismo para que lo revise contigo por aquí.` }];
    case "espera": return [{ texto: `${pre}Dale, sin prisa 👍 Cuando estés listo me dices.` }];
    case "aclarar": return [{ texto: `${pre}¿De cuál producto? 🤔 Dime el nombre, por ejemplo: «dos panes de veinte» o «una funda de hielo».` }];
    case "cambiar": return [{ texto: `${pre}¿Cuál producto te cambio y por cuál? 🤔 Por ejemplo: «quítame el refresco pequeño» y «ponme uno grande». También le paso tu mensaje a ${negocio} 👍` }];
    case "quitar": return hayAnotado ? [await quitarDelPedido(c, e.items)] : [{ texto: `${pre}Todavía no tengo nada anotado 🤔 ¿Qué te gustaría pedir?` }];
    case "cambiarCantidad": return [await cambiarCantidad(c, e.nueva, e.anterior)];
    case "envio": {
      if (/ubicacion/.test(normalizar(texto))) return [{ texto: `${pre}Dale 👍 Cuando quieras toca «📍 Enviar mi ubicación».`, opciones: [BOTON_UBICACION] }];
      return [{ texto: `${pre}Anotado 👍 Se lo digo a ${negocio}.` }, ...sigue()];
    }
    case "pago": {
      if (e.hecho) return [{ texto: `${pre}📸 Envíanos la foto del comprobante con el botón de abajo y ${negocio} te confirma.`, opciones: [BOTON_COMPROBANTE] }];
      if (e.pregunta === "cuenta" || (e.pregunta === "acepta" && e.forma === "transferencia")) {
        const cuentas = await cuentasDelCanal(c);
        return [{ texto: `${pre}${cuentas ? `Sí, aceptamos transferencia.\n\n${cuentas}` : `Sí, aceptamos transferencia. Le pido las cuentas a ${negocio} y te las manda por aquí 🙏`}` }, ...sigue()];
      }
      if (e.pregunta === "acepta") return [{ texto: `${pre}Sí 👍 Aceptamos efectivo, tarjeta y transferencia.` }, ...sigue()];
      if (e.monto) return [{ texto: `${pre}Dale 👍 Pagas en efectivo con ${dinero(e.monto)}: el delivery te lleva la devuelta. Cuando termines de pedir te lo confirmo.` }, ...sigue()];
      return [{ texto: `${pre}Dale 👍 Cuando termines de pedir eliges ${e.forma === "tarjeta" ? "Tarjeta" : e.forma === "transferencia" ? "Transferencia" : "Efectivo"} en el pago.` }, ...sigue()];
    }
    default: return null;
  }
}

function preguntaFrecuente(c: Contexto, texto: string, timezone: string): string | null {
  if (I.esPreguntaHorario(texto)) {
    const { abierto } = isColmadoAbierto(c.colmado, timezone);
    return `🕒 Abrimos de ${c.colmado.horaApertura || "08:00"} a ${c.colmado.horaCierre || "22:00"}.${abierto ? " Ahora mismo estamos abiertos." : " Ahora mismo estamos cerrados."}`;
  }
  if (I.esPreguntaDelivery(texto)) {
    const costo = Number(c.colmado.costoDelivery ?? 0);
    const tarda = c.colmado.tiempoEstimado ? ` y tarda unos ${c.colmado.tiempoEstimado}` : "";
    // DELYWA fase 3: por WhatsApp el bot no dice precios; el costo va con el total que confirma el colmado.
    if (c.canal === "whatsapp") return `🛵 Sí, llevamos a domicilio${tarda}. El costo del delivery te lo confirma el colmado junto con el total.`;
    return `🛵 Sí, llevamos a domicilio${costo > 0 ? `. El delivery cuesta ${dinero(costo)}` : ""}${tarda}.`;
  }
  if (I.esPreguntaUbicacionColmado(texto)) return `📍 Estamos en ${c.colmado.direccion}.`;
  return null;
}

/** Lo que se le vuelve a preguntar después de contestar una pregunta frecuente. */
function recordatorio(c: Contexto): Respuesta | null {
  switch (c.sesion.estadoConversacion) {
    case "confirmando": return { texto: "¿Eso es todo?", opciones: [{ texto: "Sí, eso es todo" }, { texto: "Agregar más" }] };
    case "pidiendo_cantidades": return { texto: preguntaCantidades(productosDe(c.sesion).filter((p) => p.sinCantidad)) };
    case "esperando_ubicacion": return { texto: "¿A dónde te lo llevamos?", opciones: [BOTON_UBICACION] };
    case "eligiendo_destino": return { texto: "¿Te lo llevamos ahí donde estás o a tu casa?", opciones: ELEGIR_DESTINO };
    case "ofreciendo_casa": return null;
    case "esperando_pago": return pedirPago();
    case "esperando_monto": return { texto: "¿Con cuánto vas a pagar?", opciones: [{ texto: "Exacto" }, { texto: "500" }, { texto: "1000" }, { texto: "2000" }] };
    case "pedido_creado": return null;
    default: return { texto: productosDe(c.sesion).length ? "¿Algo más para tu pedido?" : "¿Qué te gustaría pedir?" };
  }
}

// ---------- Entrada principal ----------

export async function atenderChat(c: Contexto, entrada: Entrada): Promise<Respuesta[]> {
  await anotarMetrica(c, "mensajes");
  const texto = entrada.tipo === "texto" ? entrada.texto.trim() : "";
  if (c.sinGuardarMensajes) return responder(c, entrada, texto);
  if (c.sesion.conversacionId && texto) await addMensaje(c.db, c.sesion.conversacionId, "user", texto, { audioUrl: entrada.tipo === "texto" ? entrada.audioUrl : undefined });
  if (c.sesion.conversacionId && entrada.tipo === "ubicacion") await addMensaje(c.db, c.sesion.conversacionId, "user", "[Ubicación compartida 📍]");

  const respuestas = await responder(c, entrada, texto);
  if (c.sesion.conversacionId) for (const r of respuestas) await addMensaje(c.db, c.sesion.conversacionId, "assistant", r.texto);
  return respuestas;
}

async function responder(c: Contexto, entradaOriginal: Entrada, textoOriginal: string): Promise<Respuesta[]> {
  let entrada = entradaOriginal;
  let texto = textoOriginal;
  const timezone = await getColmadoTimezone(c.db, c.colmado);
  const nombre = primerNombre(c.sesion);
  const primera = c.respuestasPrevias === 0;
  // Mejora 12: en el primer saludo, la oferta del día del colmado.
  const ofertaHoy = primera ? (await ofertasVigentes(c.db, [c.colmado.id, ...(c.colmado.negocioPrincipalId ? [c.colmado.negocioPrincipalId] : [])]).catch(() => []))[0] : undefined;
  // DELYWA fase 3: por WhatsApp la oferta del día solo sale si no trae precios.
  const oferta = ofertaHoy && !(c.canal === "whatsapp" && tienePrecio(ofertaHoy.texto)) ? ofertaHoy : undefined;
  const saludo = `${I.saludoPorHora(timezone)}${nombre ? `, ${nombre}` : ""} 👋${oferta ? `\n🔥 *Hoy:* ${oferta.texto}` : ""}`;
  // "finalizado" y "esperando_confirmacion_sustitucion" los pone el panel al confirmar el pedido: el pedido sigue vivo.
  const guardado = c.sesion.estadoConversacion || "inicial";
  const estado = c.sesion.pedidoId && ["finalizado", "esperando_confirmacion_sustitucion"].includes(guardado) ? "pedido_creado" : guardado;

  // Después del pedido se le ofreció guardar la dirección como su casa.
  if (estado === "ofreciendo_casa") {
    await guardarSesion(c, { estadoConversacion: "pedido_creado" });
    if (entrada.tipo === "texto" && I.esNegativo(texto)) return [{ texto: "Dale 👍 Te aviso por aquí cuando el colmado confirme tu pedido." }];
    if (entrada.tipo === "texto" && (I.esAfirmativo(texto) || /\bcasa\b/.test(normalizar(texto)))) {
      const cliente = c.sesion.clienteWhatsapp ? await getClienteByWhatsapp(c.db, c.colmado.id, c.sesion.clienteWhatsapp) : undefined;
      if (cliente && (c.sesion.clienteDireccion || c.sesion.clienteLatitud)) {
        const datos = { direccionTexto: c.sesion.clienteDireccion ?? null, latitud: c.sesion.clienteLatitud ?? null, longitud: c.sesion.clienteLongitud ?? null, ultimaActualizacion: new Date() };
        await c.db.insert(clienteDirecciones).values({ clienteId: cliente.id, etiqueta: "Casa", ...datos })
          .onConflictDoUpdate({ target: [clienteDirecciones.clienteId, clienteDirecciones.etiqueta], set: datos });
        return [{ texto: "🏠 ¡Guardada! La próxima vez dime «a mi casa» y te lo llevamos ahí." }];
      }
    }
    return responder(c, entrada, texto);
  }

  // Colmado cerrado: se avisa (no se toma el pedido).
  if (estado !== "pedido_creado") {
    const { abierto, mensaje } = isColmadoAbierto(c.colmado, timezone);
    if (!abierto) return [{ texto: `${saludo}\n\n${mensaje}` }];
  }

  // Después del pedido.
  if (estado === "pedido_creado") {
    const [pedido] = c.sesion.pedidoId ? await c.db.select().from(pedidos).where(eq(pedidos.id, c.sesion.pedidoId)) : [];
    const cerrado = !pedido || ESTADOS_TERMINALES.includes(pedido.estado);
    if (cerrado && entrada.tipo === "texto" && !I.esGracias(texto) && !I.esEstado(texto)) {
      // Pedido terminado: empieza uno nuevo.
      await guardarSesion(c, { productosCapturados: [] as any, estadoConversacion: "tomando_pedido", pedidoId: null, estado: "activa", metodoPagoSeleccionado: null, montoPagoCliente: null,
        clienteDireccion: null, clienteLatitud: null, clienteLongitud: null, destinoGuardado: null });
      return responder(c, entrada, texto);
    }
    // El colmado ofreció cambiar un producto que no tiene: el cliente responde sí o no.
    if (pedido?.estado === "esperando_confirmacion_sustituciones" && entrada.tipo === "texto") {
      const r = await responderSustitucion(c, pedido, texto);
      if (r) return r;
    }
    if (I.esEstado(texto) && pedido) return [{ texto: `Tu pedido #${pedido.id}: ${ESTADOS_LEGIBLES[pedido.estado] ?? pedido.estado}.` }];
    if (I.esGracias(texto)) return [{ texto: `¡A la orden${nombre ? `, ${nombre}` : ""}! 🙌` }];
    const faq = preguntaFrecuente(c, texto, timezone);
    if (faq) return [{ texto: faq }];
    if (I.esCancelar(texto) && pedido) {
      await avisoDeMensaje(c, `quiere cancelar el pedido #${pedido.id}`);
      return [{ texto: `Le aviso a ${c.colmado.nombre} que quieres cancelar el pedido #${pedido.id}. Te confirman por aquí. 👍` }];
    }
    await avisoDeMensaje(c, entrada.tipo === "texto" ? `«${texto.slice(0, 80)}»` : "te escribió");
    return [{ texto: `Le pasé tu mensaje a ${c.colmado.nombre} 👍 Te responden por aquí.` }];
  }

  // Cancelar antes de terminar: se borra lo anotado.
  if (I.esCancelar(texto)) {
    await guardarSesion(c, { productosCapturados: [] as any, estadoConversacion: "tomando_pedido", clienteDireccion: null, clienteLatitud: null, clienteLongitud: null, destinoGuardado: null });
    return [{ texto: "Listo, borré lo que llevábamos. Cuando quieras, escríbeme lo que necesitas. 👍" }];
  }

  // "Llévamelo a mi casa" mientras pide: se recuerda y esa frase no se lee como producto.
  if (entrada.tipo === "texto" && ["inicial", "tomando_pedido", "confirmando"].includes(estado)) {
    const q = I.quitarCasa(texto);
    if (q.casa) {
      const casa = await casaDe(c);
      if (casa) await guardarSesion(c, { destinoGuardado: "Casa" });
      if (!q.texto) {
        const sigue = recordatorio(c);
        const aviso = casa ? "🏠 Perfecto, te lo llevamos a tu casa." : "Todavía no tengo guardada tu casa 🙏 Cuando termines de pedir me envías la ubicación.";
        return [{ texto: primera ? `${saludo}\n\n${aviso}` : aviso }, ...(sigue ? [sigue] : [])];
      }
      texto = q.texto;
      entrada = { tipo: "texto", texto };
    }
  }

  // Preguntas frecuentes en cualquier paso (sin IA).
  if (entrada.tipo === "texto") {
    const faq = preguntaFrecuente(c, texto, timezone);
    if (faq && !leerPedido(texto, new Map()).some((i) => i.conocido)) {
      const siguiente = recordatorio(c);
      const r: Respuesta[] = [{ texto: primera ? `${saludo}\n\n${faq}` : faq }];
      if (siguiente) r.push(siguiente);
      return r;
    }
  }

  switch (estado) {
    case "pidiendo_cantidades": {
      if (entrada.tipo === "texto") {
        const r = await ponerCantidades(c, texto);
        if (r) return [r];
      }
      if (entrada.tipo === "ubicacion") {
        await guardarSesion(c, { clienteLatitud: String(entrada.latitud), clienteLongitud: String(entrada.longitud) });
        return [{ texto: "📍 ¡Recibí tu ubicación!" }, ...(recordatorio(c) ? [recordatorio(c)!] : [])];
      }
      // No respondió con cantidades (pidió otra cosa, «eso es todo»…): queda 1 de cada uno y se sigue normal.
      const todos = productosDe(c.sesion).map(({ sinCantidad: _s, ...p }) => p);
      await guardarSesion(c, { productosCapturados: todos as any, estadoConversacion: "tomando_pedido" });
      return responder(c, entrada, texto);
    }
    case "inicial":
    case "tomando_pedido": {
      if (entrada.tipo === "ubicacion") {
        await guardarSesion(c, { clienteLatitud: String(entrada.latitud), clienteLongitud: String(entrada.longitud) });
        return [{ texto: "📍 ¡Recibí tu ubicación! Ahora dime qué necesitas." }];
      }
      const hayAnotado = productosDe(c.sesion).length > 0;
      if (I.esSaludo(texto)) {
        await guardarSesion(c, { estadoConversacion: "tomando_pedido" });
        const repetir = primera && !hayAnotado && c.aparatoConocido && (await ultimoPedido(c)).length > 0;
        // DELYWA: si vuelve a saludar a mitad de la conversación, se le contesta con el mismo cariño.
        return [{ texto: primera ? `${saludo}\n¿En qué te puedo ayudar?`
          : hayAnotado ? "¡Hola de nuevo! 😊 Sigo con tu pedido. ¿Algo más para tu pedido?"
          : "¡Hola de nuevo! 😊 ¿Qué te gustaría pedir?", opciones: repetir ? [BOTON_REPETIR] : undefined }];
      }
      // Qué quiere con este mensaje (pedido, precio, fiado, pago, quitar…), con el habla dominicana.
      const jergaLeer = await jergaParaLeer(c);
      const e = entrada.tipo === "texto" ? entender(texto, jergaLeer) : ({ tipo: "otro" } as Entendido);
      if (I.esCorregir(texto)) return [{ texto: AYUDA_CORREGIR, opciones: [{ texto: "Borrar y empezar de nuevo" }] }];
      if (I.esRepetir(texto) || e.tipo === "repetir") {
        const antes = primera ? `${saludo}\n\n` : "";
        // Solo desde el mismo aparato: el número no está verificado y el pedido anterior es de esa persona.
        if (!c.aparatoConocido) return [{ texto: `${antes}Por seguridad solo puedo repetir tu pedido anterior desde el mismo teléfono donde lo hiciste 🙏 Dime qué necesitas y te lo anoto.` }];
        const anteriores = await ultimoPedido(c);
        if (!anteriores.length) return [{ texto: `${antes}No encuentro un pedido anterior tuyo 🙏 Dime qué necesitas y te lo anoto.` }];
        const r = await anotar(c, anteriores, antes);
        return [{ ...r, texto: r.texto.replace("Anotado ✍️", "Tu último pedido 🔁") }];
      }
      if (hayAnotado && (I.esFinDelPedido(texto) || e.tipo === "confirmar") && /todo|solo eso|dejalo asi|asi esta bien/.test(normalizar(texto))) {
        await guardarSesion(c, { estadoConversacion: "confirmando" });
        return pedirUbicacion(c);
      }
      if (hayAnotado && (I.esNegativo(texto) || I.esFinDelPedido(texto))) {
        await guardarSesion(c, { estadoConversacion: "confirmando" });
        return [{ texto: `Perfecto. Esto es lo que tengo anotado:\n${lista(productosDe(c.sesion))}\n\n¿Eso es todo?`, opciones: [{ texto: "Sí, eso es todo" }, { texto: "Agregar más" }] }];
      }
      if (hayAnotado && I.esAfirmativo(texto)) return [{ texto: "Dale, ¿qué más te anoto?" }];
      if (I.esGracias(texto)) return [{ texto: `¡A la orden! ${hayAnotado ? "¿Algo más para tu pedido?" : "¿Qué te gustaría pedir?"}` }];

      const pre = primera ? `${saludo}\n\n` : "";
      const contestado = await contestarEntendido(c, e, texto, pre, hayAnotado);
      if (contestado) return contestado;
      const porPregunta = I.preguntaPorProducto(texto);
      const jerga = jergaLeer;
      if (porPregunta) {
        const items = leerPedido(porPregunta, jerga);
        if (items.length) {
          const r = await anotarSiHay(c, items, pre);
          return [{ ...r, texto: r.texto.replace("Anotado ✍️", "Te lo anoto ✍️ (el colmado te confirma si hay)") }];
        }
      }
      const leidos = e.tipo === "pedido" ? e.items : leerPedido(texto, jerga);
      const items = I.pareceConversacion(texto) ? leidos.filter((i) => i.conocido) : leidos;
      const entendidos = items.filter((i) => i.conocido).length;
      // Muchas palabras sin reconocer en un mensaje largo: mejor que lo lea la IA.
      const dudoso = items.length > 0 && entendidos === 0 && texto.split(/\s+/).length >= 8;
      if (items.length && !dudoso) {
        const r = await anotarSiHay(c, items, pre);
        // Nota de voz: repite lo que entendió y pregunta si está bien (si no falta ninguna cantidad).
        if (entrada.tipo === "texto" && entrada.voz && c.sesion.estadoConversacion === "tomando_pedido") {
          return [{ texto: r.texto.replace("Anotado ✍️", "🎤 Te entendí y anoté ✍️").replace(/¿Algo más\?$/, "¿Está bien así? Si algo no es, toca «Corregir»."), opciones: CONFIRMAR_VOZ }];
        }
        return [r];
      }

      const ia = await conIa(c, texto, hayAnotado ? "anotando el pedido" : "inicio de la conversación");
      if (ia) return [{ ...ia, texto: `${pre}${ia.texto}` }];
      if (items.length) return [await anotar(c, items, pre)];
      const no = await noEntendido(c, texto);
      return [{ ...no, texto: `${pre}${no.texto}` }];
    }

    case "confirmando": {
      if (entrada.tipo === "ubicacion") return recibirUbicacion(c, entrada.latitud, entrada.longitud);
      if (I.esAfirmativo(texto) || I.esFinDelPedido(texto) || /^si/.test(normalizar(texto))) return pedirUbicacion(c);
      if (I.esNegativo(texto) || I.esAgregarMas(texto)) {
        await guardarSesion(c, { estadoConversacion: "tomando_pedido" });
        return [{ texto: "Dale, ¿qué más te anoto?" }];
      }
      if (I.esCorregir(texto)) return [{ texto: AYUDA_CORREGIR, opciones: [{ texto: "Borrar y empezar de nuevo" }] }];
      const jergaC = await jergaParaLeer(c);
      const ec = entrada.tipo === "texto" ? entender(texto, jergaC) : ({ tipo: "otro" } as Entendido);
      if (["quitar", "cambiarCantidad", "cambiar", "aclarar", "precio", "fiado", "espera", "pago"].includes(ec.tipo)) {
        const r = await contestarEntendido(c, ec, texto, "", true);
        if (r) return r;
      }
      const items = ec.tipo === "pedido" ? ec.items : leerPedido(texto, jergaC);
      if (items.length && !I.pareceConversacion(texto)) {
        const todos = sumar(productosDe(c.sesion), items);
        await guardarSesion(c, { productosCapturados: todos as any });
        return [{ texto: `Anotado ✍️ Ahora tengo:\n${lista(todos)}\n\n¿Eso es todo?`, opciones: [{ texto: "Sí, eso es todo" }, { texto: "Agregar más" }] }];
      }
      if (!texto) return [{ texto: "¿Eso es todo?", opciones: [{ texto: "Sí, eso es todo" }, { texto: "Agregar más" }] }];
      return fueraDelPaso(c, texto, "confirmando si eso es todo el pedido");
    }

    case "confirmando_direccion": // pasos de versiones anteriores
    case "esperando_ubicacion": {
      if (entrada.tipo === "ubicacion") return recibirUbicacion(c, entrada.latitud, entrada.longitud);
      if (I.esCasa(texto)) {
        if (await casaDe(c)) return irACasa(c);
        return [{ texto: "Todavía no tengo guardada tu casa 🙏 Toca «Enviar mi ubicación» o escríbeme la dirección con una referencia.", opciones: [BOTON_UBICACION] }];
      }
      if (texto.length >= 8 && !I.esNegativo(texto) && pareceDireccion(texto)) {
        await guardarSesion(c, { clienteDireccion: texto.slice(0, 300), clienteLatitud: null, clienteLongitud: null, destinoGuardado: null, estadoConversacion: "esperando_pago" });
        return [{ texto: "📍 Anotada la dirección." }, pedirPago()];
      }
      if (estado !== "esperando_ubicacion") await guardarSesion(c, { estadoConversacion: "esperando_ubicacion" });
      if (texto && !I.esNegativo(texto)) return fueraDelPaso(c, texto, "esperando la ubicación para la entrega");
      return [{ texto: "Necesito saber a dónde llevarlo 🙏 Toca «Enviar mi ubicación» o escríbeme la dirección con una referencia (calle, número, sector).", opciones: [BOTON_UBICACION] }];
    }

    case "eligiendo_destino": {
      if (entrada.tipo === "ubicacion") {
        await guardarSesion(c, { clienteLatitud: String(entrada.latitud), clienteLongitud: String(entrada.longitud), clienteDireccion: null, destinoGuardado: null, estadoConversacion: "esperando_pago" });
        return [{ texto: "📍 ¡Recibí tu ubicación!" }, pedirPago()];
      }
      if (I.esCasa(texto) || /\bcasa\b/.test(normalizar(texto))) return irACasa(c);
      if (I.esAqui(texto) || I.esAfirmativo(texto)) {
        await guardarSesion(c, { destinoGuardado: null, estadoConversacion: "esperando_pago" });
        return [{ texto: "📍 Listo, te lo llevamos ahí donde estás." }, pedirPago()];
      }
      if (texto) return fueraDelPaso(c, texto, "eligiendo si se lo llevan a su casa o donde está");
      return [{ texto: "¿Te lo llevamos ahí donde estás o a tu casa? Toca una opción:", opciones: ELEGIR_DESTINO }];
    }

    case "esperando_pago": {
      const pago = I.leerPago(texto);
      if (!pago) return texto ? fueraDelPaso(c, texto, "eligiendo la forma de pago") : [{ texto: "¿Cómo vas a pagar? Toca una opción:", opciones: PAGOS }];
      if (pago === "efectivo") {
        await guardarSesion(c, { metodoPagoSeleccionado: "efectivo", estadoConversacion: "esperando_monto" });
        return [{ texto: "¿Con cuánto vas a pagar? Así te llevamos la devuelta. 💵", opciones: [{ texto: "Exacto" }, { texto: "500" }, { texto: "1000" }, { texto: "2000" }] }];
      }
      return crearElPedido(c, pago, null);
    }

    case "esperando_monto": {
      const monto = I.leerMonto(texto);
      if (monto === null) {
        if (texto && !/\d/.test(texto)) return fueraDelPaso(c, texto, "diciendo con cuánto efectivo paga");
        return [{ texto: "¿Con cuánto vas a pagar? Escríbeme el monto, por ejemplo 500 o 1000, o «exacto».", opciones: [{ texto: "Exacto" }, { texto: "500" }, { texto: "1000" }, { texto: "2000" }] }];
      }
      return crearElPedido(c, "efectivo", monto || null);
    }

    default:
      await guardarSesion(c, { estadoConversacion: "tomando_pedido" });
      return responder(c, entrada, texto);
  }
}
