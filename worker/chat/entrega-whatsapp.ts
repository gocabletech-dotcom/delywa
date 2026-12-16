// Asignación automática de repartidor y transcripción de notas de voz del bot (sacados de motor-whatsapp.ts sin cambiar su lógica).
/* eslint-disable */
/* eslint-disable */
import { Buffer } from "node:buffer";
import { toFile } from "openai";
import { checkZipFormat } from "../lib/zipValidation";
import { resolveDeliveryAddress, needsSavedAddress } from "../lib/deliveryAddress";
import { parseCoordinatePair } from "../lib/orderDistance";
import { geocodificarDireccion, extraerCoordenadas } from "../lib/routeOptimizer";
import { stripInternalAddressContext } from "@shared/visible-message";
import { META_POLICIES } from "../data/meta-policies";
import {
  storage, openai, openaiWhisper, sendWhatsAppMessageSmart, sendWhatsAppMessageWithToken, enrichColmadoWithMoneda,
  getColmadoTimezone, humanDelay, graphFetch, fetchExterno, tokenGlobalMeta, urlBasePublica, type AppLike,
} from "./adaptador";
import {
  validarZipEnDireccion, logZipMissingAlertAndNotify, evaluarElegibilidadMerge, getPalabraDevuelta, buildOrderStatusMessage,
} from "./motor";


export async function autoAssignAndNotifyDelivery(
  colmado: any,
  pedidoId: number,
  metodoPago: string,
  montoPago: number,
  devuelta: number,
  totalConDelivery: number,
  clienteWhatsapp: string,
  ..._legacyMetaCredentials: [string?, string?]
) {
  try {
    const pedidoActualizado = await storage.getPedidoById(pedidoId);
    if (!pedidoActualizado) return;

    // Determine country-specific word for "change/vuelto" and currency
    let palabraDevuelta = "devuelta";
    let simboloDelivery = "RD$";
    if (colmado?.paisId) {
      const paisData = await storage.getPais(colmado.paisId);
      if (paisData?.codigo === "AR") palabraDevuelta = "vuelto";
      if (paisData?.simboloMoneda) simboloDelivery = paisData.simboloMoneda;
    } else if ((colmado as any).simboloMoneda) {
      simboloDelivery = (colmado as any).simboloMoneda;
    }
    
    // Get active deliveries
    const deliveriesActivos = await storage.getDeliveriesByColmado(colmado.id);
    const deliveriesActivosConVentana: typeof deliveriesActivos = [];
    for (const d of deliveriesActivos) {
      if (d.estado === "activo" && await storage.isDeliveryWindowActive(d)) {
        deliveriesActivosConVentana.push(d);
      }
    }
    
    const deliveryActivo = deliveriesActivosConVentana.length === 1 ? deliveriesActivosConVentana[0] : null;
    
    if (deliveryActivo) {
      await storage.asignarPedidoADelivery(pedidoId, deliveryActivo.id);
      if (metodoPago === "efectivo" && devuelta > 0) {
        await storage.updateVueltoEntregado(pedidoId, devuelta);
      }
      
      // Format products for delivery message
      let productosTexto = "";
      try {
        const productos = typeof pedidoActualizado.productos === 'string' 
          ? JSON.parse(pedidoActualizado.productos) 
          : pedidoActualizado.productos;
        if (Array.isArray(productos)) {
          productosTexto = productos.map((p: any) => 
            `• ${p.nombre} ${p.monto ? `(${simboloDelivery}${p.monto})` : p.cantidad ? `x${p.cantidad}` : ""}`
          ).join("\n");
        }
      } catch (e) {
        productosTexto = String(pedidoActualizado.productos);
      }
      
      // Get GPS coordinates for Google Maps link and freshest address text
      let ubicacionLink = "";
      let convDirTextoAuto = "";
      try {
        const convUbicacion = await storage.getConversacionByClienteWhatsapp(colmado.id, clienteWhatsapp);
        if (convUbicacion && convUbicacion.latitud && convUbicacion.longitud) {
          ubicacionLink = `\n📌 https://maps.google.com/?q=${convUbicacion.latitud},${convUbicacion.longitud}`;
        } else {
          const clienteUbicacion = await storage.getClienteByWhatsapp(colmado.id, clienteWhatsapp);
          if (clienteUbicacion && clienteUbicacion.latitud && clienteUbicacion.longitud) {
            ubicacionLink = `\n📌 https://maps.google.com/?q=${clienteUbicacion.latitud},${clienteUbicacion.longitud}`;
          }
        }
        // Use conversation address if more complete than the stored order address
        if (convUbicacion?.direccionTexto && (convUbicacion.direccionTexto.length > (pedidoActualizado.clienteUbicacion || "").length)) {
          convDirTextoAuto = convUbicacion.direccionTexto;
        }
      } catch (e) {
        console.error("Error getting client location for delivery:", e);
      }
      const direccionParaAuto = convDirTextoAuto || pedidoActualizado.clienteUbicacion || "Por confirmar";
      
      // Get payment method label
      const metodoPagoLabel = metodoPago === "efectivo" ? "💵 Efectivo" : 
                              metodoPago === "transferencia" ? "🏦 Transferencia" : "💳 Tarjeta";
      
      let deliveryMsg = `🛵 *NUEVO PEDIDO #${pedidoId}*\n\n`;
      deliveryMsg += `👤 *Cliente:* ${pedidoActualizado.clienteNombre}\n`;
      deliveryMsg += `📦 *Productos:*\n${productosTexto}\n\n`;
      deliveryMsg += `💰 *Total: ${simboloDelivery}${totalConDelivery}*\n`;
      deliveryMsg += `\n*PAGO: ${metodoPagoLabel}*\n`;
      if (metodoPago === "efectivo") {
        deliveryMsg += `💵 *Cobrar: ${simboloDelivery}${montoPago}*\n`;
        if (devuelta > 0) {
          deliveryMsg += `🔄 *Dar ${palabraDevuelta}: ${simboloDelivery}${devuelta}*\n`;
        }
      } else if (metodoPago === "transferencia") {
        deliveryMsg += `✅ *Ya pagado por transferencia*\n`;
      } else if (metodoPago === "tarjeta") {
        deliveryMsg += `💳 *Cobrar ${simboloDelivery}${totalConDelivery} con terminal*\n`;
      }
      deliveryMsg += `\n📍 *Dirección:*\n${direccionParaAuto}${ubicacionLink}\n`;
      deliveryMsg += `\n━━━━━━━━━━━━━━━\n`;
      deliveryMsg += `*Responde con:*\n`;
      deliveryMsg += `✅ *entregado #${pedidoId}* — Pedido entregado\n`;
      deliveryMsg += `❌ *cancelado #${pedidoId}* — No se pudo entregar\n`;
      deliveryMsg += `🔄 *retorno #${pedidoId}* — Devolver al colmado`;
      
      await sendWhatsAppMessageSmart(colmado, deliveryActivo.whatsappNumero, deliveryMsg);
      console.log(`Order #${pedidoId} auto-assigned to delivery ${deliveryActivo.nombre}`);
    } else if (deliveriesActivosConVentana.length > 1) {
      console.log(`Pedido #${pedidoId} pago confirmado - hay ${deliveriesActivosConVentana.length} deliveries activos, admin debe asignar`);
    } else {
      console.log(`Pedido #${pedidoId} pago confirmado pero no hay delivery activo`);
    }
  } catch (error) {
    console.error("Error auto-assigning delivery:", error);
  }
}

export async function transcribeWhatsAppAudio(mediaId: string, accessToken: string): Promise<string | null> {
  try {
    // Step 1: Get media URL from WhatsApp
    // DELYWA: versión vigente de la Graph API (el original usaba v18.0, ya retirada).
    const mediaResponse = await graphFetch(
      `${mediaId}`,
      {
        headers: {
          "Authorization": `Bearer ${accessToken}`,
        },
      }
    );

    if (!mediaResponse.ok) {
      console.error("Error getting media URL: HTTP", mediaResponse.status);
      return null;
    }

    const mediaData = (await mediaResponse.json()) as any;
    const mediaUrl = mediaData.url;

    if (!mediaUrl) {
      console.error("No media URL returned");
      return null;
    }

    // Step 2: Download the audio file
    const audioResponse = await fetchExterno(mediaUrl, {
      headers: {
        "Authorization": `Bearer ${accessToken}`,
      },
    });

    if (!audioResponse.ok) {
      console.error("Error downloading audio: HTTP", audioResponse.status);
      return null;
    }

    const audioBuffer = await audioResponse.arrayBuffer();
    
    // Step 3: Create a File-like object for OpenAI API using toFile helper
    const audioFile = await toFile(
      Buffer.from(audioBuffer),
      "audio.ogg",
      { type: "audio/ogg" }
    );

    // Step 4: Transcribe with OpenAI Whisper API with Dominican Spanish hints
    const transcription = await openaiWhisper.audio.transcriptions.create({
      file: audioFile,
      model: "whisper-1",
      language: "es",
      prompt: "Colmado República Dominicana. Cibaeño: caine, cuaito, poique, veldá. Sureño: calne, puelco, velde, azuca, guineo, batata, ñame. Capitalino: klk, que lo que, dime a ver, ta to, tato, wawawa, tiguere, vaina, pariguayo, tripeo. Productos: pica pollo, chimi, yaroa, morir soñando, mofongo, mangú, locrio, sancocho, asopao, la bandera, picadera, fritura, empanada, quipe, pastelito, chenchen, chacá, tostones, plátano, yuca, habichuela, arroz, pollo, carne, queso, pan, leche, huevo, agua, refresco, jugo",
    });

    console.log(`Transcribed audio: "${transcription.text}"`);
    return transcription.text;
  } catch (error) {
    console.error("Error transcribing audio:", error);
    return null;
  }
}

