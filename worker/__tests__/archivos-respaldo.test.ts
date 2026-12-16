// @vitest-environment node
// Copia de los archivos subidos en .tar por partes. R2 local en memoria: no se toca producción.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";
import { ARCHIVOS_POR_PARTE, cabeceraTar } from "../lib/archivos-respaldo";

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: ReturnType<typeof t.client>;
const LARGO = `productos/${"carpeta-con-nombre-largo/".repeat(5)}foto-del-producto.webp`;

/** Lee un .tar: devuelve nombre → contenido, y revisa la suma de cada cabecera. */
function leerTar(buf: Uint8Array): Map<string, Uint8Array> {
  const dec = new TextDecoder(), out = new Map<string, Uint8Array>();
  let pos = 0;
  const texto = (a: number, b: number) => dec.decode(buf.subarray(a, b)).replace(/\0.*$/s, "");
  while (pos + 512 <= buf.length) {
    const cab = buf.subarray(pos, pos + 512);
    if (cab.every((b) => b === 0)) break;
    let suma = 0; cab.forEach((b, i) => { suma += i >= 148 && i < 156 ? 0x20 : b; });
    expect(parseInt(texto(pos + 148, pos + 156).trim(), 8)).toBe(suma);
    expect(texto(pos + 257, pos + 263)).toBe("ustar");
    const prefijo = texto(pos + 345, pos + 500), nombre = texto(pos, pos + 100);
    const tam = parseInt(texto(pos + 124, pos + 136), 8);
    out.set(prefijo ? `${prefijo}/${nombre}` : nombre, buf.slice(pos + 512, pos + 512 + tam));
    pos += 512 + Math.ceil(tam / 512) * 512;
  }
  return out;
}

beforeAll(async () => {
  t = await createTestApp();
  await createUser(t.db, { idPrefix: "admin", email: "admin-arch@delywa.test", password: "admin-segura-123", firstName: "Ada", role: "platform_admin" });
  admin = t.client();
  await admin.request("POST", "/api/auth/login", { username: "admin-arch@delywa.test", password: "admin-segura-123" });
  for (let i = 0; i < ARCHIVOS_POR_PARTE + 5; i++) await t.env.UPLOADS.put(`logos/${String(i).padStart(3, "0")}.txt`, `archivo ${i}`.repeat(i + 1));
  await t.env.UPLOADS.put(LARGO, new Uint8Array(1000).fill(7));
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("copia de los archivos subidos", () => {
  it("cuenta los archivos y las partes", async () => {
    const r = await admin.request("GET", "/api/admin/respaldos/archivos");
    expect(r.status).toBe(200);
    expect(r.json.cantidad).toBe(ARCHIVOS_POR_PARTE + 6);
    expect(r.json.partes).toBe(2);
    expect(r.json.completo).toBe(true);
  });

  it("se descarga completa en partes .tar que se abren bien", async () => {
    const todos = new Map<string, Uint8Array>();
    let desde = "", parte = 1, partes = 0;
    for (;;) {
      const r = await admin.raw("GET", `/api/admin/respaldos/archivos/descargar?parte=${parte}${desde ? `&desde=${desde}` : ""}`);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("application/x-tar");
      expect(r.headers.get("content-disposition")).toMatch(new RegExp(`delywa-archivos-\\d{4}-\\d{2}-\\d{2}-parte-00${parte}\\.tar`));
      const buf = new Uint8Array(await r.arrayBuffer());
      expect(buf.length % 512).toBe(0);
      for (const [k, v] of leerTar(buf)) todos.set(k, v);
      partes++;
      desde = r.headers.get("x-delywa-siguiente") || "";
      if (!desde) break;
      parte++;
    }
    expect(partes).toBe(2);
    expect(todos.size).toBe(ARCHIVOS_POR_PARTE + 6);
    expect(new TextDecoder().decode(todos.get("logos/003.txt"))).toBe("archivo 3".repeat(4));
    expect(todos.get(LARGO)).toEqual(new Uint8Array(1000).fill(7));
  });

  it("queda en la bitácora y solo la ve plataforma", async () => {
    const b = await admin.request("GET", "/api/admin/bitacora");
    expect(b.json.some((f: any) => f.accion === "Descargó la copia de los archivos subidos")).toBe(true);
    expect((await t.client().request("GET", "/api/admin/respaldos/archivos")).status).toBe(401);
    expect((await t.client().raw("GET", "/api/admin/respaldos/archivos/descargar")).status).toBe(401);
  });

  it("la cabecera parte los nombres largos y lleva la suma correcta", () => {
    const cab = cabeceraTar(LARGO, 1000, new Date(0));
    expect(cab.length).toBe(512);
    const dec = new TextDecoder();
    expect(dec.decode(cab.subarray(0, 100)).replace(/\0.*$/s, "")).toBe("foto-del-producto.webp");
  });
});
