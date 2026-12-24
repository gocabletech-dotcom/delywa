// Delywa por voz: entender lo que dice el colmadero y contestarle en palabras (Fase 1: leer y navegar; Fase 2: acciones con confirmación).
// Todo son funciones puras (sin navegador ni red) para poder probarlas con frases inventadas.
// Primero reglas; la IA no interviene aquí. Las acciones nunca se ejecutan solas: pasan por ejecutar(), que decide si pregunta antes.

export type Intencion =
  | "contar" | "leer_pendientes" | "siguiente" | "anterior" | "leer_pedido" | "repetir" | "ayuda" | "callar" | "si" | "no" | "desconocido"
  | "aceptar" | "preparar" | "listo" | "entregado" | "cancelar" | "asignar" | "pago";

/** numero y nombre dicen de qué pedido se habla; sin ellos se usa el que está resaltado. */
export interface Comando { intencion: Intencion; numero?: number; nombre?: string; monto?: number; repartidor?: string }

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


const PARADA = "(?:en|por|a|con|total|para)";

/** De qué pedido se habla: «el pedido 214», «el 214», «el de Ana». Sin nada de eso, el que está resaltado. */
function objetivoDe(t: string): { numero?: number; nombre?: string } {
  const p = t.match(new RegExp(`\\b(?:pedido|orden)\\s+(?:numero\\s+)?([a-z0-9 ]+?)(?=\\s+${PARADA}\\b|$)`));
  if (p) { const n = numeroDePalabras(p[1]); if (n !== null && n > 0) return { numero: n }; }
  const e = t.match(/\bel\s+(\d+)\b/);
  if (e) return { numero: Number(e[1]) };
  const q = t.match(new RegExp(`\\b(?:el|la)\\s+de\\s+(?:dona\\s+|don\\s+)?([a-z]+(?:\\s+[a-z]+)?)(?=\\s+${PARADA}\\b|$)`));
  if (q) return { nombre: q[1] };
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

/** Entiende una frase corta del colmadero. Lo que no reconoce es «desconocido»: nunca se adivina. */
export function interpretar(texto: string): Comando {
  const crudo = String(texto ?? "").replace(/(\d)[,.](\d{3})(?!\d)/g, "$1$2"); // «1,200» es mil doscientos
  const t = normalizar(crudo);
  if (!t) return { intencion: "desconocido" };
  if (/^(si|sii+|claro|dale|correcto|afirmativo|confirmo|eso es|ok|okay)$/.test(t)) return { intencion: "si" };
  if (/^(no|nop|negativo|nada|olvidalo|dejalo asi)$/.test(t)) return { intencion: "no" };
  if (/^(callate|silencio|para|parate|basta|calla|deja de hablar|ya|cancela la lectura|ya esta bien|gracias)$/.test(t)) return { intencion: "callar" };
  if (tiene(t, "que hay de nuevo")) return { intencion: "leer_pendientes" };
  if (tiene(t, "ayuda", "que puedo decir", "que puedes hacer", "que comandos", "como te uso")) return { intencion: "ayuda" };
  if (tiene(t, "repite", "repitelo", "repiteme", "otra vez", "de nuevo", "como dijiste", "no te oi", "no entendi")) return { intencion: "repetir" };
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
  tipo: "estado" | "confirmar" | "asignar";
  pedidoId: number;
  estado?: string;
  total?: number;
  deliveryId?: number;
  /** Lo que se dice si sale bien. */
  hecho: string;
}

export interface Repartidor { id: number; nombre: string }
export type NivelConfirmacion = "importante" | "todo";

export interface ContextoVoz {
  pedidos: PedidoVoz[]; enfocadoId: number | null; ultima: string; moneda?: string;
  /** Orden que se preguntó y espera «sí» o «no». */
  pendiente?: AccionVoz | null;
  repartidores?: Repartidor[];
  /** «importante»: pregunta antes de confirmar con total, cancelar, entregar y mandar con repartidor. «todo»: pregunta siempre. */
  confirmar?: NivelConfirmacion;
}
export interface ResultadoVoz {
  respuesta: string; enfocadoId: number | null; callar?: boolean;
  /** Hacerla ya. */
  correr?: AccionVoz;
  /** Preguntar primero: la respuesta es la pregunta y la orden queda esperando «sí». */
  pedir?: AccionVoz;
}

export const AYUDA = "Puedes decir: lee los pendientes, el siguiente, el pedido 214, el de Ana. Para actuar: acéptalo en 450, empieza a preparar, está listo, mándalo con Juan, entregado, o cancélalo. Y repite, o cállate.";

/** Mismo texto de ayuda en fichas tocables en pantalla. */
export const SUGERENCIAS = ["Lee los pendientes", "¿Cuántos pedidos tengo?", "El siguiente", "El anterior", "Empieza a preparar", "Está listo", "Repite"];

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
      const hallados = pedidos.filter((x) => normalizar(x.clienteNombre).includes(buscado));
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
      const o = objetivo();
      if ("error" in o) return aqui(o.error);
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
    case "pago": return aqui("Los pagos con comprobante hay que revisarlos en pantalla, con los ojos. Por voz no los confirmo.");
    default: return aqui("No te entendí. Di «ayuda» para ver lo que puedo hacer.");
  }
}
