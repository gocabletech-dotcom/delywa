// Reglas de Meta que valen para TODO lo que sale por WhatsApp (bot, panel, avisos de entrega).
// El chat web es canal propio de DelyWa y no pasa por aquí.

const PATRONES_CUENTA = [
  /cuenta[:\s]*[\d\-]{8,}/i, /cta[:\s]*[\d\-]{8,}/i, /n[uú]mero de cuenta[:\s]*[\d\-]+/i,
  /transferir a[:\s]*[\d\-]{10,}/i, /banco[:\s]*[\w\s]+[:\s]*[\d\-]{10,}/i,
];
const TELEFONO = /^(\+?\d{1,3}[-\s]?)?\(?\d{3}\)?[-\s]?\d{3}[-\s]?\d{4}$/;

/** Política de WhatsApp: no enviar números de cuenta bancaria. Un teléfono no cuenta. */
export function pareceCuentaBancaria(texto: string): boolean {
  if (PATRONES_CUENTA.some((p) => p.test(texto))) return true;
  if (!/\b\d{10,20}\b/.test(texto)) return false;
  return !/\b(\+?\d{1,3}[-\s]?)?\(?\d{3}\)?[-\s]?\d{3}[-\s]?\d{4}\b/.test(texto);
}

/**
 * Última barrera antes de enviar por WhatsApp: si el texto parece llevar un número de cuenta,
 * se tapan las cifras largas (8 o más dígitos que no son un teléfono). Lo demás queda igual.
 */
export function ocultarCuentas(texto: string): string {
  if (!pareceCuentaBancaria(texto)) return texto;
  return texto.replace(/\d[\d\- ]{6,}\d/g, (m, pos: number) => {
    const digitos = m.replace(/\D/g, "");
    if (digitos.length < 8) return m;
    // Justo después de «cuenta», «cta», «banco»…: es una cuenta aunque parezca teléfono.
    const antes = texto.slice(Math.max(0, pos - 30), pos).toLowerCase();
    if (/(cuenta|cta|banco|ahorro|corriente|transferir|n[uú]mero)[^\n]*$/.test(antes)) return "••••";
    return esTelefono(m) ? m : "••••";
  });
}

/** Teléfono de RD o de EE. UU. escrito como teléfono (809/829/849 o con guiones o espacios). */
function esTelefono(m: string): boolean {
  const t = m.trim();
  if (!TELEFONO.test(t)) return false;
  const d = t.replace(/\D/g, "");
  return /[-\s()]/.test(t) || /^1?(809|829|849)/.test(d);
}

/** Lo que dice el bot por WhatsApp cuando el cliente paga por transferencia: bancos sí, números no. */
export function textoTransferenciaWhatsApp(bancos: Array<{ nombre?: string | null }> | null | undefined, enlaceChatWeb: string): string {
  const nombres = (bancos ?? []).map((b) => (b.nombre || "").trim()).filter(Boolean);
  return `🏦 *Transferencia${nombres.length ? ` (${nombres.join(", ")})` : ""}:* por WhatsApp no enviamos números de cuenta. `
    + `El colmado te los da por llamada, o los ves en nuestro chat web: ${enlaceChatWeb}`;
}

/** DELYWA fase 3: el cliente pide no recibir mensajes (política de Meta: hay que respetarlo). */
export function pideBaja(texto: string): boolean {
  const t = texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  return ["stop", "baja", "darme de baja", "dame de baja", "unsubscribe", "no me escriban", "no me escriban mas",
    "no me manden mensajes", "no me manden mas mensajes", "no quiero mensajes", "no quiero recibir mensajes", "no me envien mensajes"].includes(t);
}

export const MENSAJE_BAJA = "✅ Listo, no te enviaremos más mensajes. Si quieres pedir otra vez, solo escríbenos aquí.";
