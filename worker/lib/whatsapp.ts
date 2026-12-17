import { ocultarCuentas } from "./politica-meta";
import type { Colmado } from "@shared/schema";
import type { Env } from "../env";

// Clientes HTTP de WhatsApp: Meta Cloud API.
// Nunca se registra el cuerpo de las respuestas (pueden traer teléfonos y texto de clientes): solo el código HTTP.

/** Las pruebas reemplazan esta función para no llamar a servicios reales. */
export const http = { fetch: (url: string, init?: RequestInit) => fetch(url, init) };

/**
 * Versión de la Graph API. El original usaba v18.0, que Meta retiró en enero de 2026.
 * Se puede cambiar sin tocar código con la variable META_GRAPH_VERSION.
 */
let versionPanel: string | undefined;
/** La versión elegida en el panel de plataforma (la fija envEfectivo en cada petición). */
export function fijarVersionGraph(version: string | undefined): void {
  versionPanel = version;
}
export const versionGraphValida = (v: unknown): v is string => typeof v === "string" && /^v\d+\.\d+$/.test(v);

export function graphUrl(ruta: string): string {
  const candidata = versionPanel || process.env.META_GRAPH_VERSION;
  const version = versionGraphValida(candidata) ? candidata : "v24.0";
  return `https://graph.facebook.com/${version}/${ruta.replace(/^\/+/, "")}`;
}

const TIEMPO_MAXIMO_MS = 15_000;

async function pedir(url: string, init: RequestInit, etiqueta: string): Promise<Response | null> {
  try {
    const res = await http.fetch(url, { ...init, signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS) });
    if (!res.ok) console.error(`[whatsapp] ${etiqueta}: respuesta HTTP ${res.status}`);
    return res;
  } catch (err) {
    console.error(`[whatsapp] ${etiqueta}: sin respuesta (${err instanceof Error ? err.name : "error"})`);
    return null;
  }
}

// ---------- Meta Cloud API ----------

export type CredencialesMeta = { phoneNumberId: string; accessToken: string };

type Tecnologias = { api_evo?: boolean; meta?: boolean; link_pedido?: boolean };
const tecnologias = (colmado: Colmado) => (colmado.tecnologiasHabilitadas || {}) as Tecnologias;

/** Credenciales de Meta del negocio; el token global es solo respaldo, como en el original. */
export function credencialesMeta(env: Env, colmado: Colmado): CredencialesMeta | null {
  const accessToken = colmado.whatsappAccessToken || env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = colmado.whatsappPhoneNumberId;
  return accessToken && phoneNumberId ? { phoneNumberId, accessToken } : null;
}

const soloDigitos = (numero: string) => numero.replace(/\D/g, "");

export type ResultadoMeta = { ok: boolean; id?: string; error?: string; reintentable?: boolean };

/** DELYWA: envía y dice qué pasó (id de Meta o el motivo del rechazo), para guardarlo en el chat. */
export async function mandarMeta(c: CredencialesMeta, cuerpo: Record<string, unknown>, etiqueta = "mensaje por Meta"): Promise<ResultadoMeta> {
  const res = await pedir(graphUrl(`${c.phoneNumberId}/messages`), {
    method: "POST",
    headers: { Authorization: `Bearer ${c.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...cuerpo }),
  }, etiqueta);
  if (!res) return { ok: false, error: "Meta no respondió a tiempo", reintentable: true };
  const j: any = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, id: j?.messages?.[0]?.id };
  const e = j?.error ?? {};
  const motivo = [e.error_data?.details, e.message].filter(Boolean)[0] || `HTTP ${res.status}`;
  console.error(`[whatsapp] ${etiqueta} rechazado por Meta: ${e.code ?? res.status} ${motivo}`);
  return { ok: false, error: `${motivo}${e.code ? ` (código ${e.code})` : ""}`, reintentable: res.status >= 500 || res.status === 429 };
}

const enviarMeta = (c: CredencialesMeta, cuerpo: Record<string, unknown>, etiqueta: string) => mandarMeta(c, cuerpo, etiqueta).then((r) => r.ok);

/** Cuerpos de mensaje de Meta (texto, botones, pedir ubicación), con la barrera de cuentas. */
export const cuerpoTexto = (to: string, texto: string) => ({ to: soloDigitos(to), type: "text", text: { body: ocultarCuentas(texto) } });
export const cuerpoBotones = (to: string, texto: string, botones: string[]) => ({
  to: soloDigitos(to), type: "interactive",
  interactive: {
    type: "button", body: { text: ocultarCuentas(texto).slice(0, 1024) },
    action: { buttons: botones.slice(0, 3).map((t, i) => ({ type: "reply", reply: { id: `op_${i}`, title: t.slice(0, 20) } })) },
  },
});
export const cuerpoUbicacion = (to: string, texto: string) => ({
  to: soloDigitos(to), type: "interactive",
  interactive: { type: "location_request_message", body: { text: ocultarCuentas(texto).slice(0, 1024) }, action: { name: "send_location" } },
});

// DELYWA: todo texto que sale por WhatsApp pasa por la barrera de números de cuenta (política de Meta).
export const enviarTextoMeta = (c: CredencialesMeta, to: string, texto: string) => enviarMeta(c, cuerpoTexto(to, texto), "texto por Meta");

/** DELYWA fase 2: mensaje con hasta 3 botones de respuesta (WhatsApp corta el título a 20 letras). */
export const enviarBotonesMeta = (c: CredencialesMeta, to: string, texto: string, botones: string[]) =>
  enviarMeta(c, cuerpoBotones(to, texto, botones), "botones por Meta");

/** DELYWA fase 2: mensaje con el botón nativo «Enviar ubicación» de WhatsApp. */
export const enviarPedirUbicacionMeta = (c: CredencialesMeta, to: string, texto: string) =>
  enviarMeta(c, cuerpoUbicacion(to, texto), "pedir ubicación por Meta");

/** Plantilla aprobada de Meta: es lo único que se puede enviar fuera de la ventana de 24 horas. */
export const enviarPlantillaMeta = (c: CredencialesMeta, to: string, nombre: string, idioma: string, parametros: string[]) =>
  enviarMeta(c, {
    to: soloDigitos(to), type: "template",
    template: { name: nombre, language: { code: idioma }, components: [{ type: "body", parameters: parametros.map((text) => ({ type: "text", text })) }] },
  }, "plantilla por Meta");

// ---------- Canal del negocio ----------

export type Canal = { tipo: "meta"; meta: CredencialesMeta };

/**
 * Canal de WhatsApp listo para enviar. Como en el original, la plataforma debe
 * haber habilitado la tecnología para el negocio (meta en true).
 */
export function canalDelNegocio(env: Env, colmado: Colmado): Canal | null {
  if (tecnologias(colmado).meta !== true) return null;
  const meta = credencialesMeta(env, colmado);
  return meta ? { tipo: "meta", meta } : null;
}

/**
 * Nota de voz por Meta: primero se sube el audio a la Media API y luego se envía
 * el mensaje con el id devuelto. WhatsApp acepta OGG/Opus; el WebM del navegador
 * usa el mismo códec, así que se declara como OGG (igual que el original).
 */
export async function enviarAudioMeta(c: CredencialesMeta, to: string, audio: ArrayBuffer, tipo: string): Promise<boolean> {
  const mime = tipo.includes("webm") || !tipo ? "audio/ogg" : tipo;
  const form = new FormData();
  form.append("file", new Blob([audio], { type: mime }), mime.includes("ogg") ? "voice.ogg" : "voice.webm");
  form.append("type", mime);
  form.append("messaging_product", "whatsapp");
  const subida = await pedir(graphUrl(`${c.phoneNumberId}/media`), { method: "POST", headers: { Authorization: `Bearer ${c.accessToken}` }, body: form }, "subir audio a Meta");
  const id = subida?.ok ? ((await subida.json().catch(() => null)) as any)?.id : null;
  if (!id) return false;
  return enviarMeta(c, { to: soloDigitos(to), type: "audio", audio: { id: String(id) } }, "nota de voz por Meta");
}
