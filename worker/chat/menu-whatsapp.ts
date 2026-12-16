// Texto del menú que el bot de WhatsApp envía al cliente (sacado de motor-whatsapp.ts sin cambiar su lógica).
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


export function emojiParaProductoWA(nombre: string): string {
  const EMOJI_MAP: Array<[RegExp, string]> = [
    [/pl[áa]tano|guineo|verde/i, "🍌"],
    [/huevo/i, "🥚"],
    [/aceite/i, "🫒"],
    [/arroz/i, "🍚"],
    [/salami|salchich|embutido/i, "🌭"],
    [/cerveza|presidente|corona|brahma|six/i, "🍺"],
    [/queso/i, "🧀"],
    [/az[úu]car/i, "🍬"],
    [/pan\b|pancito/i, "🍞"],
    [/leche/i, "🥛"],
    [/habichuela|frijol|guandul/i, "🫘"],
    [/pollo|pica pollo/i, "🍗"],
    [/carne|res|bistec|churrasco|bandera/i, "🥩"],
    [/cerdo|puerco|chuleta/i, "🥓"],
    [/hamburgues|chimi/i, "🍔"],
    [/yaroa|papa frita|papas fritas|fritura/i, "🍟"],
    [/empanada|pastelito|quipe/i, "🥟"],
    [/mang[úu]|mofongo|maduro/i, "🍳"],
    [/sandwich|s[áa]ndwich|club/i, "🥪"],
    [/pizza/i, "🍕"],
    [/taco/i, "🌮"],
    [/sopa|sancocho|asopao|caldo/i, "🍲"],
    [/espagueti|spaghetti|pasta|fideo/i, "🍝"],
    [/ensalada/i, "🥗"],
    [/agua/i, "💧"],
    [/refresco|soda|malta|coca|pepsi/i, "🥤"],
    [/jugo|morir so[ñn]ando|batida|licuado/i, "🧃"],
    [/caf[ée]/i, "☕"],
    [/t[ée]\b/i, "🍵"],
    [/cigarr|malboro|marlboro|nacional|tabaco/i, "🚬"],
    [/yuca|batata|[ñn]ame|v[íi]veres/i, "🥔"],
    [/tomate/i, "🍅"],
    [/cebolla|ajo|saz[óo]n|condimento/i, "🧅"],
    [/lim[óo]n|naranja|china/i, "🍋"],
    [/manzana/i, "🍎"],
    [/mantequilla|margarina/i, "🧈"],
    [/helado|mantecado/i, "🍨"],
    [/flan|dulce|postre|bizcocho|cake|pastel/i, "🍮"],
    [/jab[óo]n|detergente|cloro|limpieza|desinfect/i, "🧼"],
    [/papel|servilleta/i, "🧻"],
    [/dulce|caramelo|chocolate/i, "🍬"],
  ];
  const n = (nombre || "").trim();
  for (const [regex, emoji] of EMOJI_MAP) {
    if (regex.test(n)) return emoji;
  }
  return "🛒";
}

export function buildMenuDisplayWA(
  productos: { nombre: string; precio: string; categoria: string | null; disponible: boolean }[],
  monedaSimbolo: string,
  colmadoSlug: string | null | undefined,
  colmadoId: number
): string {
  const disponibles = productos.filter(p => p.disponible);
  if (disponibles.length === 0) return "";

  const CATEGORY_EMOJIS: Record<string, string> = {
    bebidas: "🥤", bebida: "🥤",
    comidas: "🍽️", comida: "🍽️", almuerzo: "🍽️", cena: "🍽️",
    desayuno: "☕", merienda: "🥪",
    pollo: "🍗", carnes: "🥩", carne: "🥩", res: "🥩",
    mariscos: "🦐", pescado: "🐟",
    frutas: "🍓", verduras: "🥦", vegetales: "🥦",
    postres: "🍮", dulces: "🍬", helados: "🍦",
    pizzas: "🍕", pizza: "🍕",
    hamburguesas: "🍔", burger: "🍔",
    tacos: "🌮", burritos: "🌯",
    ensaladas: "🥗", ensalada: "🥗",
    sopas: "🍜", sopa: "🍜",
    snacks: "🍿", "entradas": "🥗",
    licores: "🍺", cervezas: "🍺",
    general: "📦", otros: "📦",
  };

  function emojiForCategory(cat: string): string {
    const key = cat.toLowerCase().trim();
    for (const [keyword, emoji] of Object.entries(CATEGORY_EMOJIS)) {
      if (key.includes(keyword)) return emoji;
    }
    return "🏷️";
  }

  const porCategoria: Record<string, typeof disponibles> = {};
  for (const p of disponibles) {
    const cat = p.categoria || "General";
    if (!porCategoria[cat]) porCategoria[cat] = [];
    porCategoria[cat].push(p);
  }

  const LINE_WIDTH = 32; // approximate chars visible in WA monospace
  let text = "";
  for (const [categoria, prods] of Object.entries(porCategoria)) {
    const emoji = emojiForCategory(categoria);
    text += `${emoji} *${categoria}*\n`;
    text += `━━━━━━━━━━━━\n`;
    for (const p of prods) {
      const emoji = emojiParaProductoWA(p.nombre);
      const precio = `${monedaSimbolo}${parseFloat(p.precio).toFixed(0)}`;
      // emoji + space = 2 extra chars in the prefix "• 🛒 "
      const maxNombreLen = LINE_WIDTH - precio.length - 5; // "• " + emoji + " " + " "
      const nombre = p.nombre.length > maxNombreLen
        ? p.nombre.substring(0, maxNombreLen - 1) + "…"
        : p.nombre;
      const dotsLen = LINE_WIDTH - 4 - nombre.length - precio.length;
      const dots = dotsLen > 0 ? ".".repeat(dotsLen) : " ";
      text += `• ${emoji} ${nombre}${dots}${precio}\n`;
    }
    text += "\n";
  }

  const slug = colmadoSlug || `COLMADO${colmadoId}`;
  const baseUrl = urlBasePublica();
  text += `🔗 *Ver menú completo con fotos:* ${baseUrl}/menu/${slug}`;
  return text.trim();
}

