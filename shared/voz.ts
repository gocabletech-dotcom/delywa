// Delywa por voz: entender lo que dice el colmadero y contestarle en palabras (Fase 1: leer y navegar; Fase 2: acciones con confirmación).
// Todo son funciones puras (sin navegador ni red) para poder probarlas con frases inventadas.
// Primero reglas; la IA no interviene aquí. Las acciones nunca se ejecutan solas: pasan por ejecutar(), que decide si pregunta antes.

export type Intencion =
  | "contar" | "leer_pendientes" | "siguiente" | "anterior" | "leer_pedido" | "repetir" | "ayuda" | "callar" | "si" | "no" | "desconocido"
  | "aceptar" | "preparar" | "listo" | "entregado" | "cancelar" | "asignar" | "pago"
  | "ventas_hoy" | "fiado_total" | "deuda_de" | "agotados" | "abono" | "fiar" | "vender";

/** Lo que dijo el cliente en una venta: «dos arroz». La cantidad sin decir es uno. */
export interface ItemDicho { cantidad: number; nombre: string }
export type MetodoVenta = "efectivo" | "tarjeta" | "transferencia" | "fiado";

/** numero y nombre dicen de qué pedido se habla; sin ellos se usa el que está resaltado. */
export interface Comando {
  intencion: Intencion; numero?: number; nombre?: string; monto?: number; repartidor?: string;
  /** Venta de mostrador: lo vendido y cómo pagó. Con «fiado», nombre es el cliente. */
  items?: ItemDicho[]; metodo?: MetodoVenta;
  /** «el último de Wally»: el más reciente, también entre los ya entregados. */
  ultimo?: boolean;
}

export const sinAcentos = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Minúsculas, sin acentos ni signos; los espacios sobrantes se quitan. */
export const normalizar = (t: string) => sinAcentos(String(t ?? "").toLowerCase()).replace(/[¿?¡!.,;:"“”()]/g, " ").replace(/\s+/g, " ").trim();

const UNIDADES: Record<string, number> = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29 };
const DECENAS: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
const CENTENAS: Record<string, number> = { cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900 };

/** «doscientos catorce» → 214, «214» → 214, «treinta y cinco» → 35. Hasta 9,999. Sin número, null. */
export function numeroDePalabras(texto: string): number | null {
  const t = normalizar(texto);
  const digitos = t.match(/\d+/);
  if (digitos) return Number(digitos[0]);
  const palabras = t.split(" ").filter((p) => p && p !== "y" && p !== "con");
  let total = 0, actual = 0, visto = false;
  for (const p of palabras) {
    if (p in UNIDADES) { actual += UNIDADES[p]; visto = true; }
    else if (p in DECENAS) { actual += DECENAS[p]; visto = true; }
    else if (p in CENTENAS) { actual += CENTENAS[p]; visto = true; }
    else if (p === "mil") { total += (actual || 1) * 1000; actual = 0; visto = true; }
    else if (visto) break; // terminó el número
  }
  return visto ? total + actual : null;
}

const tiene = (t: string, ...frases: string[]) => frases.some((f) => new RegExp(`(^|\\s)${f}(\\s|$)`).test(t));



// ---------- Mostrador, fiado y consultas ----------

const NUM_TOKEN = new Set([...Object.keys(UNIDADES), ...Object.keys(DECENAS), ...Object.keys(CENTENAS), "mil"]);
const esNumero = (w: string) => /^\d+$/.test(w) || NUM_TOKEN.has(w);
const ARTICULOS = new Set(["de", "del", "la", "el", "los", "las", "un", "una", "unos", "unas"]);

/** Primer número que se dice en la frase («abonó quinientos» → 500). Null si no hay. */
export function primerNumero(t: string): number | null {
  const w = normalizar(t).split(" ");
  const i = w.findIndex(esNumero);
  if (i === -1) return null;
  let j = i;
  while (j < w.length && (esNumero(w[j]) || (w[j] === "y" && j + 1 < w.length && esNumero(w[j + 1])))) j++;
  return numeroDePalabras(w.slice(i, j).join(" "));
}

/** «dos arroz y una Presidente grande» → [{2, arroz}, {1, presidente grande}]. «y» solo separa si sigue otra cantidad. */
export function parsearItems(texto: string): ItemDicho[] {
  const w = normalizar(texto).replace(/\b(pesos?)\b/g, " ").split(" ").filter(Boolean);
  const items: ItemDicho[] = [];
  let i = 0;
  while (i < w.length) {
    let cantidad = 1, j = i;
    if (esNumero(w[j]) || ["un", "una", "uno"].includes(w[j])) {
      let k = j;
      while (k < w.length && (esNumero(w[k]) || ["un", "una", "uno"].includes(w[k]) || (w[k] === "y" && k + 1 < w.length && esNumero(w[k + 1]) && esNumero(w[k - 1] ?? "")))) k++;
      const n = numeroDePalabras(w.slice(j, k).join(" ").replace(/\b(una|uno)\b/g, "un"));
      cantidad = n ?? 1; j = k;
    }
    const nombre: string[] = [];
    while (j < w.length) {
      if (w[j] === "y" && j + 1 < w.length && (esNumero(w[j + 1]) || ["un", "una", "uno"].includes(w[j + 1])) && nombre.length) { j++; break; }
      if (nombre.length && (esNumero(w[j]) && !/^(tres)$/.test(w[j] ?? ""))) break; // empieza otra cantidad
      nombre.push(w[j]); j++;
    }
    const limpio = nombre.filter((x, idx) => !(idx === 0 && ARTICULOS.has(x))).join(" ").trim();
    if (limpio) items.push({ cantidad: Math.max(1, cantidad), nombre: limpio });
    i = Math.max(j, i + 1);
  }
  return items;
}

const quitarMetodo = (t: string) => t.replace(/\b(en|por|con|a|de)?\s*(efectivo|cash|tarjeta|transferencia|fiado)\b/g, " ").replace(/\s+/g, " ").trim();
const nombreFiado = (t: string): string | null => {
  const m = t.match(/\b(?:a\s+(?:la\s+cuenta\s+de\s+)?|cuenta\s+de\s+|fiado\s+a\s+|aselo\s+a\s+|selo\s+a\s+)(?:dona\s+|don\s+)?([a-z]+(?:\s+[a-z]+)?)$/);
  return m ? m[1] : null;
};

/** Consultas y movimientos de dinero. null si la frase no es de este tipo. */
function interpretarNegocio(t: string): Comando | null {
  if (/\b(vendi|vendimos|llevo vendido|vendido hoy)\b/.test(t) || /\b(ventas)\b.*\b(hoy|dia)\b/.test(t) || /\bcomo van las ventas\b/.test(t)) {
    if (/\b(cuanto|cuantos|como|que)\b/.test(t) || /\bventas\b/.test(t)) return { intencion: "ventas_hoy" };
  }
  if (/\bque\b.*\b(se acabo|se acabaron|se esta acabando|se estan acabando|falta|faltan|queda poco|quedan pocos|agotado|agotados)\b/.test(t) || /\b(productos|cosas)\s+(agotad[oa]s|que se acabaron|que faltan)\b/.test(t) || /\binventario bajo\b/.test(t)) return { intencion: "agotados" };
  const debe = t.match(/\bcuanto\s+(?:me\s+)?(?:deben|debe|adeuda|tiene de fiado|esta debiendo)\b\s*(?:en total)?\s*(?:dona\s+|don\s+)?([a-z]+(?:\s+[a-z]+)?)?$/);
  if (debe) return debe[1] && !["en", "total", "de", "fiado", "hoy", "todos"].includes(debe[1]) ? { intencion: "deuda_de", nombre: debe[1] } : { intencion: "fiado_total" };
  if (/\bcuanto\b.*\b(hay|tengo|llevo|queda)\b.*\bfiado\b/.test(t) || /\btotal\b.*\bfiado\b/.test(t) || /\bcuanto me deben\b/.test(t)) return { intencion: "fiado_total" };
  const saldo = t.match(/\b(?:saldo|deuda)\s+de\s+(?:dona\s+|don\s+)?([a-z]+(?:\s+[a-z]+)?)$/);
  if (saldo) return { intencion: "deuda_de", nombre: saldo[1] };

  // Abono: «doña Rosa abonó 500», «abónale 500 a doña Rosa», «Rosa me pagó 300»
  if (/\b(abono|abona|abonale|abonar|abonado|me pago|me dio|pago de fiado|dejo)\b/.test(t) && primerNumero(t) !== null) {
    const monto = primerNumero(t)!;
    const antes = t.match(/^(?:dona\s+|don\s+)?([a-z]+(?:\s+(?!me\b|abono\b|pago\b|dio\b|dejo\b)[a-z]+)?)\s+(?:me\s+)?(?:abono|pago|dio|dejo)\b/);
    const nombre = nombreFiado(t.replace(/\bpesos?\b/g, "").replace(/\s+/g, " ").trim()) ?? antes?.[1];
    return { intencion: "abono", monto, ...(nombre ? { nombre } : {}) };
  }
  // Fiar: «fíale 500 a doña Rosa», «anótale 500 a Rosa»
  if (/\b(fiale|fiar|fiarle|anotale|cargale|cargar)\b/.test(t) && primerNumero(t) !== null && !/\b(vende|vendele|vendeme)\b/.test(t)) {
    const nombre = nombreFiado(t.replace(/\bpesos?\b/g, "").replace(/\s+/g, " ").trim());
    return { intencion: "fiar", monto: primerNumero(t)!, ...(nombre ? { nombre } : {}) };
  }
  // Venta de mostrador: «véndele dos arroz y una Presidente», «cobra tres pan en tarjeta», «venta de 2 pollos a Rosa fiado»
  const v = t.match(/^(?:vende|vendele|vendeme|vendelo|vende me|cobra|cobrale|cobrame|registra(?:\s+una)?\s+venta\s+de|anota(?:\s+una)?\s+venta\s+de|venta\s+de)\s+(.+)$/);
  if (v) {
    let resto = v[1];
    let metodo: MetodoVenta = "efectivo";
    let nombre: string | undefined;
    const f = resto.match(/\b(?:fiado|fiaselo|fiasela|fiale)\b.*$|\ba\s+(?:la\s+cuenta\s+de\s+)?(?:dona\s+|don\s+)?([a-z]+)\s+(?:a\s+)?fiado$/);
    if (f) { metodo = "fiado"; nombre = nombreFiado(resto.replace(/\b(fiado)\b/g, "").trim()) ?? f[1] ?? undefined; resto = resto.slice(0, f.index).trim(); }
    else if (/\btarjeta\b/.test(resto)) metodo = "tarjeta";
    else if (/\btransferencia\b/.test(resto)) metodo = "transferencia";
    const items = parsearItems(quitarMetodo(resto));
    if (items.length) return { intencion: "vender", items, metodo, ...(nombre ? { nombre } : {}) };
  }
  return null;
}

const PARADA = "(?:en|por|a|con|total|para)";
/** Palabras que no pueden ser parte del nombre del cliente. */
const NO_NOMBRE = /^(ponlo|ponla|pon|listo|lista|mandalo|mandala|manda|envialo|enviala|cancelalo|cancelala|cancela|aceptalo|aceptala|acepta|confirmalo|confirmala|preparalo|preparala|prepara|entregado|entregada|entregalo|ya|esta|que|y|en|por|a|con|para|hoy|ayer)$/;

/** De qué pedido se habla: «el pedido 214», «el 214», «el de Ana». Sin nada de eso, el que está resaltado. */
function objetivoDe(t: string): { numero?: number; nombre?: string } {
  const p = t.match(new RegExp(`\\b(?:pedido|orden)\\s+(?:numero\\s+)?([a-z0-9 ]+?)(?=\\s+${PARADA}\\b|$)`));
  if (p) { const n = numeroDePalabras(p[1]); if (n !== null && n > 0) return { numero: n }; }
  const e = t.match(/\bel\s+(\d+)\b/);
  if (e) return { numero: Number(e[1]) };
  const q = t.match(new RegExp(`\\b(?:el|la)\\s+de\\s+(?:dona\\s+|don\\s+)?([a-z]+(?:\\s+[a-z]+)?)(?=\\s+${PARADA}\\b|$)`));
  if (q && !NO_NOMBRE.test(q[1].split(" ").pop()!)) return { nombre: q[1] };
  // «el de Wally ponlo listo», «lo de Ana mándalo con Juan»: el nombre llega hasta la primera palabra de orden.
  const q2 = t.match(/\b(?:el|la|lo)\s+de\s+(?:dona\s+|don\s+)?([a-z]+(?:\s+[a-z]+)?)/);
  if (q2) { const palabras = q2[1].split(" "); const corte = palabras.findIndex((w) => NO_NOMBRE.test(w)); const n = (corte === -1 ? palabras : palabras.slice(0, corte)).join(" "); if (n) return { nombre: n }; }
  return {};
}

/** Órdenes que cambian un pedido. Devuelve null si la frase no es una orden. */
function interpretarAccion(t: string, _crudo: string): Comando | null {
  if (/\b(pago|pagado|pago ya|comprobante|transferencia)\b/.test(t) && /\b(confirma|confirmalo|aprueba|aprobalo|acepta|marca|marcalo|ya pago|revisa)\b/.test(t)) return { intencion: "pago" };
  if (/\b(cancela|cancelalo|cancelala|anula|anulalo|anulala|rechaza|rechazalo|rechazala)\b/.test(t)) return { intencion: "cancelar", ...objetivoDe(t) };
  if (/\b(acepta|aceptalo|aceptala|confirma|confirmalo|confirmala|aprueba|aprobalo|aprobala)\b/.test(t)) {
    const partes = t.split(new RegExp(`\\b(?:en|por|a|total)\\b`));
    const cola = partes.length > 1 ? partes[partes.length - 1].replace(/\bpesos?\b/g, "").trim() : "";
    const monto = cola ? numeroDePalabras(cola) : null;
    return { intencion: "aceptar", ...objetivoDe(t), ...(monto && monto > 0 ? { monto } : {}) };
  }
  const asig = t.match(/\b(?:mandalo|mandala|envialo|enviala|asignalo|asignala|asigna|dalo|daselo|daselas|llevalo|que lo lleve|que lo lleva|manda|envia)\b.*?\b(?:con|a|lleve|lleva)\s+([a-z]+(?:\s+[a-z]+)?)$/);
  if (asig) return { intencion: "asignar", repartidor: asig[1], ...objetivoDe(t.replace(/\b(?:con|a)\s+[a-z]+(?:\s+[a-z]+)?$/, "")) };
  if (/\b(mandalo|mandala|envialo|enviala|asignalo|asignala|daselo|llevalo)\b/.test(t)) return { intencion: "asignar", ...objetivoDe(t) };
  if (/\b(prepara|preparalo|preparala|a preparar|empieza a preparar|empezar a preparar|en preparacion|cocinalo|ponlo a preparar|empiezalo)\b/.test(t)) return { intencion: "preparar", ...objetivoDe(t) };
  if (/\b(entregado|entregada|entregalo|lo entregaron|lo entregue|ya entregue|ya lo entregaron|entregaron)\b/.test(t)) return { intencion: "entregado", ...objetivoDe(t) };
  if (/\b(listo|lista|terminado|terminada|despachado)\b/.test(t) && !/\b(cuantos|cuantas|hay|tengo|pedidos)\b/.test(t)) return { intencion: "listo", ...objetivoDe(t) };
  return null;
}

// ---------- Relleno y nombres parecidos ----------

/** Lo que se dice antes de la orden y no cambia nada: «oye, búscame…», «por favor dime…». */
const RELLENO = /^(?:(?:oye|oiga|mira|mire|ok|okay|bueno|bien|a ver|ey|hey|claro|por favor|porfa|hazme el favor de|hazme el favor y|me haces el favor de|quiero|quisiera|necesito|puedes|podrias|me puedes)\s+)+/;
const VER = "(?:buscame|busca|buscar|buscalo|traeme|trae|ensename|ensena|muestrame|muestra|dime|leeme|lee|abre|abreme|ver|mirame|mira|dame|ponme|pon|sacame|saca|quiero ver|dejame ver)";

export function quitarRelleno(t: string): string {
  const s = t.replace(RELLENO, "").replace(/\s+(?:por favor|porfa|gracias)$/, "").trim();
  return s || t;
}

/** Quita lo que suena igual en el español dominicano y en los errores del dictado: «Wali», «Gualy», «Wally». */
export function sonido(t: string): string {
  return normalizar(t)
    .replace(/^gu(?=[aeiou])|^w/g, "u").replace(/\s(?:gu(?=[aeiou])|w)/g, " u")
    .replace(/v/g, "b").replace(/ll/g, "y").replace(/[zc](?=[ei])/g, "s").replace(/z/g, "s").replace(/h/g, "")
    .replace(/qu/g, "k").replace(/c(?=[aou])/g, "k").replace(/(?<=[a-z])i\b/g, "y").replace(/([a-z])\1+/g, "$1");
}

function distancia(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** ¿El nombre que se dijo es el de este cliente? Basta con que cada palabra dicha se parezca a una del nombre. */
export function nombreParecido(dicho: string, cliente: string): boolean {
  const a = normalizar(dicho), b = normalizar(cliente);
  if (!a || !b) return false;
  if (b.includes(a)) return true;
  const palabrasCliente = sonido(b).split(" ");
  return sonido(a).split(" ").filter((w) => !["de", "del", "la", "el", "don", "dona"].includes(w)).every((w) =>
    palabrasCliente.some((c) => c === w || c.startsWith(w) && w.length >= 3 || (w.length >= 4 && distancia(w, c) <= (w.length >= 7 ? 2 : 1))));
}

/** «búscame el último pedido de Wally», «lo de Ana», «qué pidió Rosa», «el pedido de ayer de Juan». Nada de acciones aquí. */
function buscarPedido(t: string): Comando | null {
  if (/\b(cancela|anula|rechaza|acepta|confirma|aprueba|manda|envia|asigna|prepara|entrega|listo|lista)\w*\b/.test(t)) return null;
  const nombre = "(?:dona\\s+|don\\s+|la\\s+senora\\s+|el\\s+senor\\s+)?([a-z]+(?:\\s+[a-z]+){0,2}?)";
  const fin = "(?:\\s+(?:de\\s+)?(?:hoy|ayer|anoche))?$";
  const ultimo = new RegExp(`^(?:${VER}\\s+)?(?:el|la|los|las)?\\s*(?:ultim[oa]s?|mas reciente)\\s+(?:pedidos?\\s+|orden(?:es)?\\s+)?(?:que\\s+(?:hizo|pidio|mando)\\s+|de\\s+)${nombre}${fin}`);
  const deQuien = new RegExp(`^(?:${VER}\\s+)?(?:lo|el|la|los|las)?\\s*(?:pedidos?\\s+|orden(?:es)?\\s+)?(?:de|del)\\s+${nombre}${fin}`);
  const pidio = new RegExp(`^(?:${VER}\\s+)?(?:que|lo que)\\s+(?:pidio|mando a pedir|encargo|compro)\\s+${nombre}${fin}`);
  for (const [re, esUltimo] of [[ultimo, true], [pidio, true], [deQuien, false]] as const) {
    const m = t.match(re);
    if (m && m[1] && !["hoy", "ayer", "antes", "nuevo", "nuevos"].includes(m[1])) return { intencion: "leer_pedido", nombre: m[1], ...(esUltimo ? { ultimo: true } : {}) };
  }
  // «búscame el pedido 214», «trae la orden 9»
  const n = t.match(new RegExp(`^${VER}\\s+(?:el\\s+|la\\s+)?(?:pedido|orden)\\s+(?:numero\\s+)?([a-z0-9 ]+)$`));
  if (n) { const num = numeroDePalabras(n[1]); if (num !== null && num > 0) return { intencion: "leer_pedido", numero: num }; }
  return null;
}

/** Entiende una frase corta del colmadero. Lo que no reconoce es «desconocido»: nunca se adivina. */
export function interpretar(texto: string): Comando {
  const crudo = String(texto ?? "").replace(/(\d)[,.](\d{3})(?!\d)/g, "$1$2"); // «1,200» es mil doscientos
  const t = quitarRelleno(normalizar(crudo));
  if (!t) return { intencion: "desconocido" };
  const buscar = buscarPedido(t);
  if (buscar) return buscar;
  if (/^(si|sii+|claro|dale|correcto|afirmativo|confirmo|eso es|ok|okay)$/.test(t)) return { intencion: "si" };
  if (/^(no|nop|negativo|nada|olvidalo|dejalo asi)$/.test(t)) return { intencion: "no" };
  if (/^(callate|silencio|para|parate|basta|calla|deja de hablar|ya|cancela la lectura|ya esta bien|gracias)$/.test(t)) return { intencion: "callar" };
  if (tiene(t, "que hay de nuevo")) return { intencion: "leer_pendientes" };
  if (tiene(t, "ayuda", "que puedo decir", "que puedes hacer", "que comandos", "como te uso")) return { intencion: "ayuda" };
  if (tiene(t, "repite", "repitelo", "repiteme", "otra vez", "de nuevo", "como dijiste", "no te oi", "no entendi")) return { intencion: "repetir" };
  const negocio = interpretarNegocio(t);
  if (negocio) return negocio;
  if (/(cuantos|cuantas|cuanto)\b.*\b(pedidos?|pendientes?|ordenes|tengo|hay|faltan)/.test(t) || tiene(t, "cuantos pedidos hay")) return { intencion: "contar" };
  const accion = interpretarAccion(t, crudo);
  if (accion) return accion;
  if (tiene(t, "el siguiente", "siguiente", "proximo", "el proximo", "el que sigue", "el otro", "pasa al otro", "pasalo")) return { intencion: "siguiente" };
  if (tiene(t, "el anterior", "anterior", "el de antes", "regresa", "vuelve atras", "el que estaba")) return { intencion: "anterior" };
  // «léeme el pedido 214», «el 214», «pedido doscientos catorce»
  const conNumero = t.match(/(?:pedido|orden|numero|el|la)\s+(?:numero\s+)?((?:\d+|[a-z]+(?:\s+(?:y\s+)?[a-z]+){0,3}))$/);
  if (/\b(pedido|orden|numero)\b/.test(t) || /^(lee(me)?|dime|abre|abreme|muestrame|ensenam?e)\s+(el\s+)?\d+$/.test(t) || /^el\s+\d+$/.test(t)) {
    const cola = t.replace(/^.*\b(pedido|orden|numero)\s+(numero\s+)?/, "");
    const n = numeroDePalabras(cola.split(" ").slice(0, 4).join(" ")) ?? (conNumero ? numeroDePalabras(conNumero[1]) : null);
    if (n !== null && n > 0) return { intencion: "leer_pedido", numero: n };
  }
  const n2 = t.match(/^(?:lee(?:me)?|dime|abre|abreme|muestrame)\s+(?:el\s+)?(\d+)$/) ?? t.match(/^el\s+(\d+)$/);
  if (n2) return { intencion: "leer_pedido", numero: Number(n2[1]) };
  // «el de Ana», «léeme el de Pedro Pérez»
  const deQuien = t.match(/\b(?:el|la)\s+de\s+(?:do[nñ]a?\s+|don\s+)?([a-z]+(?:\s+[a-z]+){0,2})$/);
  if (deQuien) return { intencion: "leer_pedido", nombre: deQuien[1] };
  if (tiene(t, "pendientes", "pendiente", "que tengo", "que hay", "lee los pedidos", "leeme los pedidos", "los pedidos", "pedidos nuevos", "que me falta", "lee pendientes", "que hay de nuevo", "que llego", "hay pedidos", "resumen")) return { intencion: "leer_pendientes" };
  return { intencion: "desconocido" };
}

// ---------- Hablar los pedidos ----------

export interface PedidoVoz {
  id: number; clienteNombre: string; productos: string; total: string; totalConfirmado: string | null;
  tipoEntrega?: "delivery" | "pickup"; estado: string; costoDeliveryAplicado?: string | null;
}

const ESTADO_HABLADO: Record<string, string> = {
  pendiente_confirmacion: "por confirmar", pendiente: "por preparar", en_preparacion: "en preparación", listo: "listo", en_camino: "en camino",
  esperando_pago: "esperando el pago", esperando_comprobante: "esperando el comprobante", esperando_confirmacion_sustituciones: "esperando respuesta por un cambio",
};
export const estadoHablado = (e: string) => ESTADO_HABLADO[e] ?? e.replace(/_/g, " ");

/** Dinero en palabras que el sintetizador lee bien: «450 pesos». */
export function dineroHablado(valor: string | number | null | undefined, moneda = "RD$"): string {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return "";
  const entero = Math.round(n * 100) % 100 === 0;
  const txt = entero ? String(Math.round(n)) : n.toFixed(2).replace(".", " con ");
  return `${txt} ${moneda === "RD$" || moneda === "$" ? "pesos" : moneda}`;
}

const NUM_PALABRA = ["cero", "un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez"];

export function productosHablados(productos: string): string {
  let lista: any[] = [];
  try { const l = JSON.parse(productos); if (Array.isArray(l)) lista = l; else return String(productos); } catch { return String(productos || "sin productos"); }
  const partes = lista.map((p) => {
    const nombre = String(p?.nombre ?? "").trim();
    if (!nombre) return "";
    const c = Number(p?.cantidad);
    return Number.isFinite(c) && c > 0 ? `${c <= 10 ? NUM_PALABRA[c] : c} ${nombre}` : nombre;
  }).filter(Boolean);
  if (!partes.length) return "sin productos";
  return partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

export function pedidoHablado(p: PedidoVoz, moneda = "RD$"): string {
  const total = dineroHablado(p.totalConfirmado || p.total, moneda);
  return [
    `Pedido ${p.id} de ${p.clienteNombre}.`,
    p.tipoEntrega === "pickup" ? "Lo recogen en el negocio." : "Es delivery.",
    `${productosHablados(p.productos)}.`,
    total ? `Total, ${total}.` : "El total está por confirmar.",
    `Está ${estadoHablado(p.estado)}.`,
  ].join(" ");
}

/** Una línea por producto, para mostrar en grande: «2 pollo». */
export function productosLista(productos: string): string[] {
  try {
    const l = JSON.parse(productos);
    if (!Array.isArray(l)) return [String(productos)];
    return l.map((x) => { const n = String(x?.nombre ?? "").trim(); const c = Number(x?.cantidad); return n ? (Number.isFinite(c) && c > 0 ? `${c} ${n}` : n) : ""; }).filter(Boolean);
  } catch { return productos ? [String(productos)] : []; }
}

/** Lo que se dice cuando entra un pedido nuevo (lectura automática). */
export function pedidoNuevoHablado(p: PedidoVoz): string {
  return `Pedido nuevo, número ${p.id}, de ${p.clienteNombre}. ${p.tipoEntrega === "pickup" ? "Lo recogen en el negocio." : "Es delivery."} ${productosHablados(p.productos)}. ¿En cuánto lo acepto? Di: acéptalo en, y el total.`;
}

// ---------- Ejecutar el comando sobre la lista de pedidos ----------

/** Lo que el panel debe hacer. Nunca se arma con texto libre de la IA: sale solo de las órdenes de arriba. */
export interface AccionVoz {
  tipo: "estado" | "confirmar" | "asignar" | "venta" | "abono" | "cargo";
  /** Pedido de la acción; 0 en ventas nuevas y movimientos de fiado. */
  pedidoId: number;
  /** Venta de mostrador */
  items?: Array<{ menuProductoId: number; cantidad: number }>; metodo?: MetodoVenta;
  /** Fiado: la cuenta y el monto del abono o del cargo (en la venta, la cuenta a la que se fía). */
  cuentaId?: number; monto?: number;
  /** Evita registrar dos veces la misma venta si se repite el «sí». */
  idLocal?: string;
  estado?: string;
  total?: number;
  deliveryId?: number;
  /** Lo que se dice si sale bien. */
  hecho: string;
}

export interface Repartidor { id: number; nombre: string }
export interface ProductoVoz { id: number; nombre: string; precio: string | number; disponible: boolean; inventario: number | null; inventarioMinimo?: number | null }
export interface CuentaVoz { id: number; nombre: string; saldo: number; limite: number | null }
export interface VentasHoyVoz { totalVentas: string | number; pedidosEntregados: number; pedidosCancelados: number; pedidosPendientes?: number }

/** Qué datos del servidor hacen falta para contestar esta orden, para pedirlos frescos justo antes. */
export function datosNecesarios(cmd: Comando): Array<"ventas" | "fiado" | "menu"> {
  switch (cmd.intencion) {
    case "ventas_hoy": return ["ventas"];
    case "fiado_total": case "deuda_de": case "abono": case "fiar": return ["fiado"];
    case "agotados": return ["menu"];
    case "vender": return cmd.metodo === "fiado" ? ["menu", "fiado"] : ["menu"];
    default: return [];
  }
}

const singular = (w: string) => (w.length > 4 && /ces$/.test(w) ? w.slice(0, -3) + "z" : w.length > 4 && /(ones|ores|ares)$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
const fichas = (t: string) => normalizar(t).split(" ").filter((x) => x && !ARTICULOS.has(x)).map(singular);

/** El producto del menú que se quiso decir. Si hay dos igual de buenos, no escoge: pregunta. */
export function buscarProducto(dicho: string, menu: ProductoVoz[]): { producto: ProductoVoz } | { ambiguos: ProductoVoz[] } | { ninguno: true } {
  const q = fichas(dicho);
  if (!q.length) return { ninguno: true };
  const puntos = menu.map((p) => {
    const k = fichas(p.nombre);
    const dentro = q.every((x) => k.includes(x));
    const contiene = k.length > 0 && k.every((x) => q.includes(x));
    const igual = dentro && contiene && q.length === k.length;
    return { p, v: igual ? 100 : dentro ? 70 - (k.length - q.length) : contiene ? 60 : 0 };
  }).filter((x) => x.v > 0);
  if (!puntos.length) return { ninguno: true };
  const mejor = Math.max(...puntos.map((x) => x.v));
  const tops = puntos.filter((x) => x.v === mejor).map((x) => x.p);
  return tops.length === 1 ? { producto: tops[0] } : { ambiguos: tops };
}

const nuevoId = () => ((globalThis as { crypto?: { randomUUID?: () => string } }).crypto?.randomUUID?.() ?? `voz-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`);
export type NivelConfirmacion = "importante" | "todo";

export interface ContextoVoz {
  pedidos: PedidoVoz[]; enfocadoId: number | null; ultima: string; moneda?: string;
  /** Orden que se preguntó y espera «sí» o «no». */
  pendiente?: AccionVoz | null;
  repartidores?: Repartidor[];
  /** «importante»: pregunta antes de confirmar con total, cancelar, entregar y mandar con repartidor. «todo»: pregunta siempre. */
  confirmar?: NivelConfirmacion;
  /** Datos del negocio, traídos justo antes de contestar. Si faltan, se dice que no se pudo. */
  menu?: ProductoVoz[]; cuentas?: CuentaVoz[]; ventasHoy?: VentasHoyVoz | null;
}
export interface ResultadoVoz {
  respuesta: string; enfocadoId: number | null; callar?: boolean;
  /** Hacerla ya. */
  correr?: AccionVoz;
  /** Preguntar primero: la respuesta es la pregunta y la orden queda esperando «sí». */
  pedir?: AccionVoz;
  /** No está entre los activos (o pidió «el último»): buscarlo en todos los pedidos del negocio. */
  buscar?: { numero?: number; nombre?: string };
}

export const AYUDA = "Puedes decir: lee los pendientes, el siguiente, el pedido 214, el de Ana, búscame el último de Wally. Para actuar: acéptalo en 450, empieza a preparar, está listo, mándalo con Juan, entregado, o cancélalo. Del negocio: cuánto vendí hoy, qué se acabó, cuánto debe doña Rosa, doña Rosa abonó 500, o véndele dos arroz. Y repite, o cállate.";

/** Mismo texto de ayuda en fichas tocables en pantalla. */
export const SUGERENCIAS = ["Lee los pendientes", "¿Cuántos pedidos tengo?", "El siguiente", "Empieza a preparar", "Está listo", "¿Cuánto vendí hoy?", "¿Qué se acabó?", "Repite"];

const MAX_MONTO = 500_000;
const FINALES = ["entregado", "cancelado", "fusionado", "retorno", "rechazado"];

export function ejecutar(cmd: Comando, ctx: ContextoVoz): ResultadoVoz {
  const { pedidos, enfocadoId, ultima } = ctx;
  const moneda = ctx.moneda ?? "RD$";
  const nivel = ctx.confirmar ?? "importante";
  const idx = enfocadoId === null ? -1 : pedidos.findIndex((p) => p.id === enfocadoId);
  const leer = (i: number): ResultadoVoz => ({ respuesta: pedidoHablado(pedidos[i], moneda), enfocadoId: pedidos[i].id });
  const sinPedidos = "No tienes pedidos activos ahora mismo.";
  const aqui = (respuesta: string): ResultadoVoz => ({ respuesta, enfocadoId });

  /** El pedido al que se refiere la orden: el que se nombró o, si no, el resaltado. Nunca «el primero». */
  const objetivo = (): { p: PedidoVoz } | { error: string } => {
    if (cmd.numero !== undefined) {
      const p = pedidos.find((x) => x.id === cmd.numero);
      return p ? { p } : { error: `No encuentro el pedido ${cmd.numero} entre los activos.` };
    }
    if (cmd.nombre) {
      const buscado = normalizar(cmd.nombre);
      const exactos = pedidos.filter((x) => normalizar(x.clienteNombre).includes(buscado));
      const hallados = exactos.length ? exactos : pedidos.filter((x) => nombreParecido(cmd.nombre!, x.clienteNombre));
      if (hallados.length === 0) return { error: `No encuentro un pedido de ${cmd.nombre}.` };
      if (hallados.length > 1) return { error: `Hay ${hallados.length} pedidos de ${cmd.nombre}: ${hallados.map((x) => `el ${x.id}`).join(", ")}. Dime cuál.` };
      return { p: hallados[0] };
    }
    const p = idx === -1 ? undefined : pedidos[idx];
    return p ? { p } : { error: "¿De cuál pedido? Dime el número o el nombre del cliente." };
  };

  /** Pregunta o hace, según el nivel. Los que ya preguntan por su naturaleza se marcan con «importante». */
  const decidir = (p: PedidoVoz, accion: AccionVoz, pregunta: string, importante: boolean): ResultadoVoz =>
    importante || nivel === "todo" ? { respuesta: `${pregunta} Di sí o no.`, enfocadoId: p.id, pedir: accion } : { respuesta: "", enfocadoId: p.id, correr: accion };
  const noPuede = (p: PedidoVoz, queHace: string): ResultadoVoz => ({ respuesta: `El pedido ${p.id} está ${estadoHablado(p.estado)}, así que no puedo ${queHace} todavía.`, enfocadoId: p.id });

  /** La cuenta de fiado de la que se habla. Nunca adivina entre dos con el mismo nombre. */
  const cuentaDe = (c: Comando, x: ContextoVoz, sinNombre = "¿De quién? Dime el nombre del cliente."): { cuenta: CuentaVoz } | { error: string } => {
    if (!x.cuentas) return { error: "No pude consultar el fiado ahora. Puede que tu plan no lo incluya." };
    if (!c.nombre) return { error: sinNombre };
    const buscado = normalizar(c.nombre);
    const hallados = x.cuentas.filter((k) => normalizar(k.nombre).includes(buscado));
    if (hallados.length === 0) return { error: `No encuentro una cuenta de fiado de ${c.nombre}.` };
    if (hallados.length > 1) return { error: `Hay ${hallados.length} cuentas con ese nombre: ${hallados.slice(0, 4).map((k) => k.nombre).join(", ")}. Dime el nombre completo.` };
    return { cuenta: hallados[0] };
  };

  switch (cmd.intencion) {
    case "contar": {
      const n = pedidos.length;
      return aqui(n === 0 ? sinPedidos : n === 1 ? "Tienes un pedido activo." : `Tienes ${n} pedidos activos.`);
    }
    case "leer_pendientes": return pedidos.length ? leer(0) : aqui(sinPedidos);
    case "siguiente": {
      if (!pedidos.length) return aqui(sinPedidos);
      if (idx === -1) return leer(0);
      return idx >= pedidos.length - 1 ? aqui("Ese es el último pedido.") : leer(idx + 1);
    }
    case "anterior": {
      if (!pedidos.length) return aqui(sinPedidos);
      if (idx <= 0) return aqui(idx === -1 ? "Todavía no hemos empezado. Di: lee los pendientes." : "Ese es el primer pedido.");
      return leer(idx - 1);
    }
    case "leer_pedido": {
      if (cmd.ultimo && cmd.nombre) return { respuesta: "", enfocadoId, buscar: { nombre: cmd.nombre } };
      const o = objetivo();
      if ("error" in o) {
        // No está entre los activos: puede ser uno ya entregado o de otro día.
        if ((cmd.numero !== undefined || cmd.nombre) && !/^Hay \d+ pedidos/.test(o.error)) return { respuesta: "", enfocadoId, buscar: { numero: cmd.numero, nombre: cmd.nombre } };
        return aqui(o.error);
      }
      return leer(pedidos.indexOf(o.p));
    }
    case "repetir": return aqui(ultima || "Todavía no he dicho nada.");
    case "ayuda": return aqui(AYUDA);
    case "callar": return { respuesta: "", enfocadoId, callar: true };
    case "si": {
      if (!ctx.pendiente) return aqui("No tengo nada pendiente que confirmar.");
      return { respuesta: "", enfocadoId: ctx.pendiente.pedidoId, correr: ctx.pendiente };
    }
    case "no": return aqui(ctx.pendiente ? "Listo, no hice nada." : "No tengo nada pendiente que confirmar.");

    case "aceptar": {
      const o = objetivo(); if ("error" in o) return aqui(o.error);
      const { p } = o;
      if (p.estado !== "pendiente_confirmacion") return aqui(`El pedido ${p.id} ya está ${estadoHablado(p.estado)}.`);
      if (cmd.monto === undefined) return { respuesta: `¿En cuánto confirmo el pedido ${p.id} de ${p.clienteNombre}? Di por ejemplo: acéptalo en 450.`, enfocadoId: p.id };
      if (cmd.monto <= 0 || cmd.monto > MAX_MONTO) return { respuesta: "No entendí bien el monto. Dímelo otra vez.", enfocadoId: p.id };
      const conDelivery = p.tipoEntrega !== "pickup" ? ", con el delivery incluido" : "";
      const accion: AccionVoz = { tipo: "confirmar", pedidoId: p.id, total: cmd.monto, hecho: `Confirmado el pedido ${p.id} en ${dineroHablado(cmd.monto, moneda)}. Se le avisa al cliente.` };
      return decidir(p, accion, `¿Confirmo el pedido ${p.id} de ${p.clienteNombre} en ${dineroHablado(cmd.monto, moneda)}${conDelivery}? Se le avisa al cliente.`, true);
    }
    case "preparar": {
      const o = objetivo(); if ("error" in o) return aqui(o.error);
      const { p } = o;
      if (p.estado !== "pendiente") return noPuede(p, "empezar a prepararlo");
      return decidir(p, { tipo: "estado", pedidoId: p.id, estado: "en_preparacion", hecho: `Listo, el pedido ${p.id} de ${p.clienteNombre} está en preparación.` }, `¿Empiezo a preparar el pedido ${p.id}?`, false);
    }
    case "listo": {
      const o = objetivo(); if ("error" in o) return aqui(o.error);
      const { p } = o;
      if (p.estado !== "en_preparacion") return noPuede(p, "marcarlo listo");
      return decidir(p, { tipo: "estado", pedidoId: p.id, estado: "listo", hecho: `Listo, el pedido ${p.id} de ${p.clienteNombre} quedó listo.` }, `¿Marco el pedido ${p.id} de ${p.clienteNombre} como listo?`, false);
    }
    case "entregado": {
      const o = objetivo(); if ("error" in o) return aqui(o.error);
      const { p } = o;
      if (!["listo", "en_camino", "llegando"].includes(p.estado)) return noPuede(p, "marcarlo entregado");
      return decidir(p, { tipo: "estado", pedidoId: p.id, estado: "entregado", hecho: `Hecho, el pedido ${p.id} de ${p.clienteNombre} quedó entregado.` }, `¿Marco el pedido ${p.id} de ${p.clienteNombre} como entregado?`, true);
    }
    case "cancelar": {
      const o = objetivo(); if ("error" in o) return aqui(o.error);
      const { p } = o;
      if (FINALES.includes(p.estado)) return noPuede(p, "cancelarlo");
      return decidir(p, { tipo: "estado", pedidoId: p.id, estado: "cancelado", hecho: `Cancelado el pedido ${p.id} de ${p.clienteNombre}.` }, `¿Cancelo el pedido ${p.id} de ${p.clienteNombre}?`, true);
    }
    case "asignar": {
      const o = objetivo(); if ("error" in o) return aqui(o.error);
      const { p } = o;
      if (p.tipoEntrega === "pickup") return { respuesta: `El pedido ${p.id} lo recogen en el negocio: no lleva repartidor.`, enfocadoId: p.id };
      if (p.estado !== "listo") return noPuede(p, "mandarlo con un repartidor");
      if (!cmd.repartidor) return { respuesta: `¿Con cuál repartidor mando el pedido ${p.id}? Di por ejemplo: mándalo con Juan.`, enfocadoId: p.id };
      const buscado = normalizar(cmd.repartidor);
      const hallados = (ctx.repartidores ?? []).filter((r) => normalizar(r.nombre).includes(buscado));
      if (hallados.length === 0) return { respuesta: `No encuentro un repartidor que se llame ${cmd.repartidor}.`, enfocadoId: p.id };
      if (hallados.length > 1) return { respuesta: `Hay ${hallados.length} repartidores con ese nombre: ${hallados.map((r) => r.nombre).join(", ")}. Dime el nombre completo.`, enfocadoId: p.id };
      const r = hallados[0];
      return decidir(p, { tipo: "asignar", pedidoId: p.id, deliveryId: r.id, hecho: `Hecho, el pedido ${p.id} salió con ${r.nombre}.` }, `¿Mando el pedido ${p.id} de ${p.clienteNombre} con ${r.nombre}? Se le avisa al repartidor y al cliente.`, true);
    }
    case "ventas_hoy": {
      const v = ctx.ventasHoy;
      if (!v) return aqui("No pude consultar las ventas ahora. Mira el panel.");
      const total = dineroHablado(v.totalVentas, moneda) || "cero pesos";
      const partes = [`${v.pedidosEntregados} ${v.pedidosEntregados === 1 ? "pedido entregado" : "pedidos entregados"}`];
      if (v.pedidosCancelados) partes.push(`${v.pedidosCancelados} cancelado${v.pedidosCancelados === 1 ? "" : "s"}`);
      if (v.pedidosPendientes) partes.push(`${v.pedidosPendientes} todavía sin entregar`);
      return aqui(`Hoy llevas ${total} en ventas: ${partes.join(", ")}.`);
    }
    case "agotados": {
      if (!ctx.menu) return aqui("No pude revisar el inventario ahora.");
      const lista = (ps: ProductoVoz[]) => (ps.length <= 6 ? ps.map((p) => p.nombre) : [...ps.slice(0, 6).map((p) => p.nombre), `y ${ps.length - 6} más`]).join(", ");
      const agotados = ctx.menu.filter((p) => !p.disponible || (p.inventario != null && p.inventario <= 0));
      const bajos = ctx.menu.filter((p) => p.disponible && p.inventario != null && p.inventario > 0 && p.inventarioMinimo != null && p.inventario <= p.inventarioMinimo);
      if (!agotados.length && !bajos.length) return aqui("No se te ha acabado nada.");
      return aqui([agotados.length ? `Se acabó: ${lista(agotados)}.` : "", bajos.length ? `Quedan pocos de: ${lista(bajos)}.` : ""].filter(Boolean).join(" "));
    }
    case "fiado_total": {
      if (!ctx.cuentas) return aqui("No pude consultar el fiado ahora. Puede que tu plan no lo incluya.");
      const deben = ctx.cuentas.filter((c) => c.saldo > 0).sort((a, b) => b.saldo - a.saldo);
      if (!deben.length) return aqui("Nadie te debe nada.");
      const suma = deben.reduce((t, c) => t + c.saldo, 0);
      return aqui(`Te deben ${dineroHablado(suma, moneda)} entre ${deben.length} ${deben.length === 1 ? "cliente" : "clientes"}. El que más debe es ${deben[0].nombre}, con ${dineroHablado(deben[0].saldo, moneda)}.`);
    }
    case "deuda_de": {
      const c = cuentaDe(cmd, ctx); if ("error" in c) return aqui(c.error);
      const { cuenta } = c;
      if (cuenta.saldo <= 0) return aqui(`${cuenta.nombre} no debe nada.`);
      const queda = cuenta.limite != null ? ` Su límite es ${dineroHablado(cuenta.limite, moneda)}; le quedan ${dineroHablado(Math.max(0, cuenta.limite - cuenta.saldo), moneda) || "cero pesos"}.` : "";
      return aqui(`${cuenta.nombre} debe ${dineroHablado(cuenta.saldo, moneda)}.${queda}`);
    }
    case "abono": {
      const c = cuentaDe(cmd, ctx, "¿De quién es el abono? Di por ejemplo: doña Rosa abonó 500."); if ("error" in c) return aqui(c.error);
      const { cuenta } = c;
      const monto = cmd.monto ?? 0;
      if (!(monto > 0) || monto > MAX_MONTO) return aqui("No entendí bien el monto. Dímelo otra vez.");
      if (cuenta.saldo <= 0) return aqui(`${cuenta.nombre} no debe nada: no hay qué abonar.`);
      if (monto > cuenta.saldo + 0.001) return aqui(`El abono es más de lo que debe ${cuenta.nombre}: debe ${dineroHablado(cuenta.saldo, moneda)}.`);
      const queda = Math.round((cuenta.saldo - monto) * 100) / 100;
      return {
        respuesta: `¿Anoto un abono de ${dineroHablado(monto, moneda)} a ${cuenta.nombre}? Debe ${dineroHablado(cuenta.saldo, moneda)}${queda > 0 ? ` y le quedarían ${dineroHablado(queda, moneda)}` : " y quedaría en cero"}. Di sí o no.`, enfocadoId,
        pedir: { tipo: "abono", pedidoId: 0, cuentaId: cuenta.id, monto, hecho: queda > 0 ? `Anotado: ${cuenta.nombre} abonó ${dineroHablado(monto, moneda)} y le quedan ${dineroHablado(queda, moneda)}.` : `Anotado: ${cuenta.nombre} pagó todo y quedó en cero.` },
      };
    }
    case "fiar": {
      const c = cuentaDe(cmd, ctx, "¿A quién se le fía? Di por ejemplo: fíale 500 a doña Rosa."); if ("error" in c) return aqui(c.error);
      const { cuenta } = c;
      const monto = cmd.monto ?? 0;
      if (!(monto > 0) || monto > MAX_MONTO) return aqui("No entendí bien el monto. Dímelo otra vez.");
      const nuevo = Math.round((cuenta.saldo + monto) * 100) / 100;
      if (cuenta.limite != null && nuevo > cuenta.limite + 0.001) return aqui(`No se le puede fiar tanto a ${cuenta.nombre}: debe ${dineroHablado(cuenta.saldo, moneda) || "cero pesos"} y su límite es ${dineroHablado(cuenta.limite, moneda)}.`);
      return {
        respuesta: `¿Le fío ${dineroHablado(monto, moneda)} a ${cuenta.nombre}? Pasaría a deber ${dineroHablado(nuevo, moneda)}. Di sí o no.`, enfocadoId,
        pedir: { tipo: "cargo", pedidoId: 0, cuentaId: cuenta.id, monto, hecho: `Anotado: le fiaste ${dineroHablado(monto, moneda)} a ${cuenta.nombre}. Ahora debe ${dineroHablado(nuevo, moneda)}.` },
      };
    }
    case "vender": {
      if (!ctx.menu) return aqui("No pude leer el menú ahora. Haz la venta en Mostrador.");
      const items = cmd.items ?? [];
      if (!items.length) return aqui("¿Qué vendo? Di por ejemplo: véndele dos arroz y una Presidente.");
      if (items.length > 20) return aqui("Son demasiadas cosas a la vez. Dime hasta veinte productos.");
      const lineas: Array<{ p: ProductoVoz; cantidad: number }> = [];
      for (const it of items) {
        if (it.cantidad > 99) return aqui(`No entendí bien la cantidad de ${it.nombre}. Dímela otra vez.`);
        const r = buscarProducto(it.nombre, ctx.menu);
        if ("ninguno" in r) return aqui(`No encuentro «${it.nombre}» en el menú. No registré nada.`);
        if ("ambiguos" in r) return aqui(`¿Cuál ${it.nombre}: ${r.ambiguos.slice(0, 4).map((x) => x.nombre).join(" o ")}? No registré nada.`);
        const p = r.producto;
        if (!p.disponible || (p.inventario != null && p.inventario <= 0)) return aqui(`«${p.nombre}» está agotado. No registré nada.`);
        if (p.inventario != null && Math.ceil(it.cantidad - 0.0001) > p.inventario) return aqui(`Solo quedan ${p.inventario} de «${p.nombre}». No registré nada.`);
        const ya = lineas.find((l) => l.p.id === p.id);
        if (ya) ya.cantidad += it.cantidad; else lineas.push({ p, cantidad: it.cantidad });
      }
      const total = Math.round(lineas.reduce((t, l) => t + (Number(l.p.precio) || 0) * l.cantidad, 0) * 100) / 100;
      if (total > MAX_MONTO) return aqui("Ese total es demasiado grande para registrarlo por voz. Hazlo en Mostrador.");
      const metodo = cmd.metodo ?? "efectivo";
      let cuenta: CuentaVoz | undefined;
      if (metodo === "fiado") {
        const c = cuentaDe(cmd, ctx, "¿A quién se le fía? Di por ejemplo: véndele dos arroz a doña Rosa fiado."); if ("error" in c) return aqui(c.error);
        cuenta = c.cuenta;
        if (cuenta.limite != null && cuenta.saldo + total > cuenta.limite + 0.001) return aqui(`No se le puede fiar tanto a ${cuenta.nombre}: debe ${dineroHablado(cuenta.saldo, moneda) || "cero pesos"} y su límite es ${dineroHablado(cuenta.limite, moneda)}.`);
      }
      const detalle = productosHablados(JSON.stringify(lineas.map((l) => ({ nombre: l.p.nombre, cantidad: l.cantidad }))));
      const como = metodo === "fiado" ? `fiado a la cuenta de ${cuenta!.nombre}` : metodo === "efectivo" ? "en efectivo" : `en ${metodo}`;
      return {
        respuesta: `Son ${detalle}: ${dineroHablado(total, moneda) || "cero pesos"}, ${como}. ¿Registro la venta? Di sí o no.`, enfocadoId,
        pedir: { tipo: "venta", pedidoId: 0, items: lineas.map((l) => ({ menuProductoId: l.p.id, cantidad: l.cantidad })), metodo, ...(cuenta ? { cuentaId: cuenta.id } : {}), monto: total, idLocal: nuevoId(), hecho: `Venta registrada: ${dineroHablado(total, moneda) || "cero pesos"}, ${como}.` },
      };
    }
    case "pago": return aqui("Los pagos con comprobante hay que revisarlos en pantalla, con los ojos. Por voz no los confirmo.");
    default: return aqui("No te entendí. Di «ayuda» para ver lo que puedo hacer.");
  }
}

// ---------- Jerga propia de cada colmado ----------

export interface JergaVoz { dicho: string; significa: string }
export const MAX_JERGA = 30;

/** Lee la jerga guardada (JSON). Lo que venga mal formado se ignora: nunca rompe la voz. */
export function leerJerga(crudo: unknown): JergaVoz[] {
  let v: unknown = crudo;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return []; } }
  if (!Array.isArray(v)) return [];
  const out: JergaVoz[] = [];
  for (const x of v) {
    const dicho = typeof x?.dicho === "string" ? x.dicho.trim().slice(0, 60) : "";
    const significa = typeof x?.significa === "string" ? x.significa.trim().slice(0, 120) : "";
    if (normalizar(dicho) && normalizar(significa)) out.push({ dicho, significa });
    if (out.length >= MAX_JERGA) break;
  }
  return out;
}

/** Cambia lo que dijo por lo que significa en tu colmado («dale pa'lla» → «está listo»). Solo palabras completas, la más larga primero. */
export function aplicarJerga(texto: string, jerga: JergaVoz[]): string {
  if (!jerga.length) return texto;
  let t = ` ${normalizar(texto)} `;
  const orden = jerga.map((j) => ({ d: normalizar(j.dicho), s: j.significa })).filter((j) => j.d).sort((a, b) => b.d.length - a.d.length);
  for (const j of orden) {
    if (t.includes(` ${j.d} `)) { t = t.split(` ${j.d} `).join(` ${normalizar(j.s)} `); }
  }
  return t.trim();
}

/** Una frase se cuenta como «no entendida» solo cuando no se reconoce ninguna orden. */
export const noEntendida = (texto: string) => interpretar(texto).intencion === "desconocido";

// ---------- Pedidos del historial ----------

export interface PedidoHistorialVoz extends PedidoVoz { fecha: string | number | null }

/** «hoy», «ayer», «el 22 de diciembre». */
export function fechaHablada(fecha: string | number | Date | null | undefined, timeZone = "America/Santo_Domingo", ahora = new Date()): string {
  if (fecha === null || fecha === undefined || fecha === "") return "";
  const d = new Date(typeof fecha === "string" && /^\d+$/.test(fecha) ? Number(fecha) : fecha);
  if (Number.isNaN(d.getTime())) return "";
  const dia = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(x);
  if (dia(d) === dia(ahora)) return "hoy";
  if (dia(d) === dia(new Date(ahora.getTime() - 86_400_000))) return "ayer";
  return `el ${new Intl.DateTimeFormat("es-DO", { timeZone, day: "numeric", month: "long" }).format(d)}`;
}

/** Lo que se dice de los pedidos encontrados en el historial. El primero es el más reciente. */
export function historialHablado(hallados: PedidoHistorialVoz[], buscado: { numero?: number; nombre?: string }, moneda = "RD$", timeZone?: string): string {
  if (!hallados.length) return buscado.numero !== undefined ? `No encuentro el pedido ${buscado.numero}.` : `No encuentro pedidos de ${buscado.nombre}.`;
  const p = hallados[0];
  const total = dineroHablado(p.totalConfirmado || p.total, moneda);
  const cuando = fechaHablada(p.fecha, timeZone);
  const inicio = buscado.numero !== undefined ? `Pedido ${p.id} de ${p.clienteNombre}` : `El último pedido de ${p.clienteNombre} es el ${p.id}`;
  const otros = hallados.length > 1 ? ` Tiene ${hallados.length - 1 === 1 ? "otro pedido" : `${hallados.length - 1} pedidos más`} antes de ese.` : "";
  return `${inicio}${cuando ? `, de ${cuando}` : ""}. ${productosHablados(p.productos)}. ${total ? `Total, ${total}. ` : ""}Está ${estadoHablado(p.estado)}.${otros}`;
}

// ---------- Respuesta de la IA ----------

const INTENCIONES: Intencion[] = ["contar", "leer_pendientes", "siguiente", "anterior", "leer_pedido", "repetir", "ayuda", "callar", "si", "no", "desconocido",
  "aceptar", "preparar", "listo", "entregado", "cancelar", "asignar", "pago", "ventas_hoy", "fiado_total", "deuda_de", "agotados", "abono", "fiar", "vender"];
export const INTENCIONES_IA = INTENCIONES;

/** La IA solo elige una orden de la lista. Todo lo demás se limpia aquí; lo que no cuadra queda «desconocido». */
export function comandoDeIA(crudo: unknown): Comando {
  const x = (crudo && typeof crudo === "object" ? crudo : {}) as Record<string, unknown>;
  const intencion = INTENCIONES.includes(x.intencion as Intencion) ? (x.intencion as Intencion) : "desconocido";
  const cmd: Comando = { intencion };
  const num = (v: unknown, max: number) => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max ? v : undefined;
  const txt = (v: unknown) => typeof v === "string" && normalizar(v) ? v.trim().slice(0, 40) : undefined;
  const numero = num(x.numero, 10_000_000); if (numero !== undefined) cmd.numero = Math.round(numero);
  const monto = num(x.monto, MAX_MONTO); if (monto !== undefined) cmd.monto = monto;
  const nombre = txt(x.nombre); if (nombre) cmd.nombre = nombre;
  const repartidor = txt(x.repartidor); if (repartidor) cmd.repartidor = repartidor;
  if (x.ultimo === true) cmd.ultimo = true;
  if (["efectivo", "tarjeta", "transferencia", "fiado"].includes(x.metodo as string)) cmd.metodo = x.metodo as MetodoVenta;
  if (Array.isArray(x.items)) {
    const items = x.items.slice(0, 20).map((i: any) => ({ cantidad: num(i?.cantidad, 99) ?? 1, nombre: txt(i?.nombre) ?? "" })).filter((i) => i.nombre);
    if (items.length) cmd.items = items;
  }
  if (intencion === "vender" && !cmd.items) return { intencion: "desconocido" };
  return cmd;
}
