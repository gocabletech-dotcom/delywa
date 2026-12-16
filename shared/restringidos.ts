// Productos que Meta no deja vender por WhatsApp (Política de Comercio: alcohol y tabaco).
// Por WhatsApp el bot no los vende: manda al cliente al chat web del colmado, que es canal propio.
// En el panel, el mostrador, el chat web y la impresión se ven con su nombre real.

export type CategoriaRestringida = "alcohol" | "tabaco";

/** Lista inicial (jerga dominicana incluida). Se guarda en la tabla productos_restringidos. */
export const PALABRAS_RESTRINGIDAS: ReadonlyArray<{ palabra: string; categoria: CategoriaRestringida }> = [
  ...[
    "cerveza", "birra", "presidente", "bohemia", "heineken", "corona", "stella artois", "michelob", "budweiser",
    "ron", "brugal", "barcelo", "bermudez", "siboney", "whisky", "whiskey", "vodka", "tequila", "ginebra",
    // «vino» solo no: también es el verbo («no vino el delivery»).
    "vino tinto", "vino blanco", "vino rosado", "botella de vino", "copa de vino", "champan", "champana", "sangria", "mamajuana", "licor", "coctel", "smirnoff", "black label",
    "red label", "johnnie walker", "buchanan", "old parr", "jack daniels", "bebida alcoholica",
  ].map((palabra) => ({ palabra, categoria: "alcohol" as const })),
  ...[
    "cigarrillo", "cigarro", "tabaco", "vape", "vaper", "vapeador", "hookah", "hooka", "shisha",
    "marlboro", "lucky strike", "pall mall", "papel de fumar", "nicotina",
  ].map((palabra) => ({ palabra, categoria: "tabaco" as const })),
];

/** Minúsculas y sin acentos, para comparar «Barceló» con «barcelo». */
export function normalizar(texto: string): string {
  return texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * ¿El texto menciona la palabra como palabra completa (con plural)?
 * «ron» marca «2 ron» pero no «Ronald» ni «patrón».
 */
export function mencionaPalabra(texto: string, palabra: string): boolean {
  const p = normalizar(palabra).trim();
  if (!p) return false;
  const re = new RegExp(`(^|[^a-z0-9ñ])${escapar(p)}(s|es)?(?=$|[^a-z0-9ñ])`);
  return re.test(normalizar(texto));
}

/** Devuelve la primera coincidencia, o null. */
export function buscarRestringido<T extends { palabraClave: string }>(texto: string, lista: T[]): T | null {
  return lista.find((p) => mencionaPalabra(texto, p.palabraClave)) ?? null;
}

/** Respuesta del bot de WhatsApp: no vende el producto y manda al chat web (otro canal, como pide Meta). */
export function respuestaRestringidoWhatsApp(enlaceChatWeb: string): string {
  return `Ese producto no lo manejamos por WhatsApp. 🙏\n\nPuedes pedirlo en nuestro chat web: ${enlaceChatWeb}\n\nSi quieres algo más, escríbemelo aquí sin ese producto y te lo preparo.`;
}
