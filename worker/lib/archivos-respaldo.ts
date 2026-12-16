// Copia de los archivos subidos (fotos de productos, logos, comprobantes, audios) para guardarla
// FUERA de Cloudflare. Se entrega en archivos .tar por partes: el formato .tar no necesita calcular
// nada sobre el contenido (un .zip sí), así que el Worker solo pasa los bytes de R2 a la descarga y
// no gasta tiempo de CPU. Windows 10/11 lo abre con "tar -xf archivo.tar" o con 7-Zip.
// Cada parte lleva hasta ARCHIVOS_POR_PARTE archivos, para no pasar el límite de llamadas por visita.

export const ARCHIVOS_POR_PARTE = 40;
const BLOQUE = 512;

export type Inventario = { cantidad: number; bytes: number; partes: number; completo: boolean };

/** Cuántos archivos hay y cuánto pesan (recorre la lista de R2, hasta 20 páginas de 1000). */
export async function inventarioArchivos(bucket: R2Bucket): Promise<Inventario> {
  let cantidad = 0, bytes = 0, cursor: string | undefined, paginas = 0, completo = true;
  do {
    const lista = await bucket.list({ cursor, limit: 1000 });
    for (const o of lista.objects) { cantidad++; bytes += o.size; }
    cursor = lista.truncated ? lista.cursor : undefined;
    if (++paginas >= 20 && cursor) { completo = false; break; }
  } while (cursor);
  return { cantidad, bytes, partes: Math.ceil(cantidad / ARCHIVOS_POR_PARTE), completo };
}

const enc = new TextEncoder();

function campo(cab: Uint8Array, pos: number, largo: number, texto: string) {
  cab.set(enc.encode(texto).subarray(0, largo), pos);
}
function octal(n: number, largo: number) {
  return n.toString(8).padStart(largo - 1, "0") + "\0";
}

/** Cabecera ustar de 512 bytes para un archivo. Nombres largos se parten en prefijo/nombre. */
export function cabeceraTar(nombre: string, tamano: number, fecha: Date): Uint8Array {
  let prefijo = "", corto = nombre;
  if (enc.encode(nombre).length > 100) {
    const i = nombre.lastIndexOf("/", 155);
    if (i > 0 && enc.encode(nombre.slice(i + 1)).length <= 100) { prefijo = nombre.slice(0, i); corto = nombre.slice(i + 1); }
    else corto = nombre.slice(-100);
  }
  const cab = new Uint8Array(BLOQUE);
  campo(cab, 0, 100, corto);
  campo(cab, 100, 8, octal(0o644, 8));
  campo(cab, 108, 8, octal(0, 8));
  campo(cab, 116, 8, octal(0, 8));
  campo(cab, 124, 12, octal(tamano, 12));
  campo(cab, 136, 12, octal(Math.floor(fecha.getTime() / 1000), 12));
  cab.fill(0x20, 148, 156); // la suma se calcula con este campo en espacios
  cab[156] = 0x30; // archivo normal
  campo(cab, 257, 6, "ustar\0");
  campo(cab, 263, 2, "00");
  campo(cab, 345, 155, prefijo);
  let suma = 0;
  for (const b of cab) suma += b;
  campo(cab, 148, 8, suma.toString(8).padStart(6, "0") + "\0 ");
  return cab;
}

/**
 * Una parte del respaldo: hasta ARCHIVOS_POR_PARTE archivos después de `desde` (en orden de nombre).
 * Devuelve el .tar como flujo y el nombre desde el que sigue la próxima parte (null si era la última).
 */
export async function parteTar(bucket: R2Bucket, desde?: string): Promise<{ cuerpo: ReadableStream<Uint8Array>; siguiente: string | null; cantidad: number }> {
  const lista = await bucket.list({ startAfter: desde || undefined, limit: ARCHIVOS_POR_PARTE });
  const claves = lista.objects.map((o) => o.key);
  const siguiente = lista.truncated && claves.length ? claves[claves.length - 1] : null;
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  (async () => {
    const w = writable.getWriter();
    try {
      for (const clave of claves) {
        const obj = await bucket.get(clave);
        if (!obj) continue; // se borró mientras tanto
        await w.write(cabeceraTar(clave, obj.size, obj.uploaded));
        const lector = obj.body.getReader();
        for (;;) { const { done, value } = await lector.read(); if (done) break; await w.write(value); }
        const sobra = obj.size % BLOQUE;
        if (sobra) await w.write(new Uint8Array(BLOQUE - sobra));
      }
      await w.write(new Uint8Array(BLOQUE * 2)); // fin del .tar
      await w.close();
    } catch (e) {
      await w.abort(e).catch(() => undefined);
    }
  })();
  return { cuerpo: readable, siguiente, cantidad: claves.length };
}
