// DELYWA: formulario de pedido dentro de WhatsApp (WhatsApp Flows, sin endpoint).
// El cliente llena productos, entrega y pago en una sola pantalla y lo envía: lo que envía no se cobra.
// Así un pedido por WhatsApp cuesta 2 mensajes (el formulario y la confirmación del colmado) y no 7.

import { graphUrl, http, type CredencialesMeta } from "../lib/whatsapp";
import type { Pago } from "./entender";

export const PANTALLA = "PEDIDO";

/** Súbelo cuando cambie el formulario: los negocios con uno viejo lo vuelven a crear solos. */
export const VERSION_FORMULARIO = 2;

/** El formulario (Flow JSON). Una sola pantalla: menos toques para el cliente. */
export function flowJsonPedido(): Record<string, unknown> {
  return {
    version: "7.0",
    screens: [{
      id: PANTALLA,
      title: "Tu pedido",
      terminal: true,
      success: true,
      data: { productos_inicial: { type: "string", __example__: "2 libras de arroz, 1 aceite" } },
      layout: {
        type: "SingleColumnLayout",
        children: [{
          type: "Form",
          name: "form",
          "init-values": { productos: "${data.productos_inicial}" },
          children: [
            { type: "TextArea", name: "productos", label: "¿Qué necesitas?", required: true, "max-length": 600,
              "helper-text": "Escribe todo, por ejemplo: 2 libras de arroz, 1 aceite, 1 funda de pan" },
            { type: "RadioButtonsGroup", name: "entrega", label: "¿A dónde te lo llevamos?", required: true,
              "data-source": [{ id: "casa", title: "A mi casa (la de siempre)" }, { id: "otra", title: "A otra dirección" }] },
            // Meta corta las etiquetas de más de 20 letras: lo largo va en helper-text.
            { type: "If", condition: "${form.entrega} == 'otra'", then: [
              { type: "TextArea", name: "direccion", label: "Dirección", required: true, "max-length": 300,
                "helper-text": "Calle, número, sector y una referencia" },
            ] },
            { type: "RadioButtonsGroup", name: "pago", label: "¿Cómo pagas?", required: true,
              "data-source": [{ id: "efectivo", title: "Efectivo" }, { id: "tarjeta", title: "Tarjeta" }, { id: "transferencia", title: "Transferencia" }] },
            { type: "If", condition: "${form.pago} == 'efectivo'", then: [
              { type: "TextInput", name: "monto", label: "¿Con cuánto pagas?", "input-type": "number", required: false,
                "helper-text": "Para llevarte la devuelta. Ej.: 500, 1000" },
            ] },
            { type: "TextBody", text: "El colmado revisa tu pedido y te confirma el total por aquí." },
            { type: "Footer", label: "Enviar pedido", "on-click-action": { name: "complete", payload: {
              productos: "${form.productos}", entrega: "${form.entrega}", direccion: "${form.direccion}", pago: "${form.pago}", monto: "${form.monto}",
            } } },
          ],
        }],
      },
    }],
  };
}

export type ResultadoFormulario = { ok: true; flowId: string } | { ok: false; error: string };

/** Crea y publica el formulario en la cuenta de WhatsApp del negocio. */
export async function crearFormularioPedido(c: Pick<CredencialesMeta, "accessToken">, wabaId: string, nombreNegocio: string): Promise<ResultadoFormulario> {
  try {
    const res = await http.fetch(graphUrl(`${wabaId}/flows`), {
      method: "POST",
      headers: { Authorization: `Bearer ${c.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        // Meta no deja dos formularios con el mismo nombre en una cuenta: cada uno lleva versión y fecha.
        name: `Pedido Delywa - ${nombreNegocio.slice(0, 80)} - v${VERSION_FORMULARIO} ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
        categories: ["OTHER"],
        flow_json: JSON.stringify(flowJsonPedido()),
        publish: true,
      }),
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok || !j?.id) return { ok: false, error: j?.error?.error_user_msg || j?.error?.message || `HTTP ${res.status}` };
    const errores = Array.isArray(j.validation_errors) ? j.validation_errors : [];
    if (errores.length) return { ok: false, error: errores.map((e: any) => e.message || e.error).join("; ") };
    return { ok: true, flowId: String(j.id) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Meta no respondió" };
  }
}

/** Cuerpo del mensaje con el botón que abre el formulario. */
export function cuerpoFormulario(to: string, p: { flowId: string; token: string; texto: string; productosInicial: string }) {
  return {
    to: to.replace(/\D/g, ""), type: "interactive",
    interactive: {
      type: "flow",
      body: { text: p.texto.slice(0, 1024) },
      action: {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_token: p.token,
          flow_id: p.flowId,
          flow_cta: "Hacer pedido",
          flow_action: "navigate",
          flow_action_payload: { screen: PANTALLA, data: { productos_inicial: p.productosInicial.slice(0, 600) } },
        },
      },
    },
  };
}

export type DatosFormulario = { productos: string; entrega: "casa" | "otra"; direccion: string; pago: Pago; monto: number | null; token: string };

/** Lee lo que envió el cliente (response_json del aviso nfm_reply). null si no es nuestro formulario. */
export function leerRespuestaFormulario(responseJson: unknown): DatosFormulario | null {
  let j: any = responseJson;
  if (typeof j === "string") { try { j = JSON.parse(j); } catch { return null; } }
  if (!j || typeof j !== "object") return null;
  const productos = String(j.productos ?? "").trim();
  if (!productos) return null;
  const pago: Pago = j.pago === "tarjeta" || j.pago === "transferencia" ? j.pago : "efectivo";
  const monto = Number(String(j.monto ?? "").replace(/[^\d.]/g, ""));
  return {
    productos,
    entrega: j.entrega === "otra" ? "otra" : "casa",
    direccion: String(j.direccion ?? "").trim(),
    pago,
    monto: pago === "efectivo" && monto > 0 ? monto : null,
    token: String(j.flow_token ?? ""),
  };
}
