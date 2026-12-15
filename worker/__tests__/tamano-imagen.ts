// Ancho y alto de un PNG, leyendo su cabecera (para las pruebas).
export function imageSize(b: Uint8Array): [number, number] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(0) !== 0x89504e47) throw new Error("no es PNG");
  return [v.getUint32(16), v.getUint32(20)];
}
